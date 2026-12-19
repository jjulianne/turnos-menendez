/**
 * Notificaciones por correo y sincronización con Google Calendar.
 * Vive en el MISMO proyecto que Code.gs (comparte planilla, lock y funciones). Detalle: docs/NOTIFICATIONS.md.
 *
 * Principios:
 *  - Google Sheets sigue siendo la única fuente de verdad. Acá no hay estado fuera de la planilla.
 *  - Una reserva válida NUNCA se pierde por un error de Gmail o Calendar: los efectos externos corren DESPUÉS de que
 *    la reserva quedó guardada, fuera del lock de la reserva y dentro de try/catch.
 *  - Interruptor general: propiedad de script NOTIFICATIONS_MODE = 'live'. Sin ella (o con otro valor) este módulo
 *    no hace nada y las filas nuevas no quedan marcadas.
 *  - Solo se gestionan las filas marcadas con notifyManaged (creadas con el modo en 'live'). Las reservas históricas
 *    no se migran, no reciben envíos retroactivos y no se les crea evento.
 *  - No hay acciones web para "enviar un correo" o "crear un evento". Las únicas entradas nuevas son: confirmar
 *    asistencia (con credencial), la tarea programada y el estado para el panel.
 *  - Los correos y eventos nunca llevan datos clínicos. AuditLog y logs nunca llevan nombre, correo ni tokens.
 *
 * Propiedades de script (Configuración del proyecto → Propiedades del script):
 *   NOTIFICATIONS_MODE   'live' para activar. Cualquier otro valor = apagado.
 *   PUBLIC_BASE_URL      Origen público del sitio, sin barra final (https://turnos.ejemplo.workers.dev). Se usa para armar
 *                        los enlaces de los correos. Nunca se toma de un pedido: evitaría enlaces de phishing.
 *   TEST_MAIL_REDIRECT   (pruebas) Todos los correos salen a esta dirección con prefijo [PRUEBA].
 *   CALENDAR_ID          (opcional) Calendario a usar. Sin valor = calendario principal de la cuenta que despliega.
 *                        Con TEST_MAIL_REDIRECT activo es OBLIGATORIO: sin él no se toca ningún calendario.
 */
var NOTIF_ = {
  MAX_MAIL_ATTEMPTS: 3,
  MAX_CAL_ATTEMPTS: 5,
  REMINDER_FROM_MIN: 24 * 60,        // el recordatorio sale entre 24 h ...
  REMINDER_TO_MIN: 25 * 60,          // ... y 25 h antes del turno
  REMINDER_RETRY_FLOOR_MIN: 120,     // un recordatorio que falló se reintenta hasta 2 h antes
  QUOTA_RESERVE: 20,                 // cupo diario de correo reservado para recordatorios
  STALE_MS: 30 * 60 * 1000,          // un envío "en curso" más viejo que esto pasa a 'unknown' (no se reenvía)
  PENDING_GRACE_MS: 10 * 60 * 1000,
  BATCH: 25
};
var EMAIL_RE_ = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var MONTHS_ES_ = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
var DAYS_ES_ = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/* ───────────────────────── Configuración ───────────────────────── */

function prop_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function notifMode_() { return prop_('NOTIFICATIONS_MODE').toLowerCase() === 'live' ? 'live' : 'off'; }
function testRedirect_() { var v = prop_('TEST_MAIL_REDIRECT').toLowerCase(); return EMAIL_RE_.test(v) ? v : ''; }
function validEmail_(e) { return EMAIL_RE_.test(String(e || '')); }

/** Origen público válido (https, o http solo para localhost). '' si falta o es inválido. */
function baseUrl_() {
  var v = prop_('PUBLIC_BASE_URL').replace(/\/+$/, '');
  if (/^https:\/\/[^\s\/?#]+$/i.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(v)) return v;
  return '';
}

/** Calendario a usar, o null si no corresponde tocar ninguno (modo prueba sin calendario de prueba). */
function calendar_() {
  var id = prop_('CALENDAR_ID');
  if (testRedirect_() && !id) return null;
  var cal = id ? CalendarApp.getCalendarById(id) : CalendarApp.getDefaultCalendar();
  if (!cal) throw new Error('calendar_not_found');
  return cal;
}

/* ───────────────────────── Utilidades ───────────────────────── */

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function longDate_(iso) {
  var p = iso.split('-').map(Number);
  return DAYS_ES_[weekday_(iso)] + ' ' + p[2] + ' de ' + MONTHS_ES_[p[1] - 1] + ' de ' + p[0];
}

function minutesUntil_(a, now) { return daysBetween_(now.date, a.date) * 1440 + toMin_(a.startTime) - now.minutes; }

/** Clasifica un error SIN conservar su mensaje (podría repetir datos de pacientes). */
function errCode_(e) {
  if (e && e.bizCode) return String(e.bizCode);
  var m = String((e && e.message) || '');
  if (/too many times|quota|limit exceeded|service invoked/i.test(m)) return 'quota';
  if (/not found|no encontr/i.test(m)) return 'not_found';
  if (/authoriz|permission|access denied|autoriz/i.test(m)) return 'permission';
  return 'error';
}

/** Escribe SOLO las columnas indicadas de una fila de Appointments. El llamador debe tener el lock. */
function patchRow_(rowNum, changes) {
  var sh = sheet_('Appointments'), headers = headersOf_('Appointments');
  Object.keys(changes).forEach(function (k) {
    var i = headers.indexOf(k);
    if (i === -1) throw new Error('missing_column');
    sh.getRange(rowNum, i + 1).setValue(changes[k]);
  });
}

/**
 * Compare-and-set bajo lock: relee la fila, deja que fn decida (devuelve los cambios o null para no hacer nada),
 * escribe solo esas columnas y devuelve el turno actualizado (o null). Evita pisar cambios concurrentes y
 * garantiza que solo UNA ejecución "reclame" un envío.
 */
function claim_(id, fn) {
  return withLock_(function () {
    var a = findAppt_(id);
    var ch = fn(a);
    if (!ch) return null;
    patchRow_(a._row, ch);
    Object.keys(ch).forEach(function (k) { a[k] = ch[k]; });
    return a;
  });
}

/* ───────────────────────── Estado inicial y marcas ───────────────────────── */

/** Marca un turno nuevo como gestionado por notificaciones (solo si el modo es 'live'). Se llama antes de insertar la fila. */
function initNotify_(a, opts) {
  a.notifyManaged = false;
  if (notifMode_() !== 'live') return;
  a.notifyManaged = true;
  a.calendarSyncStatus = 'pending';
  a.calendarSyncAttempts = 0;
  a.confirmationEmailStatus = opts && opts.confirmation && validEmail_(a.email) ? 'pending' : '';
}

/** Deja el turno marcado para sincronizar Calendar. Se escribe junto con el cambio de estado (misma escritura de fila). */
function markDirty_(a) {
  if (!a.notifyManaged) return;
  a.calendarSyncStatus = 'pending';
  a.calendarSyncAttempts = 0;
}

/** Al reprogramar: la confirmación de asistencia y el recordatorio correspondían al horario anterior. */
function resetForReschedule_(a) {
  if (!a.notifyManaged) return;
  a.attendanceConfirmedAt = '';
  a.reminderStatus = '';
  a.reminderAttempts = 0;
  a.reminderSentAt = '';
  markDirty_(a);
}

/** Se llama después de soltar el lock de cualquier cambio. Nunca lanza. */
function afterChange_(id) {
  try { if (id) syncCalendar_(id); } catch (e) { console.error('afterChange_: ' + errCode_(e)); }
}

/** Efectos de una reserva nueva (fuera del lock de la reserva). token = token original de cancelación. Nunca lanza. */
function notifyCreated_(id, token) {
  try {
    if (notifMode_() !== 'live') return;
    try { sendConfirmationEmail_(id, token); } catch (e1) { console.error('confirmation: ' + errCode_(e1)); }
    syncCalendar_(id);
  } catch (e) { console.error('notifyCreated_: ' + errCode_(e)); }
}

/* ───────────────────────── Google Calendar ───────────────────────── */

/** Evento deseado para un turno, o null si no debe existir (cancelado). La duración sale del turno (duración de la prestación). */
function calendarDesired_(a, settings) {
  if (a.status === 'cancelled') return null;
  var tz = tz_(), test = testRedirect_() ? '[PRUEBA] ' : '';
  var tag = a.status === 'pending' ? '[PENDIENTE] ' : (a.status === 'no_show' ? '[NO ASISTIÓ] ' : '');
  var lines = ['Estado: ' + (a.status === 'pending' ? 'PENDIENTE de confirmación (todavía no fue aprobado)' : (a.status === 'no_show' ? 'No asistió' : (a.status === 'completed' ? 'Atendido' : 'Confirmado')))];
  if (a.serviceNameSnapshot) lines.push('Prestación: ' + a.serviceNameSnapshot);
  if (a.attendanceConfirmedAt) lines.push('El paciente confirmó su asistencia.');
  return {
    title: test + tag + 'Turno - ' + a.patientName,
    start: Utilities.parseDate(a.date + ' ' + a.startTime, tz, 'yyyy-MM-dd HH:mm'),
    end: Utilities.parseDate(a.date + ' ' + a.endTime, tz, 'yyyy-MM-dd HH:mm'),
    description: lines.join('\n'),
    location: settings.address || ''
  };
}

function calendarFingerprint_(a) {
  return [a.date, a.startTime, a.endTime, a.status, a.patientName, a.serviceNameSnapshot, a.attendanceConfirmedAt ? '1' : '0', testRedirect_() ? 'T' : ''].join('|');
}

/** Busca un evento ya creado para este turno (por etiqueta propia) para no duplicar si un intento anterior no llegó a guardar el ID. */
function findEventByTag_(cal, a) {
  var tz = tz_();
  var from = Utilities.parseDate(addDays_(a.date, -1) + ' 00:00', tz, 'yyyy-MM-dd HH:mm');
  var to = Utilities.parseDate(addDays_(a.date, 2) + ' 00:00', tz, 'yyyy-MM-dd HH:mm');
  var found = null;
  cal.getEvents(from, to).forEach(function (ev) { if (!found && ev.getTag('appointmentId') === a.appointmentId) found = ev; });
  return found;
}

/** Lleva Calendar al estado deseado. Idempotente: puede ejecutarse N veces con el mismo resultado. Devuelve las columnas a guardar. */
function reconcileCalendar_(cal, a, settings) {
  var desired = calendarDesired_(a, settings);
  var ev = null;
  if (!desired) {
    if (a.calendarEventId) ev = cal.getEventById(a.calendarEventId);
    if (!ev) ev = findEventByTag_(cal, a);
    if (ev) ev.deleteEvent();
    return { calendarEventId: '', calendarFingerprint: '' };
  }
  var fp = calendarFingerprint_(a);
  if (a.calendarEventId && a.calendarFingerprint === fp) return { calendarEventId: a.calendarEventId, calendarFingerprint: fp }; // nada cambió
  if (a.calendarEventId) ev = cal.getEventById(a.calendarEventId);
  if (!ev) ev = findEventByTag_(cal, a);
  if (!ev) {
    ev = cal.createEvent(desired.title, desired.start, desired.end, { description: desired.description, location: desired.location });
    try { ev.setTag('appointmentId', a.appointmentId); } catch (e) { /* el ID igual se guarda */ }
  } else {
    ev.setTitle(desired.title);
    ev.setTime(desired.start, desired.end);
    ev.setDescription(desired.description);
    ev.setLocation(desired.location);
    try { if (ev.getTag('appointmentId') !== a.appointmentId) ev.setTag('appointmentId', a.appointmentId); } catch (e2) { /* idem */ }
  }
  return { calendarEventId: ev.getId(), calendarFingerprint: fp };
}

/**
 * Sincroniza el evento de UN turno con su estado actual en la planilla. Debe llamarse FUERA de cualquier lock.
 * Un error de Calendar nunca revierte nada: deja calendarSyncStatus='error' para que la tarea programada reintente.
 */
function syncCalendar_(id) {
  if (notifMode_() !== 'live') return;
  try {
    withLock_(function () {
      var a = findAppt_(id);
      if (!a.notifyManaged) return;               // histórico o creado con las notificaciones apagadas: no se toca
      var cal = calendar_();
      if (!cal) return;                           // modo prueba sin calendario de prueba: no se toca ningún calendario
      var settings = getSettings_(), changes;
      try {
        changes = reconcileCalendar_(cal, a, settings);
        changes.calendarSyncStatus = 'synced';
        changes.calendarSyncAttempts = 0;
      } catch (err) {
        var attempts = a.calendarSyncAttempts + 1;
        changes = { calendarSyncStatus: 'error', calendarSyncAttempts: attempts };
        audit_('calendar.sync_error', 'appointment', id, 'system', { code: errCode_(err), attempts: attempts });
      }
      patchRow_(a._row, changes);
    });
  } catch (e) { console.error('syncCalendar_: ' + errCode_(e)); } // p. ej. lock ocupado: queda 'pending' y lo retoma la tarea
}

/* ───────────────────────── Correo ───────────────────────── */

function mailReady_() { return baseUrl_() !== ''; }

function sendMail_(to, subject, html, text, settings) {
  var redirect = testRedirect_();
  var opts = { to: redirect || to, subject: (redirect ? '[PRUEBA] ' : '') + subject, body: text, htmlBody: html, name: settings.professionalName };
  if (settings.contactEmail) opts.replyTo = settings.contactEmail; // el buzón que envía no se lee: las respuestas van al correo de contacto
  MailApp.sendEmail(opts);
}

/** Arma HTML y texto plano a partir de bloques: {p}, {kv:[etiqueta, valor]}, {btn:{url,label,bg}}. */
function renderMail_(settings, blocks) {
  var html = [], text = [];
  blocks.forEach(function (b) {
    if (b.p !== undefined) { html.push('<p style="margin:0 0 14px">' + esc_(b.p) + '</p>'); text.push(b.p, ''); }
    else if (b.kv) { html.push('<p style="margin:0 0 6px"><strong>' + esc_(b.kv[0]) + ':</strong> ' + esc_(b.kv[1]) + '</p>'); text.push(b.kv[0] + ': ' + b.kv[1]); }
    else if (b.btn) {
      html.push('<p style="margin:8px 0 18px"><a href="' + esc_(b.btn.url) + '" style="display:inline-block;padding:13px 24px;border-radius:8px;background:' + b.btn.bg + ';color:#ffffff;text-decoration:none;font-weight:bold">' + esc_(b.btn.label) + '</a></p>');
      text.push(b.btn.label + ': ' + b.btn.url, '');
    }
  });
  var foot = [settings.professionalName, settings.address].filter(Boolean).join(' · ');
  var contact = [settings.contactPhone, settings.contactEmail].filter(Boolean).join(' · ');
  var footHtml = '<hr style="border:0;border-top:1px solid #dde3e8;margin:22px 0 12px"><p style="margin:0;font-size:14px;color:#52606d">' + esc_(foot) + (contact ? '<br>Contacto: ' + esc_(contact) : '') + '</p>';
  text.push('--', foot); if (contact) text.push('Contacto: ' + contact);
  return {
    html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1f2933;max-width:560px">' + html.join('') + footHtml + '</div>',
    text: text.join('\n')
  };
}

function confirmationMail_(a, settings, token) {
  var base = baseUrl_();
  var link = token && base && settings.patientCancellationEnabled ? base + '/turno/cancelar?t=' + token : '';
  var approved = a.status === 'confirmed';
  var blocks = [{ p: 'Hola, ' + a.patientName + ':' }];
  blocks.push({ p: approved ? 'Te confirmamos que tu turno fue registrado correctamente.' : 'Te confirmamos que tu solicitud de turno fue registrada correctamente. El consultorio la revisará y te confirmará el turno.' });
  blocks.push({ kv: ['Fecha', longDate_(a.date)] }, { kv: ['Horario', a.startTime + ' h'] });
  if (settings.address) blocks.push({ kv: ['Lugar', settings.address] });
  blocks.push({ p: '' });
  blocks.push({ p: approved ? 'Te enviaremos un recordatorio por correo electrónico 24 horas antes de tu turno.' : 'Cuando el turno quede confirmado, te enviaremos un recordatorio por correo electrónico 24 horas antes.' });
  if (link) {
    blocks.push({ p: 'Si necesitás cancelar, podés hacerlo desde el siguiente enlace:' }, { btn: { url: link, label: 'Cancelar mi turno', bg: '#8a3b2e' } });
  } else {
    blocks.push({ p: 'Si necesitás cancelar o cambiar el turno, comunicate con el consultorio.' });
  }
  blocks.push({ p: approved ? '¡Te esperamos!' : '¡Gracias!' });
  var r = renderMail_(settings, blocks);
  return { subject: 'Tu turno ha sido registrado correctamente', html: r.html, text: r.text };
}

function reminderMail_(a, settings, token) {
  var base = baseUrl_(), now = now_();
  var d = daysBetween_(now.date, a.date);
  var when = d === 1 ? 'mañana' : (d === 0 ? 'hoy' : 'el ' + longDate_(a.date));
  var canCancel = settings.patientCancellationEnabled && cancelReason_(a, settings) === '';
  var blocks = [{ p: 'Hola, ' + a.patientName + ':' }, { p: 'Te recordamos que ' + when + ' tenés un turno programado.' },
    { kv: ['Fecha', longDate_(a.date)] }, { kv: ['Horario', a.startTime + ' h'] }, { p: '' }, { p: '¿Podés asistir?' },
    { btn: { url: base + '/turno/confirmar?t=' + token, label: 'CONFIRMAR TURNO', bg: '#2f6b4f' } }];
  if (canCancel) blocks.push({ btn: { url: base + '/turno/cancelar?t=' + token, label: 'CANCELAR TURNO', bg: '#8a3b2e' } });
  else blocks.push({ p: 'Si no podés asistir, comunicate con el consultorio.' });
  blocks.push({ p: 'Si ya realizaste alguna de estas acciones, no necesitás hacer nada más.' });
  var r = renderMail_(settings, blocks);
  return { subject: 'Recordatorio de tu turno médico', html: r.html, text: r.text };
}

/**
 * Correo inicial. token = token original de cancelación (solo existe en memoria al reservar). En un reintento llega ''
 * y el correo sale sin enlace: el token original no se puede reconstruir (solo se guarda su hash).
 * Un solo envío por turno: el estado se "reclama" (pending|error → sending) bajo lock antes de enviar.
 */
function sendConfirmationEmail_(id, token) {
  if (!mailReady_()) return;                                       // sin URL pública válida: queda pendiente
  if (MailApp.getRemainingDailyQuota() <= NOTIF_.QUOTA_RESERVE) return; // se reserva cupo para los recordatorios
  var settings = getSettings_();
  var claimed = claim_(id, function (a) {
    var st = a.confirmationEmailStatus;
    if (!a.notifyManaged || (st !== 'pending' && st !== 'error')) return null;
    if (a.confirmationAttempts >= NOTIF_.MAX_MAIL_ATTEMPTS) return null;
    if ((a.status !== 'pending' && a.status !== 'confirmed') || !validEmail_(a.email)) return null;
    return { confirmationEmailStatus: 'sending', confirmationEmailSentAt: iso_(), confirmationAttempts: a.confirmationAttempts + 1 };
  });
  if (!claimed) return;
  var sent = false;
  try {
    var m = confirmationMail_(claimed, settings, token);
    sendMail_(claimed.email, m.subject, m.html, m.text, settings);
    sent = true;
  } catch (err) {
    try {
      claim_(id, function () { return { confirmationEmailStatus: 'error' }; });
      audit_('notify.confirmation_error', 'appointment', id, 'system', { code: errCode_(err), attempts: claimed.confirmationAttempts });
    } catch (e2) { /* queda 'sending' → 'unknown' (no se reenvía) */ }
  }
  if (sent) {
    try {
      claim_(id, function () { return { confirmationEmailStatus: 'sent' }; });
      audit_('notify.confirmation_sent', 'appointment', id, 'system', { withLink: !!token });
    } catch (e3) { /* el correo salió; si no se pudo anotar queda 'sending' → 'unknown', jamás se reenvía */ }
  }
}

/** ¿Corresponde enviar recordatorio ahora? Solo turnos CONFIRMADOS por la licenciada. */
function reminderDue_(a, now) {
  if (!a.notifyManaged || a.archived || a.status !== 'confirmed' || !validEmail_(a.email)) return false;
  var m = minutesUntil_(a, now);
  if (a.reminderStatus === '') return m >= NOTIF_.REMINDER_FROM_MIN && m < NOTIF_.REMINDER_TO_MIN;
  if (a.reminderStatus === 'error') return a.reminderAttempts < NOTIF_.MAX_MAIL_ATTEMPTS && m >= NOTIF_.REMINDER_RETRY_FLOOR_MIN && m < NOTIF_.REMINDER_TO_MIN;
  return false; // sending / sent / unknown: nunca se reenvía
}

/**
 * Envía el recordatorio de UN turno. Emite la credencial secundaria (solo se guarda su hash). El envío se registra
 * ('sending' + hora) ANTES de enviar, bajo lock: dos ejecuciones simultáneas no pueden enviar dos veces.
 */
function sendReminder_(id, summary) {
  var settings = getSettings_(), token = newToken_(), prevHash = '';
  if (MailApp.getRemainingDailyQuota() < 1) return;
  var claimed = claim_(id, function (a) {
    if (!reminderDue_(a, now_())) return null;
    prevHash = a.reminderTokenHash;
    return { reminderStatus: 'sending', reminderSentAt: iso_(), reminderAttempts: a.reminderAttempts + 1, reminderTokenHash: sha256_(token) };
  });
  if (!claimed) return;
  var sent = false;
  try {
    var m = reminderMail_(claimed, settings, token);
    sendMail_(claimed.email, m.subject, m.html, m.text, settings);
    sent = true;
  } catch (err) {
    summary.remindersFailed++;
    try {
      // El enlace nunca salió: se restaura la credencial anterior (si había una ya entregada, sigue válida).
      claim_(id, function () { return { reminderStatus: 'error', reminderTokenHash: prevHash }; });
      audit_('notify.reminder_error', 'appointment', id, 'system', { code: errCode_(err), attempts: claimed.reminderAttempts });
    } catch (e2) { /* queda 'sending' → 'unknown' (no se reenvía) */ }
  }
  if (sent) {
    summary.remindersSent++;
    try {
      claim_(id, function () { return { reminderStatus: 'sent' }; });
      audit_('notify.reminder_sent', 'appointment', id, 'system', {});
    } catch (e3) { /* idem confirmación */ }
  }
}

/* ───────────────────────── Tarea programada ───────────────────────── */

function unstick_(summary) {
  var now = Date.now();
  var kinds = [['confirmationEmailStatus', 'confirmationEmailSentAt', 'confirmation'], ['reminderStatus', 'reminderSentAt', 'reminder']];
  loadAppointments_().forEach(function (a) {
    if (!a.notifyManaged) return;
    kinds.forEach(function (k) {
      if (a[k[0]] !== 'sending') return;
      var t = Date.parse(a[k[1]]);
      if (isNaN(t) || now - t < NOTIF_.STALE_MS) return;
      try {
        var done = claim_(a.appointmentId, function (cur) { if (cur[k[0]] !== 'sending') return null; var ch = {}; ch[k[0]] = 'unknown'; return ch; });
        if (done) { audit_('notify.indeterminate', 'appointment', a.appointmentId, 'system', { kind: k[2] }); summary.indeterminate++; }
      } catch (e) { /* se reintenta en la próxima ejecución */ }
    });
  });
}

function retryCalendar_(summary) {
  loadAppointments_().filter(function (a) {
    return a.notifyManaged && (a.calendarSyncStatus === 'pending' || a.calendarSyncStatus === 'error') && a.calendarSyncAttempts < NOTIF_.MAX_CAL_ATTEMPTS;
  }).slice(0, NOTIF_.BATCH).forEach(function (a) { syncCalendar_(a.appointmentId); summary.calendarRetried++; });
}

function retryConfirmations_(summary) {
  var now = Date.now(), nowAR = now_();
  loadAppointments_().filter(function (a) {
    if (!a.notifyManaged || a.confirmationAttempts >= NOTIF_.MAX_MAIL_ATTEMPTS || minutesUntil_(a, nowAR) < 0) return false;
    if (a.confirmationEmailStatus === 'error') return true;
    return a.confirmationEmailStatus === 'pending' && now - Date.parse(a.createdAt) > NOTIF_.PENDING_GRACE_MS;
  }).slice(0, NOTIF_.BATCH).forEach(function (a) {
    try { sendConfirmationEmail_(a.appointmentId, ''); summary.confirmationsRetried++; } catch (e) { console.error('retryConfirmations_: ' + errCode_(e)); }
  });
}

function sendDueReminders_(summary) {
  var nowAR = now_();
  loadAppointments_().filter(function (a) { return reminderDue_(a, nowAR); }).slice(0, NOTIF_.BATCH).forEach(function (a) {
    try { sendReminder_(a.appointmentId, summary); } catch (e) { console.error('sendDueReminders_: ' + errCode_(e)); }
  });
}

/** Tarea programada (la dispara el Cron del Worker). Cada parte es independiente: si una falla, las demás corren igual. */
function runScheduledTasks_() {
  if (notifMode_() !== 'live') return { ok: true, mode: 'off' };
  var summary = { ok: true, mode: 'live', calendarRetried: 0, confirmationsRetried: 0, remindersSent: 0, remindersFailed: 0, indeterminate: 0 };
  [function () { unstick_(summary); }, function () { retryCalendar_(summary); },
    function () { if (mailReady_()) retryConfirmations_(summary); }, function () { if (mailReady_()) sendDueReminders_(summary); }
  ].forEach(function (step) { try { step(); } catch (e) { console.error('runScheduledTasks_: ' + errCode_(e)); } });
  var did = summary.calendarRetried + summary.confirmationsRetried + summary.remindersSent + summary.remindersFailed + summary.indeterminate;
  if (did > 0) audit_('notify.run', 'system', '', 'cron', { calendarRetried: summary.calendarRetried, confirmationsRetried: summary.confirmationsRetried, remindersSent: summary.remindersSent, remindersFailed: summary.remindersFailed, indeterminate: summary.indeterminate });
  return summary;
}

/* ───────────────────────── Credencial secundaria: confirmar asistencia ───────────────────────── */

/** '' si el paciente puede confirmar; si no, el motivo. Solo turnos confirmados por la licenciada y todavía no pasados. */
function confirmReason_(a) {
  if (!a.notifyManaged || a.status !== 'confirmed') return 'not_confirmable';
  if (minutesUntil_(a, now_()) < 0) return 'not_confirmable';
  return '';
}

function getConfirmationInfo_(p) {
  var token = String(p.token || '');
  if (!/^[a-f0-9]{64}$/.test(token)) return { found: false };
  var found = findByCredential_(loadAppointments_(), token, ['secondary']);
  if (!found) return { found: false };
  var a = found.appt, settings = getSettings_(), reason = confirmReason_(a);
  return {
    found: true, appointment: publicView_(a), alreadyConfirmed: !!a.attendanceConfirmedAt && !reason,
    canConfirm: reason === '' && !a.attendanceConfirmedAt, reason: reason || undefined,
    canCancel: settings.patientCancellationEnabled && cancelReason_(a, settings) === ''
  };
}

function confirmAttendanceByToken_(p) {
  var token = String(p.token || ''), id = '';
  if (!/^[a-f0-9]{64}$/.test(token)) fail_('not_found');
  var res = withLock_(function () {
    var found = findByCredential_(loadAppointments_(), token, ['secondary']);
    if (!found) fail_('not_found');
    var a = found.appt, reason = confirmReason_(a);
    if (reason) fail_(reason);
    if (a.attendanceConfirmedAt) return { ok: true, alreadyConfirmed: true, appointment: publicView_(a) }; // idempotente
    patchRow_(a._row, { attendanceConfirmedAt: iso_(), updatedAt: iso_(), calendarSyncStatus: 'pending', calendarSyncAttempts: 0 });
    audit_('appointment.attendance_confirmed', 'appointment', a.appointmentId, 'patient', { via: 'secondary' });
    id = a.appointmentId;
    return { ok: true, alreadyConfirmed: false, appointment: publicView_(a) };
  });
  if (id) afterChange_(id);
  return res;
}

/* ───────────────────────── Estado para el panel ───────────────────────── */

function notificationsStatus_() {
  var mode = notifMode_(), settings = getSettings_(), redirect = testRedirect_(), calId = prop_('CALENDAR_ID');
  var sender = '', quota = null;
  try { sender = String(Session.getEffectiveUser().getEmail() || ''); } catch (e) { sender = ''; }
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e2) { quota = null; }
  var calendar = mode !== 'live' ? 'disabled' : (redirect && !calId ? 'blocked' : (calId ? 'custom' : 'primary'));
  var warnings = [];
  if (mode === 'live') {
    if (!baseUrl_()) warnings.push('missing_base_url');
    if (!settings.contactEmail) warnings.push('missing_reply_to');
    if (settings.patientCancellationLimitHours > 24) warnings.push('cancel_limit_exceeds_reminder');
    if (redirect) warnings.push('test_mode');
    if (calendar === 'blocked') warnings.push('calendar_blocked');
  }
  var today = now_().date;
  var counts = { calendarPending: 0, calendarError: 0, confirmationError: 0, reminderError: 0, indeterminate: 0 };
  loadAppointments_().forEach(function (a) {
    if (!a.notifyManaged || a.date < today) return;
    if (a.calendarSyncStatus === 'pending') counts.calendarPending++;
    if (a.calendarSyncStatus === 'error') counts.calendarError++;
    if (a.confirmationEmailStatus === 'error') counts.confirmationError++;
    if (a.reminderStatus === 'error') counts.reminderError++;
    if (a.confirmationEmailStatus === 'unknown' || a.reminderStatus === 'unknown') counts.indeterminate++;
  });
  return { mode: mode, senderEmail: sender, replyTo: settings.contactEmail || '', testMode: !!redirect, calendar: calendar, mailQuotaRemaining: quota, counts: counts, warnings: warnings };
}

/**
 * Ejecutar UNA vez desde el editor (Ejecutar → autorizarNotificaciones), con la cuenta de envío, para otorgar los permisos
 * de Gmail y Calendar. Solo LEE (cupo de correo, nombre del calendario y cuenta): no envía correos ni crea eventos.
 * Debe correrse antes de publicar la nueva versión de la implementación.
 */
function autorizarNotificaciones() {
  var out = {
    cuenta: Session.getEffectiveUser().getEmail(),
    cupoDiarioDeCorreos: MailApp.getRemainingDailyQuota(),
    calendario: CalendarApp.getDefaultCalendar().getName(),
    modo: notifMode_(),
    urlPublicaValida: baseUrl_() !== ''
  };
  Logger.log(JSON.stringify(out));
  return out;
}
