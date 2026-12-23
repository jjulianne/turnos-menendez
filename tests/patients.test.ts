import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../worker/index';
import { createGasSim, type GasSim } from '../worker/gas-sim';
import { hashPassword } from '../worker/security';

// Lunes 14/12/2026 10:00 (Buenos Aires). Horario simulado: lun–vie 09–13.
const NOW = '2026-12-14T10:00:00-03:00';
let sim: GasSim;
let serviceId: string;
let coverageId: string;
let n = 0;

const book = (over: Record<string, unknown> = {}) =>
  sim.call('createAppointment', {
    serviceId, coverageId, date: '2026-12-16', startTime: '09:00', patientName: 'Ana Pérez', patientDni: '30.111.222',
    phone: `11 5555 ${String(1000 + ++n)}`, idempotencyKey: `idem-${String(n).padStart(20, '0')}`, ...over,
  });
const admin = (action: string, payload: Record<string, unknown> = {}) => sim.call(action, { actor: 'doc', ...payload });
const list = () => admin('adminListAppointments', { includeArchived: true }).appointments as any[];
const idOf = (date: string, time = '09:00') => list().find((a) => a.date === date && a.startTime === time).appointmentId as string;
const set = (id: string, status: string) => admin('adminUpdateAppointment', { appointmentId: id, status });
const patients = () => admin('adminListPatients') as { patients: any[]; withoutDni: number };
const col = (name: string) => (sim.sheets.get('Appointments')!.rows[0] as string[]).indexOf(name);

beforeEach(() => {
  n = 0;
  sim = createGasSim();
  sim.setNow(NOW);
  sim.enableDefaultHours();
  const cfg = sim.call('getPublicConfig');
  serviceId = cfg.services[0].serviceId;
  coverageId = cfg.coverages[0].coverageId;
});

describe('DNI en la reserva', () => {
  it('es obligatorio y se valida (7 u 8 cifras; acepta puntos y espacios)', () => {
    expect(book({ patientDni: undefined }).bizError).toBe('invalid_dni');
    expect(book({ patientDni: '' }).bizError).toBe('invalid_dni');
    expect(book({ patientDni: '123456' }).bizError).toBe('invalid_dni');      // 6 cifras
    expect(book({ patientDni: '123456789' }).bizError).toBe('invalid_dni');   // 9 cifras
    expect(book({ patientDni: 'abcdefgh' }).bizError).toBe('invalid_dni');
    expect(list()).toHaveLength(0);                                            // una reserva inválida no escribe nada
    expect(book({ patientDni: '30.111.222' }).appointment.status).toBeTruthy();
    expect(book({ startTime: '10:00', patientDni: '5 111 222' }).appointment.status).toBeTruthy(); // 7 cifras
  });

  it('se guarda normalizado y como texto', () => {
    book({ patientDni: '30.111.222' });
    expect(list()[0].patientDni).toBe('30111222');
    expect(sim.sheets.get('Appointments')!.formats.get(col('patientDni') + 1)).toBe('@');
  });

  it('nunca sale en las respuestas públicas, ni en correos, eventos o auditoría', () => {
    sim.enableNotifications();
    const r = book({ email: 'ana@example.com' });
    expect(JSON.stringify(r)).not.toContain('30111222');
    expect(JSON.stringify(sim.call('getCancellationInfo', { token: r.cancelToken }))).not.toContain('30111222');
    const everything = JSON.stringify([sim.mails, sim.events(), sim.sheets.get('AuditLog')!.rows]);
    expect(everything).not.toMatch(/30111222|30\.111\.222/);
    expect(everything).toContain('notify.confirmation_sent'); // (y los correos sí salieron)
  });

  it('el panel lo ve y la agenda busca por DNI', () => {
    book();
    book({ startTime: '10:00', patientName: 'Beto Gómez', patientDni: '28333444' });
    expect(list().find((a) => a.patientName === 'Ana Pérez').patientDni).toBe('30111222');
    const found = admin('adminListAppointments', { q: '30.111' }).appointments as any[];
    expect(found.map((a) => a.patientName)).toEqual(['Ana Pérez']);
    expect((admin('adminListAppointments', { q: '28333444' }).appointments as any[]).map((a) => a.patientName)).toEqual(['Beto Gómez']);
  });

  it('la carga manual también lo exige', () => {
    const base = { serviceId, coverageId, date: '2026-12-16', startTime: '11:00', patientName: 'Dora Vega', phone: '4444444444' };
    expect(admin('adminCreateAppointment', base).bizError).toBe('invalid_dni');
    expect(admin('adminCreateAppointment', { ...base, patientDni: '26777888' }).appointment.patientDni).toBe('26777888');
  });

  it('se puede completar el DNI de un turno anterior, con validación', () => {
    book();
    const id = list()[0].appointmentId;
    sim.sheets.get('Appointments')!.rows[1]![col('patientDni')] = ''; // turno cargado antes de pedir el DNI
    expect(list()[0].patientDni).toBeUndefined();
    expect(admin('adminUpdateAppointment', { appointmentId: id, patientDni: '12' }).bizError).toBe('invalid_dni');
    expect(admin('adminUpdateAppointment', { appointmentId: id, patientDni: '30.111.222' }).appointment.patientDni).toBe('30111222');
    const audit = JSON.stringify(sim.sheets.get('AuditLog')!.rows);
    expect(audit).not.toContain('30111222');
  });
});

describe('migración a la versión 5', () => {
  it('agrega la columna sin tocar datos y se puede repetir', () => {
    book();
    const sh = sim.sheets.get('Appointments')!;
    const before = (sh.rows[0] as string[]).indexOf('patientDni');
    expect(before).toBeGreaterThan(0);
    sh.rows = sh.rows.map((r) => r.slice(0, before)) as typeof sh.rows;        // planilla de la versión anterior
    const snapshot = JSON.stringify(sh.rows);
    sim.rerunSetup();
    const rows = sim.sheets.get('Appointments')!.rows as unknown[][];
    expect((rows[0] as string[])[before]).toBe('patientDni');
    expect(JSON.stringify(rows.map((r) => r.slice(0, before)))).toBe(snapshot);
    const once = JSON.stringify(rows);
    sim.rerunSetup();
    expect(JSON.stringify(sim.sheets.get('Appointments')!.rows)).toBe(once);
    expect(sim.call('getPublicConfig').settings.professionalName).toBeTruthy();
  });

  it('un turno viejo sin DNI sigue funcionando y no se agrupa en Pacientes', () => {
    book();
    const id = list()[0].appointmentId;
    sim.sheets.get('Appointments')!.rows[1]![col('patientDni')] = '';
    expect(set(id, 'confirmed').appointment.status).toBe('confirmed');
    expect(admin('adminUpdateAppointment', { appointmentId: id, adminNotes: 'hola' }).appointment.patientDni).toBeUndefined();
    expect(patients()).toMatchObject({ patients: [], withoutDni: 1 });
  });
});

describe('«Menendez» sin tilde', () => {
  it('el valor de fábrica ya no lleva tilde', () => {
    expect(sim.call('getPublicConfig').settings.professionalName).toBe('Lic. María Fernanda Menendez');
  });
  it('actualiza el valor de fábrica anterior, pero no pisa lo que la licenciada escribió', () => {
    const set = (v: string) => { for (const r of sim.sheets.get('Settings')!.rows as string[][]) if (r[0] === 'professionalName') r[1] = v; };
    set('Lic. María Fernanda Menéndez');
    sim.rerunSetup();
    expect(sim.call('getPublicConfig').settings.professionalName).toBe('Lic. María Fernanda Menendez');
    set('Lic. Ana Menéndez');
    sim.rerunSetup();
    expect(sim.call('getPublicConfig').settings.professionalName).toBe('Lic. Ana Menéndez');
  });
});

describe('Pacientes: quién vino y cuántas veces', () => {
  const seed = () => {
    // Ana: 15 atendida, 16 atendida, 17 cancelada, 18 pendiente.  Beto: 15 atendido.
    book({ date: '2026-12-15' }); book({ date: '2026-12-16' }); book({ date: '2026-12-17' }); book({ date: '2026-12-18' });
    book({ date: '2026-12-15', startTime: '10:00', patientName: 'Beto Gómez', patientDni: '28333444' });
    for (const d of ['2026-12-15', '2026-12-16']) { set(idOf(d), 'confirmed'); set(idOf(d), 'completed'); }
    set(idOf('2026-12-17'), 'cancelled');
    set(idOf('2026-12-15', '10:00'), 'confirmed'); set(idOf('2026-12-15', '10:00'), 'completed');
  };

  it('agrupa por DNI y cuenta atendidos, cancelados y próximos', () => {
    seed();
    const { patients: ps, withoutDni } = patients();
    expect(withoutDni).toBe(0);
    expect(ps).toHaveLength(2);
    const ana = ps.find((p) => p.dni === '30111222');
    expect(ana).toMatchObject({ name: 'Ana Pérez', total: 4, attended: 2, cancelled: 1, noShow: 0, upcoming: 1, firstAttended: '2026-12-15', lastAttended: '2026-12-16', nextDate: '2026-12-18', nextTime: '09:00' });
    expect(ana.history.map((h: any) => h.date)).toEqual(['2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15']);
    expect(ps.find((p) => p.dni === '28333444')).toMatchObject({ attended: 1, total: 1, upcoming: 0 });
  });

  it('el mismo DNI escrito con o sin puntos es la misma persona', () => {
    book({ date: '2026-12-15', patientDni: '30.111.222' });
    book({ date: '2026-12-16', patientDni: '30111222' });
    expect(patients().patients).toHaveLength(1);
  });

  it('archivar turnos no borra a la persona ni sus visitas', () => {
    seed();
    for (const a of list().filter((x) => x.status === 'completed' || x.status === 'cancelled')) admin('adminUpdateAppointment', { appointmentId: a.appointmentId, archived: true });
    expect(patients().patients.find((p) => p.dni === '30111222')).toMatchObject({ attended: 2, total: 4 });
  });

  it('los datos de contacto son los del turno más reciente que no se canceló', () => {
    book({ date: '2026-12-15', patientName: 'Ana Perez', phone: '1111111111' });
    book({ date: '2026-12-16', patientName: 'Ana Pérez', phone: '2222222222' });
    book({ date: '2026-12-17', patientName: 'Nombre Cancelado', phone: '3333333333' });
    set(idOf('2026-12-17'), 'cancelled');
    expect(patients().patients[0]).toMatchObject({ name: 'Ana Pérez', phone: '2222222222' });
  });

  it('cuenta las ausencias y exige sesión de administración', () => {
    book({ date: '2026-12-15' });
    set(idOf('2026-12-15'), 'confirmed'); set(idOf('2026-12-15'), 'no_show');
    expect(patients().patients[0]).toMatchObject({ attended: 0, noShow: 1 });
    expect(sim.call('adminListPatients', {}).error).toBe('unauthorized');
  });
});

describe('Worker', () => {
  let hash: string;
  let env: Env;
  beforeAll(async () => { hash = await hashPassword('clave-de-prueba-123'); });
  beforeEach(() => { env = { UPSTREAM: async (a, p) => sim.call(a, p), SESSION_SIGNING_KEY: 'k'.repeat(40), ADMIN_EMAIL: 'doc@consultorio.com', ADMIN_PASSWORD_HASH: hash }; });
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`http://app.test${path}`, { method, headers: { 'content-type': 'application/json', origin: 'http://app.test', 'x-forwarded-for': '8.8.8.8', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  const base = () => ({ serviceId, coverageId, date: '2026-12-16', startTime: '09:00', patientName: 'Ana Pérez', phone: '1155551234', idempotencyKey: 'abcdefabcdefabcdef12' });

  it('el Worker corta un DNI ausente o mal formado antes de llamar a Apps Script', async () => {
    const calls: string[] = [];
    env = { ...env, UPSTREAM: async (a, pl) => { calls.push(a); return sim.call(a, pl); } };
    let ip = 0; // una IP distinta por pedido: este test no debe gastar el límite de reservas por IP de los demás
    for (const bad of [undefined, '', 'abc', '12345', '1234567890123', '30-111-222']) {
      const r = await call('POST', '/api/public/appointments', { ...base(), ...(bad === undefined ? {} : { patientDni: bad }) }, { 'x-forwarded-for': `10.9.0.${++ip}` });
      expect(r.status, String(bad)).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it('la reserva exige un DNI con formato válido', async () => {
    expect((await call('POST', '/api/public/appointments', base())).status).toBe(400);
    expect((await call('POST', '/api/public/appointments', { ...base(), patientDni: 'abc' })).status).toBe(400);
    expect((await call('POST', '/api/public/appointments', { ...base(), patientDni: '12345' })).status).toBe(400);
    const r = await call('POST', '/api/public/appointments', { ...base(), patientDni: '30.111.222' });
    expect(r.status).toBe(200);
    expect(JSON.stringify(await r.json())).not.toContain('30111222');
  });

  it('Pacientes solo se ve con sesión iniciada', async () => {
    expect((await call('POST', '/api/admin/rpc/adminListPatients', {})).status).toBe(401);
    const login = await call('POST', '/api/admin/login', { email: 'doc@consultorio.com', password: 'clave-de-prueba-123' }, { 'x-forwarded-for': '1.1.1.1' });
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    await call('POST', '/api/public/appointments', { ...base(), patientDni: '30111222' });
    const out = (await (await call('POST', '/api/admin/rpc/adminListPatients', {}, { cookie })).json()) as any;
    expect(out.patients[0].dni).toBe('30111222');
  });
});
