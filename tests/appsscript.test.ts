import { beforeEach, describe, expect, it } from 'vitest';
import { createGasSim, type GasSim } from '../worker/gas-sim';

// Lunes 14/12/2026 10:00 (hora de Buenos Aires). Horario simulado: lun–vie 09–13.
const NOW = '2026-12-14T10:00:00-03:00';
let sim: GasSim;
let serviceId: string;
let coverageId: string;

const book = (over: Record<string, unknown> = {}) =>
  sim.call('createAppointment', {
    serviceId, coverageId, date: '2026-12-16', startTime: '10:00', patientName: 'Ana Pérez', phone: '+54 11 5555-1234',
    idempotencyKey: crypto.randomUUID(), ...over,
  });

beforeEach(() => {
  sim = createGasSim();
  sim.setNow(NOW);
  sim.enableDefaultHours();
  const cfg = sim.call('getPublicConfig');
  serviceId = cfg.services[0].serviceId;
  coverageId = cfg.coverages[0].coverageId;
});

describe('seguridad de la API', () => {
  it('rechaza secreto incorrecto y acciones desconocidas', () => {
    expect(sim.call('getPublicConfig', {}, 'otro').error).toBe('unauthorized');
    expect(sim.call('noExiste').error).toBe('unknown_action');
    expect(sim.call('constructor').error).toBe('unknown_action');
  });
  it('las acciones de admin exigen actor', () => {
    expect(sim.call('adminListAppointments', {}).error).toBe('unauthorized');
  });
  it('la config pública no expone datos internos', () => {
    const cfg = sim.call('getPublicConfig');
    expect(cfg.settings).not.toHaveProperty('slotMinutes');
    expect(cfg.settings).not.toHaveProperty('schemaVersion');
    expect(JSON.stringify(cfg)).not.toMatch(/SHARED_SECRET|sim-secret/);
  });
});

describe('motor de horarios', () => {
  it('ofrece 4 turnos de 60 min entre 09 y 13 y nada el fin de semana', () => {
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-20' }) as unknown as { date: string; startTime: string }[];
    expect(s.filter((x) => x.date === '2026-12-16').map((x) => x.startTime)).toEqual(['09:00', '10:00', '11:00', '12:00']);
    expect(s.some((x) => x.date === '2026-12-19' || x.date === '2026-12-20')).toBe(false);
  });
  it('respeta aviso mínimo y no ofrece el mismo día por defecto', () => {
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-14', to: '2026-12-14' }) as unknown as unknown[];
    expect(s).toHaveLength(0);
  });
  it('un día cerrado no ofrece nada', () => {
    sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', type: 'closed' } });
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-16' }) as unknown as unknown[];
    expect(s).toHaveLength(0);
  });
  it('una licencia con período cierra todos los días de corrido con una sola carga', () => {
    const r = sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', endDate: '2026-12-22', type: 'closed', reason: 'Vacaciones' } }) as any;
    expect(r.exception.endDate).toBe('2026-12-22');
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-23' }) as unknown as { date: string }[];
    expect(s.some((x) => x.date >= '2026-12-16' && x.date <= '2026-12-22')).toBe(false);
    expect(s.some((x) => x.date === '2026-12-23')).toBe(true);
  });
  it('rechaza un período invertido o de más de un año, y un día suelto sigue funcionando', () => {
    expect(sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-20', endDate: '2026-12-16', type: 'closed' } }).bizError).toBe('invalid_request');
    expect(sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', endDate: '2028-01-01', type: 'closed' } }).bizError).toBe('invalid_request');
    const one = sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', type: 'closed' } }) as any;
    expect(one.exception.endDate).toBe('2026-12-16');
  });
  it('la config pública informa los días de atención para resaltarlos en el calendario', () => {
    const cfg = sim.call('getPublicConfig', {}) as any;
    expect(cfg.openWeekdays).toEqual([1, 2, 3, 4, 5]);
    const { rules } = sim.call('adminGetAvailability', { actor: 't' }) as unknown as { rules: any[] };
    rules[3].enabled = false;
    sim.call('adminSaveAvailability', { actor: 't', rules });
    expect((sim.call('getPublicConfig', {}) as any).openWeekdays).toEqual([1, 2, 4, 5]);
  });
  it('horario especial reemplaza al semanal y un bloqueo parcial descuenta', () => {
    sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', type: 'special_hours', ranges: [{ start: '15:00', end: '17:00' }] } });
    sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-17', type: 'blocked', ranges: [{ start: '10:00', end: '11:00' }] } });
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-17' }) as unknown as { date: string; startTime: string }[];
    expect(s.filter((x) => x.date === '2026-12-16').map((x) => x.startTime)).toEqual(['15:00', '16:00']);
    expect(s.filter((x) => x.date === '2026-12-17').map((x) => x.startTime)).toEqual(['09:00', '11:00', '12:00']);
  });
  it('respeta pausas semanales', () => {
    const { rules } = sim.call('adminGetAvailability', { actor: 't' }) as unknown as { rules: any[] };
    rules[3].breaks = [{ start: '11:00', end: '12:00' }];
    expect(sim.call('adminSaveAvailability', { actor: 't', rules }).ok).toBe(true);
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-16' }) as unknown as { startTime: string }[];
    expect(s.map((x) => x.startTime)).toEqual(['09:00', '10:00', '12:00']);
  });
  it('valida rangos inválidos y días activos sin horario', () => {
    const { rules } = sim.call('adminGetAvailability', { actor: 't' }) as unknown as { rules: any[] };
    rules[1].ranges = [{ start: '13:00', end: '09:00' }];
    expect(sim.call('adminSaveAvailability', { actor: 't', rules }).bizError).toBe('invalid_ranges');
    rules[1].ranges = [{ start: '09:00', end: '12:00' }, { start: '11:00', end: '13:00' }];
    expect(sim.call('adminSaveAvailability', { actor: 't', rules }).bizError).toBe('overlapping_ranges');
  });
  it('rechaza rangos de fecha inválidos o demasiado largos', () => {
    expect(sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2027-12-16' }).bizError).toBe('invalid_range');
    expect(sim.call('getAvailableSlots', { serviceId, from: 'x', to: 'y' }).bizError).toBe('invalid_range');
  });
});

describe('reserva', () => {
  it('crea un turno pendiente, oculta el horario y no expone datos del paciente', () => {
    const r = book();
    expect(r.appointment).toMatchObject({ date: '2026-12-16', startTime: '10:00', endTime: '11:00', status: 'pending' });
    expect(JSON.stringify(r)).not.toMatch(/Ana|5555/);
    expect(r.cancelToken).toMatch(/^[a-f0-9]{64}$/);
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-16' }) as unknown as { startTime: string }[];
    expect(s.map((x) => x.startTime)).not.toContain('10:00');
  });
  it('dos solicitudes por el mismo horario: solo una confirma', () => {
    const a = book({ phone: '1111111111' });
    const b = book({ phone: '2222222222', patientName: 'Beto Gómez' });
    expect([a.bizError, b.bizError].filter(Boolean)).toEqual(['slot_unavailable']);
  });
  it('es idempotente: reintentar con la misma clave no duplica ni vuelve a dar token', () => {
    const key = crypto.randomUUID();
    const a = book({ idempotencyKey: key });
    const b = book({ idempotencyKey: key });
    expect(b.replayed).toBe(true);
    expect(b.cancelToken).toBeUndefined();
    expect(a.appointment).toEqual(b.appointment);
    const list = sim.call('adminListAppointments', { actor: 't' }).appointments;
    expect(list).toHaveLength(1);
  });
  it('rechaza horarios fuera de agenda, datos inválidos y prestaciones inexistentes', () => {
    expect(book({ startTime: '15:00' }).bizError).toBe('slot_unavailable');
    expect(book({ date: '2026-12-19' }).bizError).toBe('slot_unavailable');
    expect(book({ date: '2026-12-10' }).bizError).toBe('slot_unavailable');
    expect(book({ patientName: 'A' }).bizError).toBe('invalid_name');
    expect(book({ phone: 'abc' }).bizError).toBe('invalid_phone');
    expect(book({ email: 'no-es-mail' }).bizError).toBe('invalid_email');
    expect(book({ serviceId: 'x' }).bizError).toBe('service_not_found');
    expect(book({ coverageId: 'x' }).bizError).toBe('coverage_not_found');
    expect(book({ idempotencyKey: 'corta' }).bizError).toBe('invalid_request');
  });
  it('limita turnos vigentes por teléfono', () => {
    expect(book({ startTime: '09:00' }).appointment).toBeTruthy();
    expect(book({ startTime: '10:00' }).appointment).toBeTruthy();
    expect(book({ startTime: '11:00' }).bizError).toBe('too_many_bookings');
  });
  it('autoConfirm confirma directamente', () => {
    sim.call('adminSaveSettings', { actor: 't', settings: { autoConfirm: true } });
    expect(book().appointment.status).toBe('confirmed');
  });
  it('neutraliza texto con apariencia de fórmula y caracteres de control', () => {
    book({ patientName: '=HYPERLINK("x")\n\tJuan' });
    const a = sim.call('adminListAppointments', { actor: 't' }).appointments[0];
    expect(a.patientName).not.toMatch(/[\n\t]/);
    expect(sim.sheets.get('Appointments')!.formats.get(7)).toBe('@'); // patientName se guarda como texto
  });
});

describe('cancelación por token', () => {
  it('cancela, libera el horario y audita; el token no sirve dos veces', () => {
    const { cancelToken } = book();
    const info = sim.call('getCancellationInfo', { token: cancelToken });
    expect(info).toMatchObject({ found: true, canCancel: true });
    expect(sim.call('cancelAppointmentByToken', { token: cancelToken }).ok).toBe(true);
    expect(sim.call('cancelAppointmentByToken', { token: cancelToken }).bizError).toBe('not_cancellable');
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-16', to: '2026-12-16' }) as unknown as { startTime: string }[];
    expect(s.map((x) => x.startTime)).toContain('10:00');
    const ev = sim.call('adminListAudit', { actor: 't' }).events.map((e: any) => e.event);
    expect(ev).toContain('appointment.cancelled');
  });
  it('no distingue tokens inexistentes de malformados y no filtra datos', () => {
    expect(sim.call('getCancellationInfo', { token: 'x' })).toEqual({ found: false });
    expect(sim.call('getCancellationInfo', { token: 'a'.repeat(64) })).toEqual({ found: false });
    expect(sim.call('cancelAppointmentByToken', { token: 'a'.repeat(64) }).bizError).toBe('not_found');
  });
  it('respeta el límite de horas y la opción deshabilitada', () => {
    const { cancelToken } = book({ date: '2026-12-15', startTime: '12:00' }); // ~26 h
    sim.setNow('2026-12-15T09:00:00-03:00');                                   // faltan 3 h
    expect(sim.call('cancelAppointmentByToken', { token: cancelToken }).bizError).toBe('too_late');
    sim.setNow(NOW);
    sim.call('adminSaveSettings', { actor: 't', settings: { patientCancellationEnabled: false } });
    expect(sim.call('cancelAppointmentByToken', { token: cancelToken }).bizError).toBe('cancellation_disabled');
  });
  it('sin cancelación habilitada no se emite token', () => {
    sim.call('adminSaveSettings', { actor: 't', settings: { patientCancellationEnabled: false } });
    expect(book().cancelToken).toBeUndefined();
  });
  it('no guarda el token en claro', () => {
    const { cancelToken } = book();
    const dump = JSON.stringify([...sim.sheets.values()].map((s) => s.rows));
    expect(dump).not.toContain(cancelToken);
  });
});

describe('panel', () => {
  it('cancelar desde el panel libera el horario y respeta transiciones', () => {
    book();
    const id = sim.call('adminListAppointments', { actor: 't' }).appointments[0].appointmentId;
    expect(sim.call('adminUpdateAppointment', { actor: 't', appointmentId: id, status: 'completed' }).bizError).toBe('invalid_transition');
    expect(sim.call('adminUpdateAppointment', { actor: 't', appointmentId: id, status: 'confirmed' }).appointment.status).toBe('confirmed');
    const c = sim.call('adminUpdateAppointment', { actor: 't', appointmentId: id, status: 'cancelled', cancellationReason: 'Pidió cambio' });
    expect(c.appointment).toMatchObject({ status: 'cancelled', cancelledBy: 'admin', cancellationReason: 'Pidió cambio' });
    expect(sim.call('adminUpdateAppointment', { actor: 't', appointmentId: id, status: 'confirmed' }).bizError).toBe('invalid_transition');
    expect(book().appointment).toBeTruthy(); // el horario volvió a estar libre
  });
  it('reprogramar mueve el turno; si el destino falla, conserva el original', () => {
    book();
    book({ startTime: '11:00', phone: '3333333333', patientName: 'Carla Ruiz' });
    const [first] = sim.call('adminListAppointments', { actor: 't' }).appointments;
    const bad = sim.call('adminReschedule', { actor: 't', appointmentId: first.appointmentId, date: '2026-12-16', startTime: '11:00' });
    expect(bad.bizError).toBe('slot_unavailable');
    const after = sim.call('adminListAppointments', { actor: 't' }).appointments.find((a: any) => a.appointmentId === first.appointmentId);
    expect(after).toMatchObject({ date: '2026-12-16', startTime: '10:00' });
    const ok = sim.call('adminReschedule', { actor: 't', appointmentId: first.appointmentId, date: '2026-12-17', startTime: '09:00' });
    expect(ok.appointment).toMatchObject({ date: '2026-12-17', startTime: '09:00', endTime: '10:00' });
  });
  it('permite reprogramar dentro de su propio horario y a un horario ya pasado solo con override', () => {
    book();
    const id = sim.call('adminListAppointments', { actor: 't' }).appointments[0].appointmentId;
    expect(sim.call('adminReschedule', { actor: 't', appointmentId: id, date: '2026-12-16', startTime: '10:00' }).appointment).toBeTruthy();
    expect(sim.call('adminReschedule', { actor: 't', appointmentId: id, date: '2026-12-16', startTime: '16:00' }).bizError).toBe('slot_unavailable');
    expect(sim.call('adminReschedule', { actor: 't', appointmentId: id, date: '2026-12-16', startTime: '16:00', override: true }).appointment).toBeTruthy();
  });
  it('turno manual: valida solapamiento y respeta override', () => {
    const base = { actor: 't', serviceId, coverageId, date: '2026-12-16', startTime: '10:00', patientName: 'Dora Vega', phone: '4444444444' };
    expect(sim.call('adminCreateAppointment', base).appointment).toMatchObject({ source: 'admin', status: 'confirmed' });
    expect(sim.call('adminCreateAppointment', { ...base, phone: '5555555555', patientName: 'Ema Sosa' }).bizError).toBe('slot_unavailable');
    expect(sim.call('adminCreateAppointment', { ...base, startTime: '18:00', override: true }).appointment).toBeTruthy();
  });
  it('cerrar un día informa cuántos turnos quedan afectados', () => {
    book();
    const r = sim.call('adminSaveException', { actor: 't', exception: { date: '2026-12-16', type: 'closed', reason: 'Feriado' } });
    expect(r.affectedAppointments).toBe(1);
  });
  it('dashboard y búsqueda', () => {
    book();
    expect(sim.call('adminDashboard', { actor: 't' }).counts).toMatchObject({ pending: 1, next7Days: 1 });
    expect(sim.call('adminListAppointments', { actor: 't', q: 'ana' }).appointments).toHaveLength(1);
    expect(sim.call('adminListAppointments', { actor: 't', q: '5555' }).appointments).toHaveLength(1);
    expect(sim.call('adminListAppointments', { actor: 't', q: 'zzz' }).appointments).toHaveLength(0);
  });
  it('servicios, coberturas y ajustes se editan y se reflejan en la web pública', () => {
    sim.call('adminSaveService', { actor: 't', service: { name: 'Estudio largo', durationMinutes: 30, publicDescription: 'x' } });
    sim.call('adminSaveCoverage', { actor: 't', coverage: { coverageId, name: 'Swiss Medical', active: false } });
    sim.call('adminSaveSettings', { actor: 't', settings: { logisticsNote: 'Timbre 2B', horizonDays: 90 } });
    const cfg = sim.call('getPublicConfig');
    expect(cfg.services.map((s: any) => s.name)).toContain('Estudio largo');
    expect(cfg.coverages.map((c: any) => c.name)).not.toContain('Swiss Medical');
    expect(cfg.settings).toMatchObject({ logisticsNote: 'Timbre 2B', horizonDays: 90 });
    const short = cfg.services.find((s: any) => s.name === 'Estudio largo');
    const s = sim.call('getAvailableSlots', { serviceId: short.serviceId, from: '2026-12-16', to: '2026-12-16' }) as unknown as unknown[];
    expect(s).toHaveLength(8); // 4 horas con turnos de 30 min
  });
  it('ajustes: rechaza claves bloqueadas, desconocidas y valores fuera de rango', () => {
    expect(sim.call('adminSaveSettings', { actor: 't', settings: { schemaVersion: 9 } }).bizError).toBe('invalid_request');
    expect(sim.call('adminSaveSettings', { actor: 't', settings: { nope: 1 } }).bizError).toBe('invalid_request');
    expect(sim.call('adminSaveSettings', { actor: 't', settings: { horizonDays: 5000 } }).bizError).toBe('invalid_setting');
  });
  it('el aviso mínimo cuenta hacia adelante entre días', () => {
    sim.call('adminSaveSettings', { actor: 't', settings: { minNoticeHours: 48 } });
    const s = sim.call('getAvailableSlots', { serviceId, from: '2026-12-15', to: '2026-12-16' }) as unknown as { date: string; startTime: string }[];
    expect(s.some((x) => x.date === '2026-12-15')).toBe(false);
    expect(s.filter((x) => x.date === '2026-12-16').map((x) => x.startTime)).toEqual(['10:00', '11:00', '12:00']); // 16/12 09:00 es < 48 h
  });
});

describe('horarios para el panel', () => {
  it('ofrece el mismo día y no aplica aviso mínimo; excluye el propio turno al reprogramar', () => {
    const t = sim.call('adminGetSlots', { actor: 't', serviceId, date: '2026-12-14' }) as unknown as { startTime: string }[];
    expect(t.map((x) => x.startTime)).toEqual(['09:00', '10:00', '11:00', '12:00']);
    book();
    const id = sim.call('adminListAppointments', { actor: 't' }).appointments[0].appointmentId;
    const without = sim.call('adminGetSlots', { actor: 't', serviceId, date: '2026-12-16' }) as unknown as { startTime: string }[];
    const withSelf = sim.call('adminGetSlots', { actor: 't', serviceId, date: '2026-12-16', excludeId: id }) as unknown as { startTime: string }[];
    expect(without.map((x) => x.startTime)).not.toContain('10:00');
    expect(withSelf.map((x) => x.startTime)).toContain('10:00');
  });
});

describe('migración de tratamiento (Dra. → Lic.)', () => {
  it('actualiza solo los textos que conservan el valor original y respeta los editados', () => {
    const rows = sim.sheets.get('Settings')!.rows;
    const set = (key: string, value: string) => { const r = rows.find((x) => x[0] === key)!; r[1] = value; };
    set('professionalName', 'Dra. María Fernanda Menéndez');
    set('confirmationText', 'Texto propio de la licenciada');
    sim.rerunSetup();
    const s = sim.call('getPublicConfig').settings;
    expect(s.professionalName).toBe('Lic. María Fernanda Menéndez');
    expect(s.confirmationText).toBe('Texto propio de la licenciada');
  });
});
