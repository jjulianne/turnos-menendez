/**
 * API puente a Google Sheets. Solo debe ser llamada por el Worker/BFF.
 * Seguridad: toda acción exige SHARED_SECRET (Propiedades del script), nunca embebido en el frontend.
 * Esquema: ver docs/DATA_MODEL.md. Las columnas se mapean por encabezado, no por posición.
 *
 * Convenciones de respuesta:
 *   - éxito:            el objeto que devuelve la acción (JSON plano)
 *   - error de negocio: { bizError: 'codigo' }   (el Worker lo traduce a 4xx)
 *   - error de infraestructura: { error: 'unauthorized' | 'unknown_action' | 'internal_error' }
 *
 * Todas las escrituras corren dentro de LockService (script lock) y revalidan contra el estado actual.
 */
var SCHEMA_VERSION = 4;

var SHEETS = {
  Appointments: ['appointmentId','createdAt','updatedAt','date','startTime','endTime','patientName','phone','email','serviceId','serviceNameSnapshot','coverageId','coverageNameSnapshot','status','source','patientCancellationTokenHash','cancelledAt','cancelledBy','cancellationReason','adminNotes','idempotencyKey','archived',
    // v3 · notificaciones (ver docs/NOTIFICATIONS.md). Siempre al final.
    'notifyManaged','confirmationEmailStatus','confirmationEmailSentAt','confirmationAttempts','reminderStatus','reminderSentAt','reminderAttempts','reminderTokenHash','attendanceConfirmedAt','calendarEventId','calendarSyncStatus','calendarSyncAttempts','calendarFingerprint'],
  Availability: ['weekday','enabled','rangesJson','breaksJson'],
  // v4: endDate = último día (inclusive) de un período; vacío = solo `date`. Siempre al final.
  Exceptions: ['exceptionId','date','type','rangesJson','reason','publicReason','endDate'],
  Services: ['serviceId','name','publicDescription','durationMinutes','active','order'],
  Coverage: ['coverageId','name','active','order'],
  Settings: ['key','value','updatedBy','updatedAt'],
  AuditLog: ['timestamp','event','entity','entityId','actor','metaJson']
};

/** Columnas que deben guardarse siempre como texto (evita que Sheets convierta fechas/horas/teléfonos). */
var TEXT_COLUMNS = {
  Appointments: ['appointmentId','createdAt','updatedAt','date','startTime','endTime','patientName','phone','email','serviceId','coverageId','patientCancellationTokenHash','cancelledAt','cancelledBy','cancellationReason','adminNotes','idempotencyKey','serviceNameSnapshot','coverageNameSnapshot','confirmationEmailStatus','confirmationEmailSentAt','reminderStatus','reminderSentAt','reminderTokenHash','attendanceConfirmedAt','calendarEventId','calendarSyncStatus','calendarFingerprint'],
  Availability: ['rangesJson','breaksJson'],
  Exceptions: ['exceptionId','date','rangesJson','reason','endDate'],
  Services: ['serviceId','name','publicDescription'],
  Coverage: ['coverageId','name'],
  Settings: ['key','updatedBy','updatedAt'],
  AuditLog: ['timestamp','event','entity','entityId','actor','metaJson']
};

/** Ajustes editables. type: s=texto, n=número, b=booleano. */
var SETTING_DEFS = {
  professionalName: { t: 's', d: 'Lic. María Fernanda Menéndez', max: 120 },
  specialty:        { t: 's', d: 'Otoemisiones acústicas', max: 120 },
  address:          { t: 's', d: 'Arenales 2901, Ciudad Autónoma de Buenos Aires, Argentina', max: 200 },
  logisticsNote:    { t: 's', d: '', max: 400 },
  timezone:         { t: 's', d: 'America/Argentina/Buenos_Aires', max: 60, locked: true },
  slotMinutes:      { t: 'n', d: 60, min: 10, max: 240 },
  bufferMinutes:    { t: 'n', d: 0, min: 0, max: 120 },
  minNoticeHours:   { t: 'n', d: 12, min: 0, max: 720 },
  horizonDays:      { t: 'n', d: 60, min: 7, max: 180 },
  allowSameDay:     { t: 'b', d: false },
  autoConfirm:      { t: 'b', d: false },
  patientCancellationEnabled: { t: 'b', d: true },
  patientCancellationLimitHours: { t: 'n', d: 24, min: 0, max: 720 },
  collectEmail:     { t: 'b', d: true },
  confirmationText: { t: 's', d: 'Recibimos tu solicitud. La licenciada la revisará y te confirmará el turno por teléfono.', max: 500 },
  cancellationText: { t: 's', d: '', max: 500 },
  contactPhone:     { t: 's', d: '', max: 40 },
  contactEmail:     { t: 's', d: '', max: 120 },
  schemaVersion:    { t: 'n', d: SCHEMA_VERSION, locked: true }
};

var PUBLIC_SETTING_KEYS = ['professionalName','specialty','address','logisticsNote','timezone','horizonDays','collectEmail','autoConfirm','patientCancellationEnabled','patientCancellationLimitHours','confirmationText','cancellationText','contactPhone','contactEmail'];

var TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['cancelled', 'completed', 'no_show'],
  cancelled: [], completed: [], no_show: []
};
var OCCUPYING = ['pending', 'confirmed', 'completed'];

/* ───────────────────────── Setup / migración (idempotente) ───────────────────────── */

/** Ejecutar a mano. Se puede volver a ejecutar sin perder datos: completa lo que falte. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(SHEETS[name]);
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    // Migración: agrega al final las columnas que falten (nunca reordena ni borra).
    SHEETS[name].forEach(function (h) {
      if (headers.indexOf(h) === -1) { sh.getRange(1, headers.length + 1).setValue(h); headers.push(h); }
    });
    (TEXT_COLUMNS[name] || []).forEach(function (h) {
      var idx = headers.indexOf(h);
      if (idx >= 0) sh.getRange(2, idx + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
    sh.setFrozenRows(1);
  });
  seedIfEmpty_('Coverage', [[Utilities.getUuid(), 'Swiss Medical', true, 1], [Utilities.getUuid(), 'Particular', true, 2]]);
  seedIfEmpty_('Services', [[Utilities.getUuid(), 'Otoemisiones acústicas', 'Estudio de otoemisiones acústicas.', '', true, 1]]);
  // Horarios: lunes a viernes 09–13 precargados pero DESACTIVADOS. La licenciada los revisa y activa desde el panel.
  var rules = [];
  for (var d = 0; d < 7; d++) {
    var workday = d >= 1 && d <= 5;
    rules.push([d, false, JSON.stringify(workday ? [{ start: '09:00', end: '13:00' }] : []), '[]']);
  }
  seedIfEmpty_('Availability', rules);
  // Ajustes: agrega solo las claves que falten (conserva lo ya editado).
  var existing = {};
  readAll_('Settings').forEach(function (r) { existing[r.key] = true; });
  Object.keys(SETTING_DEFS).forEach(function (k) {
    if (!existing[k]) appendObj_('Settings', { key: k, value: SETTING_DEFS[k].d, updatedBy: 'setup', updatedAt: iso_() });
  });
  migrateTexts_();
  setSettingRaw_('schemaVersion', SCHEMA_VERSION, 'setup');
  audit_('setup.run', 'system', '', 'setup', {});
}

/** Cambio de tratamiento (Dra. → Lic.): actualiza SOLO los textos que todavía tienen el valor original de fábrica. */
function migrateTexts_() {
  var swaps = {
    professionalName: ['Dra. María Fernanda Menéndez', 'Lic. María Fernanda Menéndez'],
    confirmationText: ['Recibimos tu solicitud. La doctora la revisará y te confirmará el turno por teléfono.', 'Recibimos tu solicitud. La licenciada la revisará y te confirmará el turno por teléfono.']
  };
  readAll_('Settings').forEach(function (r) {
    var s = swaps[r.key];
    if (s && String(r.value) === s[0]) updateRow_('Settings', r._row, { key: r.key, value: s[1], updatedBy: 'migracion', updatedAt: iso_() });
  });
}

function seedIfEmpty_(name, rows) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (sh.getLastRow() <= 1) rows.forEach(function (r) { sh.appendRow(r); });
}

/* ───────────────────────── Entrada HTTP ───────────────────────── */

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
    if (!secret || !safeEqual_(String(req.secret || ''), secret)) return out_({ error: 'unauthorized' });
    var action = String(req.action || '');
    var handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
    if (!handler) return out_({ error: 'unknown_action' });
    var payload = req.payload || {};
    if (ADMIN_ACTIONS.indexOf(action) !== -1 && !String(payload.actor || '').trim()) return out_({ error: 'unauthorized' });
    return out_(handler(payload));
  } catch (err) {
    if (err && err.bizCode) return out_({ bizError: err.bizCode });
    console.error(String(err && err.message)); // sin datos de pacientes ni stack hacia el cliente
    return out_({ error: 'internal_error' });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code) { var e = new Error(code); e.bizCode = code; throw e; }

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/* ───────────────────────── Hojas: lectura / escritura ───────────────────────── */

function sheet_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }

/** Lee una pestaña como objetos (mapeo por encabezado). Cada objeto incluye _row (fila real, base 1). */
function readAll_(name) {
  var values = sheet_(name).getDataRange().getValues();
  var headers = values.shift();
  var rows = [];
  values.forEach(function (row, i) {
    if (row.every(function (c) { return c === '' || c === null; })) return;
    var o = { _row: i + 2 };
    headers.forEach(function (h, j) { o[h] = row[j]; });
    rows.push(o);
  });
  return rows;
}

function headersOf_(name) {
  var sh = sheet_(name);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
}

function toRow_(headers, obj) {
  return headers.map(function (h) { var v = obj[h]; return v === undefined || v === null ? '' : v; });
}

function appendObj_(name, obj) {
  var sh = sheet_(name);
  var headers = headersOf_(name);
  var rowNum = sh.getLastRow() + 1;
  sh.getRange(rowNum, 1, 1, headers.length).setValues([toRow_(headers, obj)]);
  return rowNum;
}

function updateRow_(name, rowNum, obj) {
  var sh = sheet_(name);
  var headers = headersOf_(name);
  sh.getRange(rowNum, 1, 1, headers.length).setValues([toRow_(headers, obj)]);
}

function replaceAll_(name, objs) {
  var sh = sheet_(name);
  var headers = headersOf_(name);
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, headers.length).clearContent();
  if (objs.length) sh.getRange(2, 1, objs.length, headers.length).setValues(objs.map(function (o) { return toRow_(headers, o); }));
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('busy');
  try { return fn(); } finally { lock.releaseLock(); }
}

function iso_() { return new Date().toISOString(); }

function audit_(event, entity, entityId, actor, meta) {
  // meta: nunca datos personales (sin nombre, teléfono ni email).
  appendObj_('AuditLog', { timestamp: iso_(), event: event, entity: entity, entityId: entityId, actor: actor, metaJson: JSON.stringify(meta || {}) });
}

/* ───────────────────────── Normalización de tipos ───────────────────────── */

function toBool_(v) { return v === true || String(v).toLowerCase() === 'true'; }

function normDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v || '');
}

function normTime_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz_(), 'HH:mm');
  var s = String(v || '');
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : s;
}

var TZ_CACHE_ = null;
function tz_() {
  if (!TZ_CACHE_) {
    var found = null;
    var rows = readAllRaw_('Settings');
    rows.forEach(function (r) { if (r[0] === 'timezone') found = r[1]; });
    TZ_CACHE_ = found || 'America/Argentina/Buenos_Aires';
  }
  return TZ_CACHE_;
}
function readAllRaw_(name) { return sheet_(name).getDataRange().getValues(); }

function toMin_(t) { var p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function fromMin_(n) { return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + (n % 60)).slice(-2); }

var ISO_DATE_RE_ = /^\d{4}-\d{2}-\d{2}$/;
var HHMM_RE_ = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate_(s) {
  if (!ISO_DATE_RE_.test(String(s))) return false;
  var p = String(s).split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

function addDays_(isoDate, n) {
  var p = isoDate.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

function weekday_(isoDate) { var p = isoDate.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function daysBetween_(a, b) { var pa = a.split('-').map(Number), pb = b.split('-').map(Number); return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000); }

/** Fecha y minutos "ahora" en la zona del consultorio. */
function now_() {
  var d = new Date();
  return { date: Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'), minutes: toMin_(Utilities.formatDate(d, tz_(), 'HH:mm')) };
}

function clean_(v, max) {
  var s = String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function parseJson_(s, fallback) { try { var v = JSON.parse(String(s)); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; } }

/** Valida una lista de rangos {start,end}: formato HH:mm, inicio < fin, sin solapamientos. Devuelve rangos ordenados. */
function checkRanges_(ranges, allowEmpty) {
  if (!Array.isArray(ranges) || ranges.length > 12) fail_('invalid_ranges');
  if (!allowEmpty && ranges.length === 0) fail_('invalid_ranges');
  var out = ranges.map(function (r) {
    if (!r || !HHMM_RE_.test(String(r.start)) || !HHMM_RE_.test(String(r.end))) fail_('invalid_ranges');
    if (toMin_(r.start) >= toMin_(r.end)) fail_('invalid_ranges');
    return { start: String(r.start), end: String(r.end) };
  }).sort(function (a, b) { return toMin_(a.start) - toMin_(b.start); });
  for (var i = 1; i < out.length; i++) if (toMin_(out[i].start) < toMin_(out[i - 1].end)) fail_('overlapping_ranges');
  return out;
}

/* ───────────────────────── Ajustes ───────────────────────── */

function getSettings_() {
  var raw = {};
  readAll_('Settings').forEach(function (r) { raw[r.key] = r.value; });
  var s = {};
  Object.keys(SETTING_DEFS).forEach(function (k) {
    var def = SETTING_DEFS[k];
    var v = raw[k];
    if (v === undefined || v === '') { s[k] = def.t === 's' ? (k in raw ? '' : def.d) : def.d; return; }
    if (def.t === 'n') { var n = Number(v); s[k] = isNaN(n) ? def.d : n; }
    else if (def.t === 'b') s[k] = toBool_(v);
    else s[k] = String(v);
  });
  return s;
}

function setSettingRaw_(key, value, actor) {
  var rows = readAll_('Settings');
  var row = null;
  rows.forEach(function (r) { if (r.key === key) row = r; });
  var obj = { key: key, value: value, updatedBy: actor, updatedAt: iso_() };
  if (row) updateRow_('Settings', row._row, obj); else appendObj_('Settings', obj);
}

/* ───────────────────────── Servicios / coberturas ───────────────────────── */

function normService_(r) {
  var dur = Number(r.durationMinutes);
  return { serviceId: String(r.serviceId), name: String(r.name), publicDescription: String(r.publicDescription || ''), durationMinutes: dur > 0 ? dur : undefined, active: toBool_(r.active), order: Number(r.order) || 0 };
}
function normCoverage_(r) { return { coverageId: String(r.coverageId), name: String(r.name), active: toBool_(r.active), order: Number(r.order) || 0 }; }
function byOrder_(a, b) { return a.order - b.order; }
function listServices_() { return readAll_('Services').map(normService_).sort(byOrder_); }
function listCoverages_() { return readAll_('Coverage').map(normCoverage_).sort(byOrder_); }

/* ───────────────────────── Motor de disponibilidad ───────────────────────── */

function loadAppointments_() {
  return readAll_('Appointments').map(function (r) {
    return {
      _row: r._row, appointmentId: String(r.appointmentId), createdAt: String(r.createdAt), updatedAt: String(r.updatedAt),
      date: normDate_(r.date), startTime: normTime_(r.startTime), endTime: normTime_(r.endTime),
      patientName: String(r.patientName), phone: String(r.phone), email: String(r.email || ''),
      serviceId: String(r.serviceId), serviceNameSnapshot: String(r.serviceNameSnapshot),
      coverageId: String(r.coverageId), coverageNameSnapshot: String(r.coverageNameSnapshot),
      status: String(r.status), source: String(r.source), tokenHash: String(r.patientCancellationTokenHash || ''),
      cancelledAt: String(r.cancelledAt || ''), cancelledBy: String(r.cancelledBy || ''), cancellationReason: String(r.cancellationReason || ''),
      adminNotes: String(r.adminNotes || ''), idempotencyKey: String(r.idempotencyKey || ''), archived: toBool_(r.archived),
      notifyManaged: toBool_(r.notifyManaged), confirmationEmailStatus: String(r.confirmationEmailStatus || ''), confirmationEmailSentAt: String(r.confirmationEmailSentAt || ''),
      confirmationAttempts: Number(r.confirmationAttempts) || 0, reminderStatus: String(r.reminderStatus || ''), reminderSentAt: String(r.reminderSentAt || ''),
      reminderAttempts: Number(r.reminderAttempts) || 0, reminderTokenHash: String(r.reminderTokenHash || ''), attendanceConfirmedAt: String(r.attendanceConfirmedAt || ''),
      calendarEventId: String(r.calendarEventId || ''), calendarSyncStatus: String(r.calendarSyncStatus || ''), calendarSyncAttempts: Number(r.calendarSyncAttempts) || 0,
      calendarFingerprint: String(r.calendarFingerprint || '')
    };
  });
}

function loadRules_() {
  var rules = {};
  readAll_('Availability').forEach(function (r) {
    rules[Number(r.weekday)] = { weekday: Number(r.weekday), enabled: toBool_(r.enabled), ranges: parseJson_(r.rangesJson, []), breaks: parseJson_(r.breaksJson, []) };
  });
  for (var d = 0; d < 7; d++) if (!rules[d]) rules[d] = { weekday: d, enabled: false, ranges: [], breaks: [] };
  return rules;
}

function loadExceptions_() {
  return readAll_('Exceptions').map(function (r) {
    var d0 = normDate_(r.date), d1 = r.endDate ? normDate_(r.endDate) : d0;
    return { exceptionId: String(r.exceptionId), date: d0, endDate: d1 < d0 ? d0 : d1, type: String(r.type), ranges: parseJson_(r.rangesJson, []), reason: String(r.reason || ''), publicReason: toBool_(r.publicReason) };
  });
}

/** Contexto de lectura único para calcular disponibilidad. */
function loadContext_() {
  return { settings: getSettings_(), rules: loadRules_(), exceptions: loadExceptions_(), appts: loadAppointments_() };
}

/** Ventanas atendibles y bloqueos de una fecha, en minutos. Aplica reglas semanales + excepciones. */
function dayWindows_(ctx, date) {
  var list = ctx.exceptions.filter(function (x) { return x.date <= date && date <= x.endDate; });
  if (list.some(function (x) { return x.type === 'closed'; })) return { ranges: [], blocks: [] };
  var special = list.filter(function (x) { return x.type === 'special_hours'; });
  var rule = ctx.rules[weekday_(date)];
  var ranges, blocks = [];
  if (special.length) {
    ranges = []; special.forEach(function (x) { ranges = ranges.concat(x.ranges); });
  } else {
    if (!rule.enabled) return { ranges: [], blocks: [] };
    ranges = rule.ranges; blocks = blocks.concat(rule.breaks);
  }
  list.filter(function (x) { return x.type === 'blocked'; }).forEach(function (x) {
    if (!x.ranges.length) { ranges = []; } else blocks = blocks.concat(x.ranges); // sin rangos = todo el día
  });
  var toM = function (r) { return { s: toMin_(r.start), e: toMin_(r.end) }; };
  return { ranges: ranges.map(toM), blocks: blocks.map(toM) };
}

/**
 * Horarios libres de una fecha para una duración dada.
 * excludeId: ignora ese turno (para reprogramar sin chocar consigo mismo).
 * ignoreRules: true = solo respeta choques con otros turnos (carga manual de la licenciada).
 */
function slotsForDate_(ctx, date, duration, opts) {
  opts = opts || {};
  var s = ctx.settings, now = now_();
  if (!opts.admin) {
    if (date < now.date) return [];
    if (date === now.date && !s.allowSameDay) return [];
    if (daysBetween_(now.date, date) > s.horizonDays) return [];
  }
  var win = dayWindows_(ctx, date);
  var buf = s.bufferMinutes;
  var taken = ctx.appts.filter(function (a) {
    return a.date === date && OCCUPYING.indexOf(a.status) !== -1 && a.appointmentId !== opts.excludeId;
  }).map(function (a) { return { s: toMin_(a.startTime) - buf, e: toMin_(a.endTime) + buf }; });
  var out = [];
  win.ranges.forEach(function (r) {
    var step = Math.min(s.slotMinutes, duration); // grilla: cada slotMinutes, o cada duración si es menor
    for (var t = r.s; t + duration <= r.e; t += step) {
      var c = { s: t, e: t + duration };
      var hit = function (x) { return c.s < x.e && x.s < c.e; };
      if (win.blocks.some(hit) || taken.some(hit)) continue;
      if (!opts.admin) {
        var minutesFromNow = daysBetween_(now.date, date) * 1440 + t - now.minutes;
        if (minutesFromNow < s.minNoticeHours * 60) continue;
      }
      out.push({ date: date, startTime: fromMin_(c.s), endTime: fromMin_(c.e) });
    }
  });
  return out;
}

function durationFor_(service, settings) { return service && service.durationMinutes ? service.durationMinutes : settings.slotMinutes; }

/* ───────────────────────── Validación de datos del paciente ───────────────────────── */

function checkPatient_(p, settings, requireEmail) {
  var name = clean_(p.patientName, 100), phone = clean_(p.phone, 30), email = clean_(p.email, 120).toLowerCase();
  if (name.length < 3) fail_('invalid_name');
  if (!/^[+0-9()\-\s]{6,30}$/.test(phone) || phone.replace(/\D/g, '').length < 6) fail_('invalid_phone');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_('invalid_email');
  if (requireEmail && !email) fail_('invalid_email');
  return { patientName: name, phone: phone, email: settings.collectEmail || email ? email : '' };
}

function sha256_(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join('');
}

function newToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function publicView_(a) {
  return { date: a.date, startTime: a.startTime, endTime: a.endTime, serviceName: a.serviceNameSnapshot, coverageName: a.coverageNameSnapshot, status: a.status };
}

function findActive_(list, idKey, id, fail) {
  var found = null;
  list.forEach(function (x) { if (x[idKey] === id) found = x; });
  if (!found || !found.active) fail_(fail);
  return found;
}

function toSheetAppt_(a) {
  return {
    appointmentId: a.appointmentId, createdAt: a.createdAt, updatedAt: a.updatedAt, date: a.date, startTime: a.startTime, endTime: a.endTime,
    patientName: a.patientName, phone: a.phone, email: a.email, serviceId: a.serviceId, serviceNameSnapshot: a.serviceNameSnapshot,
    coverageId: a.coverageId, coverageNameSnapshot: a.coverageNameSnapshot, status: a.status, source: a.source,
    patientCancellationTokenHash: a.tokenHash, cancelledAt: a.cancelledAt, cancelledBy: a.cancelledBy, cancellationReason: a.cancellationReason,
    adminNotes: a.adminNotes, idempotencyKey: a.idempotencyKey, archived: a.archived,
    // Las celdas vacías se conservan vacías (los turnos históricos no cambian al editarlos).
    notifyManaged: a.notifyManaged ? true : '', confirmationEmailStatus: a.confirmationEmailStatus || '', confirmationEmailSentAt: a.confirmationEmailSentAt || '',
    confirmationAttempts: a.confirmationAttempts || '', reminderStatus: a.reminderStatus || '', reminderSentAt: a.reminderSentAt || '',
    reminderAttempts: a.reminderAttempts || '', reminderTokenHash: a.reminderTokenHash || '', attendanceConfirmedAt: a.attendanceConfirmedAt || '',
    calendarEventId: a.calendarEventId || '', calendarSyncStatus: a.calendarSyncStatus || '', calendarSyncAttempts: a.calendarSyncAttempts || '',
    calendarFingerprint: a.calendarFingerprint || ''
  };
}

function adminView_(a) {
  return {
    appointmentId: a.appointmentId, createdAt: a.createdAt, updatedAt: a.updatedAt, date: a.date, startTime: a.startTime, endTime: a.endTime,
    patientName: a.patientName, phone: a.phone, email: a.email || undefined, serviceId: a.serviceId, serviceNameSnapshot: a.serviceNameSnapshot,
    coverageId: a.coverageId, coverageNameSnapshot: a.coverageNameSnapshot, status: a.status, source: a.source,
    cancelledAt: a.cancelledAt || undefined, cancelledBy: a.cancelledBy || undefined, cancellationReason: a.cancellationReason || undefined,
    adminNotes: a.adminNotes || undefined, archived: a.archived,
    attendanceConfirmedAt: a.attendanceConfirmedAt || undefined
  };
}

function sortAppts_(list) {
  return list.sort(function (a, b) { return (a.date + a.startTime) < (b.date + b.startTime) ? -1 : (a.date + a.startTime) > (b.date + b.startTime) ? 1 : 0; });
}

/* ───────────────────────── Acciones ───────────────────────── */

var ADMIN_ACTIONS = [
  'adminDashboard', 'adminListAppointments', 'adminCreateAppointment', 'adminUpdateAppointment', 'adminReschedule',
  'adminGetAvailability', 'adminSaveAvailability', 'adminSaveException', 'adminDeleteException',
  'adminGetSlots', 'adminGetCatalog', 'adminSaveService', 'adminSaveCoverage', 'adminGetSettings', 'adminSaveSettings', 'adminListAudit', 'adminNotificationsStatus'
];

var ACTIONS = {
  healthCheck: function () { return { ok: true, schemaVersion: SCHEMA_VERSION }; },

  /* ── Públicas ── */

  getPublicConfig: function () {
    var s = getSettings_(), pub = {};
    PUBLIC_SETTING_KEYS.forEach(function (k) { pub[k] = s[k]; });
    return {
      settings: pub,
      services: listServices_().filter(function (x) { return x.active; }),
      coverages: listCoverages_().filter(function (x) { return x.active; }),
      // Días de la semana (0 = domingo … 6 = sábado) en que se atiende: la web los resalta en el calendario.
      openWeekdays: (function () {
        var rules = loadRules_(), out = [];
        for (var d = 0; d < 7; d++) if (rules[d] && rules[d].enabled && rules[d].ranges.length) out.push(d);
        return out;
      })()
    };
  },

  getAvailableSlots: function (p) {
    var from = String(p.from || ''), to = String(p.to || '');
    if (!validDate_(from) || !validDate_(to) || to < from || daysBetween_(from, to) > 92) fail_('invalid_range');
    var ctx = loadContext_();
    var services = listServices_();
    var service = findActive_(services, 'serviceId', String(p.serviceId || ''), 'service_not_found');
    var dur = durationFor_(service, ctx.settings);
    var out = [];
    for (var d = from; d <= to; d = addDays_(d, 1)) out = out.concat(slotsForDate_(ctx, d, dur));
    return out;
  },

  createAppointment: function (p) {
    var key = clean_(p.idempotencyKey, 80);
    if (!/^[A-Za-z0-9-]{16,80}$/.test(key)) fail_('invalid_request');
    var created = null; // solo en la PRIMERA ejecución: una repetición idempotente no genera correos ni eventos
    var result = withLock_(function () {
      var ctx = loadContext_();
      var replay = null;
      ctx.appts.forEach(function (a) { if (a.idempotencyKey === key) replay = a; });
      if (replay) return { appointment: publicView_(replay), replayed: true }; // el token solo se entrega la primera vez

      var date = String(p.date || ''), start = String(p.startTime || '');
      if (!validDate_(date) || !HHMM_RE_.test(start)) fail_('invalid_request');
      var patient = checkPatient_(p, ctx.settings, false);
      var service = findActive_(listServices_(), 'serviceId', String(p.serviceId || ''), 'service_not_found');
      var coverage = findActive_(listCoverages_(), 'coverageId', String(p.coverageId || ''), 'coverage_not_found');

      // Límite anti-abuso: máximo 2 turnos futuros vigentes por teléfono.
      var digits = patient.phone.replace(/\D/g, ''), now = now_();
      var active = ctx.appts.filter(function (a) {
        return (a.status === 'pending' || a.status === 'confirmed') && a.date >= now.date && a.phone.replace(/\D/g, '') === digits;
      });
      if (active.length >= 2) fail_('too_many_bookings');

      var dur = durationFor_(service, ctx.settings);
      var free = slotsForDate_(ctx, date, dur).some(function (x) { return x.startTime === start; });
      if (!free) fail_('slot_unavailable');

      var token = ctx.settings.patientCancellationEnabled ? newToken_() : '';
      var a = {
        appointmentId: Utilities.getUuid(), createdAt: iso_(), updatedAt: iso_(), date: date, startTime: start, endTime: fromMin_(toMin_(start) + dur),
        patientName: patient.patientName, phone: patient.phone, email: patient.email, serviceId: service.serviceId, serviceNameSnapshot: service.name,
        coverageId: coverage.coverageId, coverageNameSnapshot: coverage.name, status: ctx.settings.autoConfirm ? 'confirmed' : 'pending', source: 'web',
        tokenHash: token ? sha256_(token) : '', cancelledAt: '', cancelledBy: '', cancellationReason: '', adminNotes: '', idempotencyKey: key, archived: false
      };
      initNotify_(a, { confirmation: true }); // estados iniciales: viajan en la MISMA escritura de la fila
      appendObj_('Appointments', toSheetAppt_(a));
      audit_('appointment.created', 'appointment', a.appointmentId, 'patient', { source: 'web', status: a.status, date: date });
      created = { id: a.appointmentId, token: token };
      return { appointment: publicView_(a), cancelToken: token || undefined };
    });
    // La reserva ya está guardada. Lo que sigue nunca la puede deshacer ni hacer fallar.
    if (created) notifyCreated_(created.id, created.token);
    return result;
  },

  getCancellationInfo: function (p) {
    var token = String(p.token || '');
    if (!/^[a-f0-9]{64}$/.test(token)) return { found: false };
    var settings = getSettings_(), found = findByCredential_(loadAppointments_(), token, ['primary', 'secondary']);
    if (!found) return { found: false };
    var reason = cancelReason_(found.appt, settings);
    return { found: true, appointment: publicView_(found.appt), canCancel: reason === '', reason: reason || undefined, limitHours: settings.patientCancellationLimitHours };
  },

  cancelAppointmentByToken: function (p) {
    var token = String(p.token || ''), id = '';
    if (!/^[a-f0-9]{64}$/.test(token)) fail_('not_found');
    var res = withLock_(function () {
      var settings = getSettings_(), found = findByCredential_(loadAppointments_(), token, ['primary', 'secondary']);
      if (!found) fail_('not_found');
      id = found.appt.appointmentId;
      return cancelByPatient_(found.appt, settings, found.kind);
    });
    afterChange_(id); // quita el evento de Calendar; si falla, la cancelación queda igual y se reintenta
    return res;
  },

  /** Confirmación de asistencia con la credencial del recordatorio (Notifications.gs). */
  getConfirmationInfo: function (p) { return getConfirmationInfo_(p); },
  confirmAttendanceByToken: function (p) { return confirmAttendanceByToken_(p); },

  /** Tarea programada: reintentos de Calendar/correo y recordatorios. Solo con el secreto compartido; el navegador no llega acá. */
  runScheduledTasks: function () { return runScheduledTasks_(); },

  /* ── Panel ── */

  adminDashboard: function () {
    var now = now_(), appts = loadAppointments_().filter(function (a) { return !a.archived; });
    var upcoming = function (a) { return a.date >= now.date && (a.status === 'pending' || a.status === 'confirmed'); };
    var weekEnd = addDays_(now.date, 7);
    return {
      today: sortAppts_(appts.filter(function (a) { return a.date === now.date && a.status !== 'cancelled'; })).map(adminView_),
      pending: sortAppts_(appts.filter(function (a) { return a.status === 'pending' && a.date >= now.date; })).map(adminView_),
      counts: {
        pending: appts.filter(function (a) { return a.status === 'pending' && a.date >= now.date; }).length,
        next7Days: appts.filter(function (a) { return upcoming(a) && a.date <= weekEnd; }).length,
        today: appts.filter(function (a) { return a.date === now.date && (a.status === 'pending' || a.status === 'confirmed' || a.status === 'completed'); }).length
      },
      today_date: now.date
    };
  },

  adminListAppointments: function (p) {
    var from = String(p.from || ''), to = String(p.to || '');
    if ((from && !validDate_(from)) || (to && !validDate_(to))) fail_('invalid_range');
    var status = String(p.status || ''), q = clean_(p.q, 60).toLowerCase(), qd = q.replace(/\D/g, '');
    var list = loadAppointments_().filter(function (a) {
      if (!toBool_(p.includeArchived) && a.archived) return false;
      if (from && a.date < from) return false;
      if (to && a.date > to) return false;
      if (status && a.status !== status) return false;
      if (q && a.patientName.toLowerCase().indexOf(q) === -1 && !(qd && a.phone.replace(/\D/g, '').indexOf(qd) !== -1)) return false;
      return true;
    });
    return { appointments: sortAppts_(list).slice(0, 500).map(adminView_) };
  },

  adminCreateAppointment: function (p) {
    var res = withLock_(function () {
      var ctx = loadContext_();
      var date = String(p.date || ''), start = String(p.startTime || '');
      if (!validDate_(date) || !HHMM_RE_.test(start)) fail_('invalid_request');
      var patient = checkPatient_(p, ctx.settings, false);
      var service = findActive_(listServices_(), 'serviceId', String(p.serviceId || ''), 'service_not_found');
      var coverage = findActive_(listCoverages_(), 'coverageId', String(p.coverageId || ''), 'coverage_not_found');
      var dur = durationFor_(service, ctx.settings);
      var override = toBool_(p.override);
      var ok = override ? noOverlap_(ctx, date, start, dur, '') : slotsForDate_(ctx, date, dur, { admin: true }).some(function (x) { return x.startTime === start; });
      if (!ok) fail_('slot_unavailable');
      var a = {
        appointmentId: Utilities.getUuid(), createdAt: iso_(), updatedAt: iso_(), date: date, startTime: start, endTime: fromMin_(toMin_(start) + dur),
        patientName: patient.patientName, phone: patient.phone, email: patient.email, serviceId: service.serviceId, serviceNameSnapshot: service.name,
        coverageId: coverage.coverageId, coverageNameSnapshot: coverage.name, status: 'confirmed', source: 'admin', tokenHash: '',
        cancelledAt: '', cancelledBy: '', cancellationReason: '', adminNotes: clean_(p.adminNotes, 500), idempotencyKey: '', archived: false
      };
      initNotify_(a, { confirmation: false }); // carga manual: no se envía correo inicial; sí evento y recordatorio
      appendObj_('Appointments', toSheetAppt_(a));
      audit_('appointment.created', 'appointment', a.appointmentId, String(p.actor), { source: 'admin', override: override, date: date });
      return { appointment: adminView_(a) };
    });
    afterChange_(res.appointment.appointmentId);
    return res;
  },

  adminUpdateAppointment: function (p) {
    var res = withLock_(function () {
      var a = findAppt_(String(p.appointmentId || ''));
      var changes = [];
      if (p.status !== undefined && String(p.status) !== a.status) {
        var to = String(p.status);
        if (!TRANSITIONS[a.status] || TRANSITIONS[a.status].indexOf(to) === -1) fail_('invalid_transition');
        a.status = to; changes.push('status:' + to); markDirty_(a);
        if (to === 'cancelled') { a.cancelledAt = iso_(); a.cancelledBy = 'admin'; a.cancellationReason = clean_(p.cancellationReason, 300); }
      }
      if (p.adminNotes !== undefined) { a.adminNotes = clean_(p.adminNotes, 500); changes.push('notes'); }
      if (p.archived !== undefined) { a.archived = toBool_(p.archived); changes.push('archived:' + a.archived); }
      if (!changes.length) return { appointment: adminView_(a) };
      a.updatedAt = iso_();
      updateRow_('Appointments', a._row, toSheetAppt_(a));
      audit_(changes.some(function (c) { return c === 'status:cancelled'; }) ? 'appointment.cancelled' : 'appointment.updated', 'appointment', a.appointmentId, String(p.actor), { changes: changes });
      return { appointment: adminView_(a) };
    });
    afterChange_(res.appointment.appointmentId); // pending→confirmed, cancelado, etc.: Calendar sigue al estado de la planilla
    return res;
  },

  /** Atómico: se valida el destino y recién entonces se escribe sobre la misma fila. Si falla, el original queda intacto. */
  adminReschedule: function (p) {
    var res = withLock_(function () {
      var ctx = loadContext_();
      var a = findAppt_(String(p.appointmentId || ''), ctx.appts);
      if (a.status !== 'pending' && a.status !== 'confirmed') fail_('invalid_transition');
      var date = String(p.date || ''), start = String(p.startTime || '');
      if (!validDate_(date) || !HHMM_RE_.test(start)) fail_('invalid_request');
      var service = null;
      listServices_().forEach(function (s) { if (s.serviceId === a.serviceId) service = s; });
      var dur = toMin_(a.endTime) - toMin_(a.startTime);
      if (service && service.durationMinutes) dur = service.durationMinutes;
      var override = toBool_(p.override);
      var ok = override ? noOverlap_(ctx, date, start, dur, a.appointmentId)
        : slotsForDate_(ctx, date, dur, { admin: true, excludeId: a.appointmentId }).some(function (x) { return x.startTime === start; });
      if (!ok) fail_('slot_unavailable');
      var before = a.date + ' ' + a.startTime;
      a.date = date; a.startTime = start; a.endTime = fromMin_(toMin_(start) + dur); a.updatedAt = iso_();
      resetForReschedule_(a); // mismo turno y mismo token; se recalcula recordatorio y confirmación de asistencia
      updateRow_('Appointments', a._row, toSheetAppt_(a));
      audit_('appointment.rescheduled', 'appointment', a.appointmentId, String(p.actor), { from: before, to: date + ' ' + start });
      return { appointment: adminView_(a) };
    });
    afterChange_(res.appointment.appointmentId);
    return res;
  },

  adminGetAvailability: function () {
    var rules = loadRules_(), list = [];
    for (var d = 0; d < 7; d++) list.push(rules[d]);
    return { rules: list, exceptions: loadExceptions_().sort(function (a, b) { return a.date < b.date ? -1 : 1; }) };
  },

  adminSaveAvailability: function (p) {
    if (!Array.isArray(p.rules) || p.rules.length !== 7) fail_('invalid_request');
    return withLock_(function () {
      var rows = p.rules.map(function (r, i) {
        var ranges = checkRanges_(r.ranges || [], true), breaks = checkRanges_(r.breaks || [], true);
        if (toBool_(r.enabled) && !ranges.length) fail_('invalid_ranges');
        return { weekday: Number(r.weekday), enabled: toBool_(r.enabled), rangesJson: JSON.stringify(ranges), breaksJson: JSON.stringify(breaks) };
      });
      var seen = {};
      rows.forEach(function (r) { if (!(r.weekday >= 0 && r.weekday <= 6) || seen[r.weekday]) fail_('invalid_request'); seen[r.weekday] = true; });
      replaceAll_('Availability', rows.sort(function (a, b) { return a.weekday - b.weekday; }));
      audit_('availability.updated', 'availability', '', String(p.actor), { enabledDays: rows.filter(function (r) { return r.enabled; }).length });
      return { ok: true };
    });
  },

  adminSaveException: function (p) {
    var x = p.exception || {};
    var type = String(x.type || '');
    if (['closed', 'special_hours', 'blocked'].indexOf(type) === -1 || !validDate_(String(x.date || ''))) fail_('invalid_request');
    var ranges = type === 'closed' ? [] : checkRanges_(x.ranges || [], type === 'blocked'); // blocked sin rangos = todo el día
    // Período: desde `date` hasta `endDate` (ambos inclusive). Sin endDate = un solo día.
    var endDate = x.endDate ? String(x.endDate) : String(x.date);
    if (!validDate_(endDate) || endDate < String(x.date)) fail_('invalid_request');
    var span = (Date.UTC.apply(null, endDate.split('-').map(function (n, i) { return i === 1 ? Number(n) - 1 : Number(n); })) - Date.UTC.apply(null, String(x.date).split('-').map(function (n, i) { return i === 1 ? Number(n) - 1 : Number(n); }))) / 86400000;
    if (span > 366) fail_('invalid_request');
    return withLock_(function () {
      var id = clean_(x.exceptionId, 60), rows = readAll_('Exceptions'), row = null;
      rows.forEach(function (r) { if (id && String(r.exceptionId) === id) row = r; });
      if (id && !row) fail_('not_found');
      var obj = { exceptionId: id || Utilities.getUuid(), date: String(x.date), type: type, rangesJson: JSON.stringify(ranges), reason: clean_(x.reason, 200), publicReason: toBool_(x.publicReason), endDate: endDate };
      if (row) updateRow_('Exceptions', row._row, obj); else appendObj_('Exceptions', obj);
      var affected = loadAppointments_().filter(function (a) {
        if (a.date < obj.date || a.date > endDate || (a.status !== 'pending' && a.status !== 'confirmed')) return false;
        if (type === 'closed' || (type === 'blocked' && !ranges.length)) return true;
        return ranges.some(function (r) { return type === 'blocked' && toMin_(a.startTime) < toMin_(r.end) && toMin_(r.start) < toMin_(a.endTime); });
      }).length;
      audit_('exception.saved', 'exception', obj.exceptionId, String(p.actor), { type: type, date: obj.date, endDate: endDate });
      return { exception: { exceptionId: obj.exceptionId, date: obj.date, endDate: endDate, type: type, ranges: ranges, reason: obj.reason, publicReason: obj.publicReason }, affectedAppointments: affected };
    });
  },

  adminDeleteException: function (p) {
    return withLock_(function () {
      var id = String(p.exceptionId || ''), row = null;
      readAll_('Exceptions').forEach(function (r) { if (String(r.exceptionId) === id) row = r; });
      if (!row) fail_('not_found');
      sheet_('Exceptions').deleteRow(row._row);
      audit_('exception.deleted', 'exception', id, String(p.actor), {});
      return { ok: true };
    });
  },

  /** Horarios libres para la licenciada: ignora aviso mínimo, horizonte y "mismo día". excludeId = turno que se está moviendo. */
  adminGetSlots: function (p) {
    var date = String(p.date || '');
    if (!validDate_(date)) fail_('invalid_range');
    var ctx = loadContext_();
    var service = findActive_(listServices_(), 'serviceId', String(p.serviceId || ''), 'service_not_found');
    return slotsForDate_(ctx, date, durationFor_(service, ctx.settings), { admin: true, excludeId: p.excludeId ? String(p.excludeId) : undefined });
  },

  adminGetCatalog: function () { return { services: listServices_(), coverages: listCoverages_() }; },

  adminSaveService: function (p) {
    var x = p.service || {}, name = clean_(x.name, 100);
    if (name.length < 2) fail_('invalid_request');
    var dur = x.durationMinutes === '' || x.durationMinutes === undefined || x.durationMinutes === null ? '' : Number(x.durationMinutes);
    if (dur !== '' && !(dur >= 10 && dur <= 480)) fail_('invalid_request');
    return withLock_(function () {
      var id = clean_(x.serviceId, 60), row = null, rows = readAll_('Services');
      rows.forEach(function (r) { if (id && String(r.serviceId) === id) row = r; });
      if (id && !row) fail_('not_found');
      var order = Number(x.order) || (row ? Number(row.order) : rows.length + 1);
      var obj = { serviceId: id || Utilities.getUuid(), name: name, publicDescription: clean_(x.publicDescription, 300), durationMinutes: dur, active: x.active === undefined ? true : toBool_(x.active), order: order };
      if (row) updateRow_('Services', row._row, obj); else appendObj_('Services', obj);
      audit_('service.saved', 'service', obj.serviceId, String(p.actor), { active: obj.active });
      return { service: normService_(obj) };
    });
  },

  adminSaveCoverage: function (p) {
    var x = p.coverage || {}, name = clean_(x.name, 100);
    if (name.length < 2) fail_('invalid_request');
    return withLock_(function () {
      var id = clean_(x.coverageId, 60), row = null, rows = readAll_('Coverage');
      rows.forEach(function (r) { if (id && String(r.coverageId) === id) row = r; });
      if (id && !row) fail_('not_found');
      var order = Number(x.order) || (row ? Number(row.order) : rows.length + 1);
      var obj = { coverageId: id || Utilities.getUuid(), name: name, active: x.active === undefined ? true : toBool_(x.active), order: order };
      if (row) updateRow_('Coverage', row._row, obj); else appendObj_('Coverage', obj);
      audit_('coverage.saved', 'coverage', obj.coverageId, String(p.actor), { active: obj.active });
      return { coverage: normCoverage_(obj) };
    });
  },

  adminGetSettings: function () { var s = getSettings_(); delete s.schemaVersion; return { settings: s }; },

  adminSaveSettings: function (p) {
    var incoming = p.settings || {};
    return withLock_(function () {
      var changed = [];
      Object.keys(incoming).forEach(function (k) {
        var def = SETTING_DEFS[k];
        if (!def || def.locked) fail_('invalid_request');
        var v = incoming[k];
        if (def.t === 'n') { v = Number(v); if (isNaN(v) || v < def.min || v > def.max) fail_('invalid_setting'); }
        else if (def.t === 'b') v = toBool_(v);
        else v = clean_(v, def.max);
        if (k === 'contactEmail' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) fail_('invalid_setting');
        if ((k === 'professionalName' || k === 'address' || k === 'specialty') && !v) fail_('invalid_setting');
        setSettingRaw_(k, v, String(p.actor));
        changed.push(k);
      });
      audit_('settings.updated', 'settings', '', String(p.actor), { keys: changed });
      var s = getSettings_(); delete s.schemaVersion;
      return { settings: s };
    });
  },

  adminNotificationsStatus: function () { return notificationsStatus_(); },

  adminListAudit: function () {
    var rows = readAll_('AuditLog');
    return { events: rows.slice(-100).reverse().map(function (r) { return { timestamp: String(r.timestamp), event: String(r.event), entity: String(r.entity), actor: String(r.actor) }; }) };
  }
};

function findAppt_(id, list) {
  var found = null;
  (list || loadAppointments_()).forEach(function (a) { if (a.appointmentId === id) found = a; });
  if (!found) fail_('not_found');
  return found;
}

/** Choque puro con otros turnos (carga manual con "ignorar horarios"). */
function noOverlap_(ctx, date, start, dur, excludeId) {
  var s = toMin_(start), e = s + dur;
  return !ctx.appts.some(function (a) {
    return a.date === date && OCCUPYING.indexOf(a.status) !== -1 && a.appointmentId !== excludeId && s < toMin_(a.endTime) && toMin_(a.startTime) < e;
  });
}

/** '' si el paciente puede cancelar; si no, el código del motivo. */
function cancelReason_(a, settings) {
  if (a.status !== 'pending' && a.status !== 'confirmed') return 'not_cancellable';
  if (!settings.patientCancellationEnabled) return 'cancellation_disabled';
  var now = now_();
  var minutesUntil = daysBetween_(now.date, a.date) * 1440 + toMin_(a.startTime) - now.minutes;
  if (minutesUntil < settings.patientCancellationLimitHours * 60) return 'too_late';
  return '';
}

/**
 * Busca un turno por credencial. kinds: 'primary' = token original de cancelación; 'secondary' = credencial del recordatorio.
 * Solo se comparan hashes (tiempo constante); el token en claro nunca se guarda.
 */
function findByCredential_(list, token, kinds) {
  var hash = sha256_(token), found = null;
  list.forEach(function (a) {
    if (kinds.indexOf('primary') !== -1 && a.tokenHash && safeEqual_(a.tokenHash, hash)) found = { appt: a, kind: 'primary' };
    else if (kinds.indexOf('secondary') !== -1 && a.reminderTokenHash && safeEqual_(a.reminderTokenHash, hash)) found = { appt: a, kind: 'secondary' };
  });
  return found;
}

/** ÚNICA lógica de cancelación por el paciente (credencial original o secundaria). Debe llamarse con el lock tomado. */
function cancelByPatient_(a, settings, via) {
  var reason = cancelReason_(a, settings);
  if (reason) fail_(reason);
  a.status = 'cancelled'; a.cancelledAt = iso_(); a.cancelledBy = 'patient'; a.updatedAt = iso_();
  markDirty_(a);
  updateRow_('Appointments', a._row, toSheetAppt_(a));
  audit_('appointment.cancelled', 'appointment', a.appointmentId, 'patient', { by: 'patient', via: via });
  return { ok: true, appointment: publicView_(a) };
}
