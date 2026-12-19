/**
 * Simulador de Apps Script + Google Sheets en memoria (SOLO desarrollo y tests).
 * Ejecuta el MISMO apps-script/Code.gs dentro de un contexto `vm` con servicios falsos
 * (SpreadsheetApp, LockService, Utilities, PropertiesService, ContentService).
 * También simula Gmail (MailApp), Calendar (CalendarApp) y las propiedades de script, con inyección de fallas:
 * NUNCA se envía un correo real ni se toca un calendario real desde acá.
 * Permite probar el flujo completo sin planilla real y fijar la hora para tests deterministas.
 * No se importa desde worker/index.ts: nunca viaja al bundle de producción.
 */
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Cell = string | number | boolean | Date | null;

class FakeSheet {
  rows: Cell[][] = [];
  formats = new Map<number, string>();
  constructor(public name: string) {}
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(1, ...this.rows.map((r) => r.length)); }
  getMaxRows() { return Math.max(this.rows.length, 1000); }
  appendRow(r: Cell[]) { this.rows.push([...r]); }
  setFrozenRows() {}
  deleteRow(n: number) { this.rows.splice(n - 1, 1); }
  getDataRange() { return this.getRange(1, 1, Math.max(this.rows.length, 1), this.getLastColumn()); }
  getRange(row: number, col: number, nr = 1, nc = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.rows[row - 1 + i]?.[col - 1 + j] ?? '')),
      setValues: (vals: Cell[][]) => {
        vals.forEach((r, i) => {
          while (sh.rows.length < row + i) sh.rows.push([]);
          r.forEach((v, j) => { (sh.rows[row - 1 + i] as Cell[])[col - 1 + j] = v; });
        });
      },
      setValue: (v: Cell) => {
        while (sh.rows.length < row) sh.rows.push([]);
        (sh.rows[row - 1] as Cell[])[col - 1] = v;
      },
      clearContent: () => {
        for (let i = 0; i < nr; i++) if (sh.rows[row - 1 + i]) for (let j = 0; j < nc; j++) (sh.rows[row - 1 + i] as Cell[])[col - 1 + j] = '';
      },
      setNumberFormat: (f: string) => { for (let j = 0; j < nc; j++) sh.formats.set(col + j, f); },
    };
  }
}

function fmt(d: Date, tz: string, pattern: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  return pattern.replace('yyyy', parts.year!).replace('MM', parts.month!).replace('dd', parts.day!).replace('HH', parts.hour!).replace('mm', parts.minute!);
}

export interface SentMail { to: string; subject: string; body: string; htmlBody: string; name?: string; replyTo?: string }
export interface FakeEvent { id: string; title: string; start: Date; end: Date; description: string; location: string; tags: Record<string, string>; deleted: boolean }
export type FailKind = 'mail' | 'calendar';

export interface GasSim {
  /** Llama a una acción como lo haría el Worker. Devuelve el JSON de Apps Script. */
  call(action: string, payload?: Record<string, unknown>, secret?: string): Record<string, any>;
  /** Fija "ahora" (ISO con zona, p. ej. 2026-12-14T10:00:00-03:00). */
  setNow(iso: string | null): void;
  sheets: Map<string, FakeSheet>;
  /** Habilita lunes a viernes 09–13 (equivale a que la licenciada active los días en el panel). */
  enableDefaultHours(): void;
  /** Vuelve a ejecutar setup() (migración idempotente). */
  rerunSetup(): void;
  SECRET: string;
  /** Propiedad de script (NOTIFICATIONS_MODE, PUBLIC_BASE_URL, TEST_MAIL_REDIRECT, CALENDAR_ID…). null la borra. */
  setProperty(key: string, value: string | null): void;
  /** Activa las notificaciones como en producción: modo live + URL pública de prueba. */
  enableNotifications(baseUrl?: string): void;
  /** Correos que se habrían enviado. */
  mails: SentMail[];
  /** Eventos vivos de un calendario ('primary' por defecto). */
  events(calendarId?: string): FakeEvent[];
  /** Hace fallar las próximas n llamadas (o todas, con n = Infinity) de ese servicio. 0 lo restablece. */
  fail(kind: FailKind, n?: number): void;
  setMailQuota(n: number): void;
  /** Cuenta que "despliega" el script (la que envía y dueña del calendario). */
  senderEmail: string;
}

export function createGasSim(): GasSim {
  const SECRET = 'sim-secret-sim-secret-sim-secret-0123456789';
  const sheets = new Map<string, FakeSheet>();
  let fixedNow: number | null = null;

  const props: Record<string, string> = { SHARED_SECRET: SECRET };
  const mails: SentMail[] = [];
  const calendars = new Map<string, FakeEvent[]>();
  const failures: Record<FailKind, number> = { mail: 0, calendar: 0 };
  let mailQuota = 100;
  let eventSeq = 0;
  const guard = (kind: FailKind) => {
    if (failures[kind] > 0) { failures[kind]--; throw new Error(kind === 'mail' ? 'Exception: Service invoked too many times for one day: email.' : 'Exception: Calendar service failed'); }
  };
  const calOf = (id: string) => { if (!calendars.has(id)) calendars.set(id, []); return calendars.get(id) as FakeEvent[]; };
  const wrapEvent = (e: FakeEvent) => ({
    getId: () => { guard('calendar'); return e.id; },
    getTag: (k: string) => { guard('calendar'); return e.tags[k] ?? null; },
    setTag: (k: string, v: string) => { guard('calendar'); e.tags[k] = v; },
    setTitle: (t: string) => { guard('calendar'); e.title = t; },
    setDescription: (t: string) => { guard('calendar'); e.description = t; },
    setLocation: (t: string) => { guard('calendar'); e.location = t; },
    setTime: (a: Date, b: Date) => { guard('calendar'); e.start = a; e.end = b; },
    deleteEvent: () => { guard('calendar'); e.deleted = true; },
  });
  const fakeCalendar = (id: string) => ({
    getId: () => id,
    createEvent: (title: string, start: Date, end: Date, o: { description?: string; location?: string } = {}) => {
      guard('calendar');
      const e: FakeEvent = { id: `evt${++eventSeq}@sim`, title, start, end, description: o.description ?? '', location: o.location ?? '', tags: {}, deleted: false };
      calOf(id).push(e);
      return wrapEvent(e);
    },
    getEventById: (eid: string) => { guard('calendar'); const e = calOf(id).find((x) => x.id === eid && !x.deleted); return e ? wrapEvent(e) : null; },
    getEvents: (from: Date, to: Date) => { guard('calendar'); return calOf(id).filter((e) => !e.deleted && e.start < to && e.end > from).map(wrapEvent); },
  });

  const ss = {
    getSheetByName: (n: string) => sheets.get(n) ?? null,
    insertSheet: (n: string) => { const s = new FakeSheet(n); sheets.set(n, s); return s; },
  };
  const RealDate = Date;
  class SimDate extends RealDate {
    constructor(...args: any[]) {
      // @ts-expect-error spread en constructor de Date
      if (args.length === 0 && fixedNow !== null) super(fixedNow); else super(...args);
    }
    static override now() { return fixedNow ?? RealDate.now(); }
  }

  const context: Record<string, unknown> = {
    console: { error: () => {}, log: () => {}, warn: () => {} },
    Date: SimDate,
    JSON, Math, Object, Array, String, Number, RegExp, Error, isNaN,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => sim.senderEmail }) },
    MailApp: {
      getRemainingDailyQuota: () => mailQuota,
      sendEmail: (m: SentMail) => { guard('mail'); mailQuota--; mails.push({ ...m }); },
    },
    CalendarApp: {
      getDefaultCalendar: () => fakeCalendar('primary'),
      getCalendarById: (id: string) => (id === 'no-existe' ? null : fakeCalendar(id)),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ getContent: () => t, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => randomUUID(),
      formatDate: (d: Date, tz: string, p: string) => fmt(d, tz, p),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Apps Script devuelve bytes con signo: replicamos ese comportamiento.
      sleep: () => {},
      // Solo el formato que usa Notifications.gs: 'yyyy-MM-dd HH:mm' interpretado en la zona indicada.
      parseDate: (str: string, tz: string) => {
        const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(str);
        if (!m) throw new Error('parseDate: formato no soportado');
        const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
        const f = fmt(new RealDate(asUtc), tz, 'yyyy-MM-dd HH:mm').split(/[- :]/).map(Number);
        const tzAsUtc = Date.UTC(f[0]!, f[1]! - 1, f[2]!, f[3]!, f[4]!);
        return new RealDate(asUtc - (tzAsUtc - asUtc));
      },
      computeDigest: (_a: string, s: string) => Array.from(createHash('sha256').update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    },
  };
  vm.createContext(context);
  // El proyecto de Apps Script tiene varios archivos que comparten el mismo ámbito global.
  for (const file of ['Code.gs', 'Notifications.gs']) {
    vm.runInContext(readFileSync(fileURLToPath(new URL(`../apps-script/${file}`, import.meta.url)), 'utf-8'), context, { filename: file });
  }
  vm.runInContext('setup()', context);

  const sim: GasSim = {
    SECRET,
    sheets,
    mails,
    senderEmail: 'turnos.envios@sim.test',
    setProperty: (k, v) => { if (v === null) delete props[k]; else props[k] = v; },
    enableNotifications: (baseUrl = 'https://turnos.sim.test') => { props.NOTIFICATIONS_MODE = 'live'; props.PUBLIC_BASE_URL = baseUrl; },
    events: (calendarId = 'primary') => (calendars.get(calendarId) ?? []).filter((e) => !e.deleted),
    fail: (kind, n = 1) => { failures[kind] = n; },
    setMailQuota: (n) => { mailQuota = n; },
    setNow: (iso) => { fixedNow = iso ? new RealDate(iso).getTime() : null; },
    call(action, payload = {}, secret = SECRET) {
      (context as any).__req = { postData: { contents: JSON.stringify({ action, secret, payload }) } };
      const res = vm.runInContext('doPost(__req)', context) as { getContent(): string };
      return JSON.parse(res.getContent());
    },
    rerunSetup() { vm.runInContext('setup()', context); },
    enableDefaultHours() {
      const rules = Array.from({ length: 7 }, (_, d) => ({
        weekday: d, enabled: d >= 1 && d <= 5, ranges: d >= 1 && d <= 5 ? [{ start: '09:00', end: '13:00' }] : [], breaks: [],
      }));
      const r = sim.call('adminSaveAvailability', { actor: 'sim', rules });
      if (r.error || r.bizError) throw new Error('enableDefaultHours: ' + JSON.stringify(r));
    },
  };
  return sim;
}
