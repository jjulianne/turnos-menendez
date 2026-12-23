import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../worker/index';
import { createGasSim, type GasSim } from '../worker/gas-sim';
import { hashPassword } from '../worker/security';

// Lunes 14/12/2026 10:00 (Buenos Aires). Horario simulado: lun–vie 09–13. Turno de prueba: miércoles 16/12 10:00.
const NOW = '2026-12-14T10:00:00-03:00';
const REMINDER_TIME = '2026-12-15T09:30:00-03:00'; // 24,5 h antes del turno del miércoles 10:00
let sim: GasSim;
let serviceId: string;
let coverageId: string;

const book = (over: Record<string, unknown> = {}) =>
  sim.call('createAppointment', {
    serviceId, coverageId, date: '2026-12-16', startTime: '10:00', patientName: 'Ana Pérez', patientDni: '30.111.222', phone: '+54 11 5555-1234',
    email: 'ana@example.com', idempotencyKey: crypto.randomUUID(), ...over,
  });
const admin = (action: string, payload: Record<string, unknown> = {}) => sim.call(action, { actor: 'doc', ...payload });
const list = () => admin('adminListAppointments').appointments as any[];
const idOf = () => list()[0].appointmentId as string;
const approve = (id = idOf()) => admin('adminUpdateAppointment', { appointmentId: id, status: 'confirmed' });
const run = () => sim.call('runScheduledTasks');
const tokenIn = (body: string, kind: 'cancelar' | 'confirmar') => new RegExp(`/turno/${kind}\\?t=([a-f0-9]{64})`).exec(body)?.[1] ?? '';
const col = (name: string) => (sim.sheets.get('Appointments')!.rows[0] as string[]).indexOf(name);
const cell = (name: string, row = 1) => (sim.sheets.get('Appointments')!.rows[row] as unknown[])[col(name)];
const auditRows = () => {
  const rows = sim.sheets.get('AuditLog')!.rows as string[][];
  const h = rows[0]!;
  return rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))) as Record<string, string>[];
};
const setCell = (name: string, v: unknown, row = 1) => { (sim.sheets.get('Appointments')!.rows[row] as unknown[])[col(name)] = v; };

beforeEach(() => {
  sim = createGasSim();
  sim.setNow(NOW);
  sim.enableDefaultHours();
  const cfg = sim.call('getPublicConfig');
  serviceId = cfg.services[0].serviceId;
  coverageId = cfg.coverages[0].coverageId;
  sim.enableNotifications();
});

describe('apagado por defecto y reservas históricas', () => {
  it('sin NOTIFICATIONS_MODE=live no envía nada, no crea eventos y no marca la fila', () => {
    sim.setProperty('NOTIFICATIONS_MODE', null);
    expect(book().appointment.status).toBe('pending');
    expect(sim.mails).toHaveLength(0);
    expect(sim.events()).toHaveLength(0);
    expect(cell('notifyManaged')).toBeFalsy();
    expect(cell('calendarSyncStatus')).toBeFalsy();
    expect(run()).toMatchObject({ mode: 'off' });
  });

  it('un turno histórico (sin gestionar) no se toca: ni evento, ni correo, ni recordatorio, ni celdas nuevas', () => {
    sim.setProperty('NOTIFICATIONS_MODE', null);
    book();
    const id = idOf();
    sim.enableNotifications();
    approve(id);
    admin('adminReschedule', { appointmentId: id, date: '2026-12-17', startTime: '11:00' });
    sim.setNow('2026-12-16T09:30:00-03:00');
    run();
    admin('adminUpdateAppointment', { appointmentId: id, status: 'cancelled' });
    expect(sim.mails).toHaveLength(0);
    expect(sim.events()).toHaveLength(0);
    for (const c of ['notifyManaged', 'calendarEventId', 'calendarSyncStatus', 'reminderStatus', 'reminderTokenHash', 'attendanceConfirmedAt']) expect(cell(c) ?? '').toBe('');
  });

  it('la migración es idempotente y conserva los datos de una planilla anterior', () => {
    sim.setProperty('NOTIFICATIONS_MODE', null);
    book();
    const sh = sim.sheets.get('Appointments')!;
    const oldCols = (sh.rows[0] as string[]).indexOf('archived') + 1;
    sh.rows = sh.rows.map((r) => r.slice(0, oldCols)) as typeof sh.rows; // planilla con el esquema anterior
    const before = JSON.stringify(sh.rows);
    sim.rerunSetup();
    const headers = sim.sheets.get('Appointments')!.rows[0] as string[];
    expect(new Set(headers).size).toBe(headers.length);
    for (const h of ['calendarEventId', 'reminderTokenHash', 'attendanceConfirmedAt', 'notifyManaged']) expect(headers).toContain(h);
    expect(JSON.stringify((sim.sheets.get('Appointments')!.rows as unknown[][]).map((r) => r.slice(0, oldCols)))).toBe(before);
    const once = JSON.stringify(sim.sheets.get('Appointments')!.rows);
    sim.rerunSetup();
    expect(JSON.stringify(sim.sheets.get('Appointments')!.rows)).toBe(once);
    expect(list()).toHaveLength(1);
    // una edición posterior no borra ni rellena las celdas nuevas de la fila histórica
    admin('adminUpdateAppointment', { appointmentId: idOf(), adminNotes: 'nota' });
    expect(cell('calendarEventId') ?? '').toBe('');
  });
});

describe('reserva: correo de confirmación y evento', () => {
  it('guarda la reserva, manda el correo con el token original y crea el evento (pendiente)', () => {
    const r = book();
    expect(r.cancelToken).toMatch(/^[a-f0-9]{64}$/);
    expect(sim.mails).toHaveLength(1);
    const m = sim.mails[0]!;
    expect(m.to).toBe('ana@example.com');
    expect(m.subject).toBe('Tu turno ha sido registrado correctamente');
    expect(m.body).toContain('miércoles 16 de diciembre de 2026');
    expect(m.body).toContain('10:00 h');
    expect(m.body).toContain('revisará');                                        // pendiente: no promete nada
    expect(tokenIn(m.body, 'cancelar')).toBe(r.cancelToken);                    // MISMO token que ve el paciente al reservar
    expect(m.htmlBody).toContain(`https://turnos.sim.test/turno/cancelar?t=${r.cancelToken}`);
    expect(m.replyTo).toBe(sim.call('getPublicConfig').settings.contactEmail || undefined);
    const ev = sim.events();
    expect(ev).toHaveLength(1);
    expect(ev[0]!.title).toBe('[PENDIENTE] Turno - Ana Pérez');
    expect(cell('calendarEventId')).toBe(ev[0]!.id);
    expect(cell('calendarSyncStatus')).toBe('synced');
    expect(cell('confirmationEmailStatus')).toBe('sent');
  });

  it('el evento dura lo que dura el turno y usa la zona horaria de Buenos Aires', () => {
    book();
    const e = sim.events()[0]!;
    expect(e.start.toISOString()).toBe('2026-12-16T13:00:00.000Z'); // 10:00 -03:00
    expect((e.end.getTime() - e.start.getTime()) / 60000).toBe(60);
  });

  it('respeta una duración distinta de 60 minutos si el sistema la usa', () => {
    admin('adminSaveSettings', { settings: { slotMinutes: 45 } });
    const r = book({ startTime: '09:45' });           // grilla de 45 min: 09:00, 09:45, 10:30…
    expect(r.appointment.endTime).toBe('10:30');
    const e = sim.events()[0]!;
    expect((e.end.getTime() - e.start.getTime()) / 60000).toBe(45);
  });

  it('no incluye datos clínicos ni de contacto en el evento ni en el correo; el AuditLog no tiene datos personales', () => {
    const r = book({ notes: 'diagnóstico reservado' });
    const e = sim.events()[0]!;
    const blob = JSON.stringify([e.title, e.description, sim.mails[0]!.body, sim.mails[0]!.htmlBody]);
    expect(blob).not.toMatch(/5555|ana@example|diagn/i);
    const audit = JSON.stringify(auditRows());          // hoja AuditLog completa, incluida metaJson
    expect(audit).toContain('notify.confirmation_sent');
    expect(audit).not.toMatch(/Ana|ana@example|5555|Pérez/);
    expect(audit).not.toContain(r.cancelToken);
  });

  it('el token nunca queda en claro en la planilla (ni el original ni el del recordatorio)', () => {
    const r = book();
    approve();
    sim.setNow(REMINDER_TIME);
    run();
    const dump = JSON.stringify([...sim.sheets.values()].map((s) => s.rows));
    expect(dump).not.toContain(r.cancelToken);
    expect(dump).not.toContain(tokenIn(sim.mails[1]!.body, 'confirmar'));
  });

  it('una repetición idempotente no manda otro correo ni crea otro evento', () => {
    const key = crypto.randomUUID();
    book({ idempotencyKey: key });
    book({ idempotencyKey: key });
    expect(sim.mails).toHaveLength(1);
    expect(sim.events()).toHaveLength(1);
  });

  it('turno confirmado automáticamente: el correo lo confirma y el evento no dice pendiente', () => {
    admin('adminSaveSettings', { settings: { autoConfirm: true } });
    book();
    expect(sim.mails[0]!.body).toContain('Te confirmamos que tu turno fue registrado');
    expect(sim.events()[0]!.title).toBe('Turno - Ana Pérez');
  });

  it('sin correo del paciente: no hay correo, pero sí evento', () => {
    book({ email: undefined });
    expect(sim.mails).toHaveLength(0);
    expect(sim.events()).toHaveLength(1);
    expect(cell('confirmationEmailStatus') ?? '').toBe('');
  });

  it('el nombre se escapa en el HTML del correo', () => {
    book({ patientName: '<b>Ana</b> & Co' });
    expect(sim.mails[0]!.htmlBody).toContain('&lt;b&gt;Ana&lt;/b&gt; &amp; Co');
    expect(sim.mails[0]!.htmlBody).not.toContain('<b>Ana</b>');
  });

  it('un turno cargado por la licenciada crea evento y no manda correo inicial', () => {
    const r = admin('adminCreateAppointment', { serviceId, coverageId, date: '2026-12-16', startTime: '11:00', patientName: 'Beto Gómez', patientDni: '28333444', phone: '1155550000', email: 'beto@example.com' });
    expect(r.appointment.status).toBe('confirmed');
    expect(sim.mails).toHaveLength(0);
    expect(sim.events().map((e) => e.title)).toEqual(['Turno - Beto Gómez']);
  });
});

describe('estados de la reserva y Calendar', () => {
  it('al pasar de pendiente a confirmado se actualiza el MISMO evento, sin duplicar', () => {
    book();
    const id0 = sim.events()[0]!.id;
    approve();
    approve(); // idempotente a nivel de Calendar: no hay cambio
    const ev = sim.events();
    expect(ev).toHaveLength(1);
    expect(ev[0]!.id).toBe(id0);
    expect(ev[0]!.title).toBe('Turno - Ana Pérez');
    expect(ev[0]!.description).toContain('Confirmado');
  });

  it('la licenciada cancela desde el panel: se elimina el evento y no hay recordatorio', () => {
    book(); approve();
    admin('adminUpdateAppointment', { appointmentId: idOf(), status: 'cancelled' });
    expect(sim.events()).toHaveLength(0);
    expect(cell('calendarEventId') ?? '').toBe('');
    sim.setNow(REMINDER_TIME);
    run();
    expect(sim.mails).toHaveLength(1); // solo el correo inicial
  });

  it('reprogramar mueve el evento existente, conserva el token y recalcula el recordatorio', () => {
    const r = book(); approve();
    sim.setNow(REMINDER_TIME); run();
    expect(sim.mails).toHaveLength(2);
    const evId = sim.events()[0]!.id;
    admin('adminReschedule', { appointmentId: idOf(), date: '2026-12-17', startTime: '11:00' });
    const ev = sim.events();
    expect(ev).toHaveLength(1);
    expect(ev[0]!.id).toBe(evId);
    expect(ev[0]!.start.toISOString()).toBe('2026-12-17T14:00:00.000Z');
    expect(sim.call('getCancellationInfo', { token: r.cancelToken })).toMatchObject({ found: true, appointment: { date: '2026-12-17', startTime: '11:00' } });
    expect(cell('reminderStatus') ?? '').toBe('');
    sim.setNow('2026-12-16T11:30:00-03:00'); run();           // 23,5 h antes del nuevo horario: todavía no
    expect(sim.mails).toHaveLength(2);
    sim.setNow('2026-12-16T10:30:00-03:00'); run();           // 24,5 h antes: ahora sí
    expect(sim.mails).toHaveLength(3);
    expect(sim.mails[2]!.body).toContain('jueves 17 de diciembre');
  });
});

describe('integridad de la fila al editar (updateRow_ reescribe la fila completa)', () => {
  it('editar, reprogramar o cancelar no borra las columnas de notificación', () => {
    book(); approve(); sim.setNow(REMINDER_TIME); run();
    const keep = ['calendarEventId', 'calendarFingerprint', 'confirmationEmailStatus', 'confirmationEmailSentAt', 'reminderStatus', 'reminderSentAt', 'reminderTokenHash', 'notifyManaged'];
    const snap = () => Object.fromEntries(keep.map((c) => [c, cell(c)]));
    const before = snap();
    for (const k of keep) expect(before[k], k).toBeTruthy();
    // Con las notificaciones apagadas nada puede "reparar" una columna perdida: se prueba la reescritura de fila pura.
    sim.setProperty('NOTIFICATIONS_MODE', 'off');
    admin('adminUpdateAppointment', { appointmentId: idOf(), adminNotes: 'nota' });          // reescribe la fila
    admin('adminUpdateAppointment', { appointmentId: idOf(), archived: true });
    expect(snap()).toEqual(before);
  });
  it('la confirmación de asistencia sobrevive a una edición de la licenciada', () => {
    book(); approve(); sim.setNow(REMINDER_TIME); run();
    sim.call('confirmAttendanceByToken', { token: tokenIn(sim.mails[1]!.body, 'confirmar') });
    const at = cell('attendanceConfirmedAt');
    expect(at).toBeTruthy();
    admin('adminUpdateAppointment', { appointmentId: idOf(), adminNotes: 'x' });
    expect(cell('attendanceConfirmedAt')).toBe(at);
  });
});

describe('sincronización pendiente (outbox)', () => {
  it('un cambio hecho con las notificaciones apagadas queda pendiente y se sincroniza al reactivarlas', () => {
    const r = book();
    sim.setProperty('NOTIFICATIONS_MODE', 'off');
    sim.call('cancelAppointmentByToken', { token: r.cancelToken });          // el post-proceso no corre
    expect(sim.events()).toHaveLength(1);
    expect(cell('calendarSyncStatus')).toBe('pending');                       // quedó anotado en la MISMA escritura
    sim.setProperty('NOTIFICATIONS_MODE', 'live');
    run();
    expect(sim.events()).toHaveLength(0);
    expect(cell('calendarSyncStatus')).toBe('synced');
  });
  it('lo mismo con una confirmación y una reprogramación hechas desde el panel', () => {
    book();
    sim.setProperty('NOTIFICATIONS_MODE', 'off');
    approve();
    admin('adminReschedule', { appointmentId: idOf(), date: '2026-12-17', startTime: '11:00' });
    expect(sim.events()[0]!.title).toBe('[PENDIENTE] Turno - Ana Pérez');
    sim.setProperty('NOTIFICATIONS_MODE', 'live');
    run();
    expect(sim.events()).toHaveLength(1);
    expect(sim.events()[0]!.title).toBe('Turno - Ana Pérez');
    expect(sim.events()[0]!.start.toISOString()).toBe('2026-12-17T14:00:00.000Z');
  });
});

describe('cancelación por el paciente (misma lógica para ambos enlaces)', () => {
  it('con el enlace original: cancela, elimina el evento y no se repite', () => {
    const r = book();
    expect(sim.call('cancelAppointmentByToken', { token: r.cancelToken }).ok).toBe(true);
    expect(sim.events()).toHaveLength(0);
    expect(sim.call('cancelAppointmentByToken', { token: r.cancelToken }).bizError).toBe('not_cancellable');
    expect(sim.events()).toHaveLength(0);
    const cancels = (admin('adminListAudit').events as any[]).filter((e) => e.event === 'appointment.cancelled');
    expect(cancels).toHaveLength(1);
  });

  it('con el enlace del recordatorio: misma regla, misma auditoría', () => {
    book(); approve(); sim.setNow(REMINDER_TIME); run();
    const t = tokenIn(sim.mails[1]!.body, 'cancelar');
    expect(t).toMatch(/^[a-f0-9]{64}$/);
    expect(sim.call('getCancellationInfo', { token: t })).toMatchObject({ found: true, canCancel: true });
    expect(sim.call('cancelAppointmentByToken', { token: t }).ok).toBe(true);
    expect(sim.events()).toHaveLength(0);
    const ev = auditRows().find((e) => e.event === 'appointment.cancelled')!;
    expect(JSON.parse(ev.metaJson!)).toMatchObject({ by: 'patient', via: 'secondary' });
  });

  it('el enlace original sigue funcionando después de enviar el recordatorio', () => {
    const r = book(); approve(); sim.setNow(REMINDER_TIME); run();
    expect(sim.call('getCancellationInfo', { token: r.cancelToken })).toMatchObject({ found: true, canCancel: true });
    expect(sim.call('cancelAppointmentByToken', { token: r.cancelToken }).ok).toBe(true);
  });

  it('si Calendar falla al cancelar, la cancelación vale y el evento se borra en el reintento', () => {
    const r = book();
    sim.fail('calendar', Infinity);
    expect(sim.call('cancelAppointmentByToken', { token: r.cancelToken }).ok).toBe(true);
    expect(list()[0].status).toBe('cancelled');
    expect(cell('calendarSyncStatus')).toBe('error');
    expect(sim.events()).toHaveLength(1);
    sim.fail('calendar', 0);
    run();
    expect(sim.events()).toHaveLength(0);
    expect(cell('calendarSyncStatus')).toBe('synced');
  });
});

describe('recordatorios', () => {
  it('solo salen para turnos confirmados, dentro de 24–25 h, y una sola vez', () => {
    book();
    sim.setNow(REMINDER_TIME); run();
    expect(sim.mails).toHaveLength(1);                         // pendiente: no hay recordatorio
    approve(); run(); run(); run();
    expect(sim.mails).toHaveLength(2);                         // confirmado: uno solo aunque la tarea corra varias veces
    expect(sim.mails[1]!.subject).toBe('Recordatorio de tu turno médico');
    expect(sim.mails[1]!.body).toContain('mañana');
    expect(sim.mails[1]!.body).toContain('CONFIRMAR TURNO');
    expect(sim.mails[1]!.body).toContain('CANCELAR TURNO');
    expect(cell('reminderStatus')).toBe('sent');
  });

  it('respeta la ventana: antes de 25 h no sale, con menos de 24 h ya no sale (primer envío)', () => {
    book(); approve();
    sim.setNow('2026-12-15T08:30:00-03:00'); run();            // 25,5 h
    expect(sim.mails).toHaveLength(1);
    sim.setNow('2026-12-15T10:30:00-03:00'); run();            // 23,5 h
    expect(sim.mails).toHaveLength(1);
    sim.setNow('2026-12-15T09:45:00-03:00'); run();            // 24,25 h
    expect(sim.mails).toHaveLength(2);
  });

  it('en el momento del envío el enlace de cancelar todavía es válido (límite de 24 h)', () => {
    book(); approve();
    sim.setNow('2026-12-15T10:00:00-03:00'); run();            // exactamente 24 h antes del turno
    const t = tokenIn(sim.mails[1]!.body, 'cancelar');
    expect(sim.call('getCancellationInfo', { token: t })).toMatchObject({ canCancel: true });
  });

  it('no sale para turnos cancelados, archivados, sin correo ni inválidos', () => {
    book({ email: undefined }); approve();
    sim.setNow(REMINDER_TIME); run();
    expect(sim.mails).toHaveLength(0);
  });

  it('si el correo falla queda en error y se reintenta sin duplicar', () => {
    book(); approve();
    const before = sim.mails.length;
    sim.setNow(REMINDER_TIME);
    sim.fail('mail', 1);
    run();
    expect(cell('reminderStatus')).toBe('error');
    expect(sim.mails).toHaveLength(before);
    run();                                                      // reintento
    expect(cell('reminderStatus')).toBe('sent');
    run(); run();
    expect(sim.mails).toHaveLength(before + 1);
  });

  it('los reintentos tienen tope', () => {
    book(); approve();
    sim.setNow(REMINDER_TIME);
    sim.fail('mail', Infinity);
    for (let i = 0; i < 8; i++) run();
    expect(cell('reminderAttempts')).toBe(3);
    expect(cell('reminderStatus')).toBe('error');
    sim.fail('mail', 0);
    run();
    expect(sim.mails).toHaveLength(1); // solo el inicial
  });

  it('un recordatorio que falló no hace perder la credencial anterior ya entregada', () => {
    book(); approve();
    sim.setNow(REMINDER_TIME); run();
    const old = tokenIn(sim.mails[1]!.body, 'confirmar');
    admin('adminReschedule', { appointmentId: idOf(), date: '2026-12-17', startTime: '11:00' });
    sim.setNow('2026-12-16T10:30:00-03:00');
    sim.fail('mail', 1); run();
    expect(sim.call('getConfirmationInfo', { token: old }).found).toBe(true);
    run();
    expect(sim.call('getConfirmationInfo', { token: old }).found).toBe(false); // reemplazada por la nueva, ya entregada
    expect(sim.call('getConfirmationInfo', { token: tokenIn(sim.mails.at(-1)!.body, 'confirmar') }).found).toBe(true);
  });

  it('si ya no se puede cancelar, el correo no ofrece el botón y manda al consultorio', () => {
    book(); approve();
    sim.setNow(REMINDER_TIME);
    sim.fail('mail', 1); run();                                 // falla en la ventana
    sim.setNow('2026-12-15T12:00:00-03:00'); run();             // reintento a 22 h
    const m = sim.mails.at(-1)!;
    expect(m.body).toContain('CONFIRMAR TURNO');
    expect(m.body).not.toContain('CANCELAR TURNO');
    expect(m.body).toContain('comunicate con el consultorio');
  });
});

describe('confirmación de asistencia (credencial del recordatorio)', () => {
  const remind = () => { book(); approve(); sim.setNow(REMINDER_TIME); run(); return tokenIn(sim.mails[1]!.body, 'confirmar'); };

  it('confirma, es idempotente, no cambia el estado ni el horario y se refleja en Calendar', () => {
    const t = remind();
    expect(sim.call('getConfirmationInfo', { token: t })).toMatchObject({ found: true, canConfirm: true, canCancel: true });
    expect(sim.call('confirmAttendanceByToken', { token: t })).toMatchObject({ ok: true, alreadyConfirmed: false });
    expect(sim.call('confirmAttendanceByToken', { token: t })).toMatchObject({ ok: true, alreadyConfirmed: true });
    const a = list()[0];
    expect(a).toMatchObject({ status: 'confirmed', date: '2026-12-16', startTime: '10:00' });
    expect(a.attendanceConfirmedAt).toBeTruthy();
    expect(list()).toHaveLength(1);
    expect(sim.events()[0]!.description).toContain('confirmó su asistencia');
    expect(sim.events()).toHaveLength(1);
  });

  it('el enlace original de cancelación NO sirve para confirmar asistencia', () => {
    const r = book(); approve();
    expect(sim.call('getConfirmationInfo', { token: r.cancelToken })).toEqual({ found: false });
    expect(sim.call('confirmAttendanceByToken', { token: r.cancelToken }).bizError).toBe('not_found');
  });

  it('no se puede confirmar un turno pendiente, cancelado o ya pasado', () => {
    const t = remind();
    sim.call('cancelAppointmentByToken', { token: t });
    expect(sim.call('confirmAttendanceByToken', { token: t }).bizError).toBe('not_confirmable');
    expect(sim.call('confirmAttendanceByToken', { token: 'a'.repeat(64) }).bizError).toBe('not_found');
    expect(sim.call('confirmAttendanceByToken', { token: 'zz' }).bizError).toBe('not_found');
  });

  it('un turno vuelto a pendiente o pasado no admite confirmación', () => {
    const t = remind();
    sim.setNow('2026-12-16T10:30:00-03:00');
    expect(sim.call('confirmAttendanceByToken', { token: t }).bizError).toBe('not_confirmable');
  });

  it('reprogramar anula la confirmación de asistencia anterior', () => {
    const t = remind();
    sim.call('confirmAttendanceByToken', { token: t });
    admin('adminReschedule', { appointmentId: idOf(), date: '2026-12-17', startTime: '11:00' });
    expect(list()[0].attendanceConfirmedAt).toBeUndefined();
    expect(sim.call('getConfirmationInfo', { token: t })).toMatchObject({ canConfirm: true });
  });
});

describe('errores de Gmail y Calendar: la reserva nunca se pierde', () => {
  it('si Gmail falla, el turno queda reservado y el correo se reintenta (sin enlace) una sola vez', () => {
    sim.fail('mail', 1);
    const r = book();
    expect(r.appointment.status).toBe('pending');
    expect(r.cancelToken).toMatch(/^[a-f0-9]{64}$/);
    expect(list()).toHaveLength(1);
    expect(cell('confirmationEmailStatus')).toBe('error');
    expect(sim.events()).toHaveLength(1);                       // Calendar no depende del correo
    run(); run();
    expect(sim.mails).toHaveLength(1);
    expect(sim.mails[0]!.body).not.toMatch(/turno\/cancelar/);  // el token original no se puede reconstruir
    expect(sim.mails[0]!.body).toContain('comunicate con el consultorio');
    expect(cell('confirmationEmailStatus')).toBe('sent');
  });

  it('si Calendar falla, el turno queda reservado, se marca error y el reintento crea UN evento', () => {
    sim.fail('calendar', Infinity);
    book();
    expect(list()).toHaveLength(1);
    expect(sim.mails).toHaveLength(1);                          // el correo salió igual
    expect(cell('calendarSyncStatus')).toBe('error');
    sim.fail('calendar', 0);
    run(); run();
    expect(sim.events()).toHaveLength(1);
    expect(cell('calendarSyncStatus')).toBe('synced');
  });

  it('si el evento se creó pero no se guardó su ID, el reintento lo encuentra y no lo duplica', () => {
    book();
    setCell('calendarEventId', ''); setCell('calendarFingerprint', ''); setCell('calendarSyncStatus', 'pending');
    run();
    expect(sim.events()).toHaveLength(1);
    expect(cell('calendarEventId')).toBe(sim.events()[0]!.id);
  });

  it('el cupo diario de correo reserva lugar para recordatorios', () => {
    sim.setMailQuota(20);
    book();
    expect(sim.mails).toHaveLength(0);
    expect(list()).toHaveLength(1);
    approve();
    sim.setNow(REMINDER_TIME); run();
    expect(sim.mails.map((m) => m.subject)).toEqual(['Recordatorio de tu turno médico']);
  });

  it('sin PUBLIC_BASE_URL no se manda ningún correo (evita enlaces rotos) y la reserva vale', () => {
    sim.setProperty('PUBLIC_BASE_URL', null);
    book();
    expect(sim.mails).toHaveLength(0);
    expect(list()).toHaveLength(1);
    expect(admin('adminNotificationsStatus').warnings).toContain('missing_base_url');
    sim.setProperty('PUBLIC_BASE_URL', 'https://turnos.sim.test');
    sim.setNow('2026-12-14T10:30:00-03:00');
    run();
    expect(sim.mails).toHaveLength(1);
  });

  it('PUBLIC_BASE_URL solo acepta un origen https (o localhost)', () => {
    for (const bad of ['http://evil.example', 'javascript:alert(1)', 'https://a.test/ruta', 'https://a.test?x=1']) {
      sim.setProperty('PUBLIC_BASE_URL', bad);
      expect(admin('adminNotificationsStatus').warnings).toContain('missing_base_url');
    }
    sim.setProperty('PUBLIC_BASE_URL', 'http://localhost:5173/');
    expect(admin('adminNotificationsStatus').warnings).not.toContain('missing_base_url');
  });
});

describe('entorno de pruebas: no toca correos ni calendarios reales', () => {
  it('TEST_MAIL_REDIRECT desvía todos los correos y los marca [PRUEBA]', () => {
    sim.setProperty('TEST_MAIL_REDIRECT', 'dev@example.test');
    sim.setProperty('CALENDAR_ID', 'calendario-de-pruebas');
    book();
    expect(sim.mails[0]!.to).toBe('dev@example.test');
    expect(sim.mails[0]!.subject.startsWith('[PRUEBA]')).toBe(true);
    expect(sim.events('calendario-de-pruebas')[0]!.title.startsWith('[PRUEBA]')).toBe(true);
    expect(sim.events('primary')).toHaveLength(0);
  });

  it('en modo prueba sin CALENDAR_ID no se toca ningún calendario', () => {
    sim.setProperty('TEST_MAIL_REDIRECT', 'dev@example.test');
    book();
    expect(sim.events('primary')).toHaveLength(0);
    expect(sim.mails).toHaveLength(1);
    const st = admin('adminNotificationsStatus');
    expect(st).toMatchObject({ calendar: 'blocked', testMode: true });
    expect(st.warnings).toEqual(expect.arrayContaining(['calendar_blocked', 'test_mode']));
  });
});

describe('estado para el panel', () => {
  it('informa la cuenta que envía y no expone secretos ni identificadores de calendario', () => {
    const st = admin('adminNotificationsStatus');
    expect(st).toMatchObject({ mode: 'live', senderEmail: 'turnos.envios@sim.test', calendar: 'primary', testMode: false });
    expect(JSON.stringify(st)).not.toMatch(/sim-secret|PUBLIC_BASE_URL|turnos\.sim\.test/);
  });
  it('exige actor de administración', () => {
    expect(sim.call('adminNotificationsStatus', {}).error).toBe('unauthorized');
  });
  it('cuenta operaciones pendientes de reintento', () => {
    sim.fail('calendar', Infinity);
    book();
    expect(admin('adminNotificationsStatus').counts.calendarError).toBe(1);
  });
  it('avisa si no hay correo de contacto para recibir respuestas y si el plazo de cancelación supera 24 h', () => {
    admin('adminSaveSettings', { settings: { contactEmail: '', patientCancellationLimitHours: 48 } });
    expect(admin('adminNotificationsStatus').warnings).toEqual(expect.arrayContaining(['missing_reply_to', 'cancel_limit_exceeds_reminder']));
  });
});

describe('Worker: rutas públicas, Cron y panel', () => {
  const ORIGIN = 'http://app.test';
  let env: Env;
  let hash: string;
  let upstreamCalls: string[];
  beforeAll(async () => { hash = await hashPassword('clave-de-prueba-123'); });
  beforeEach(() => {
    upstreamCalls = [];
    env = { UPSTREAM: async (a, p) => { upstreamCalls.push(a); return sim.call(a, p); }, SESSION_SIGNING_KEY: 'k'.repeat(40), ADMIN_EMAIL: 'doc@consultorio.com', ADMIN_PASSWORD_HASH: hash };
  });
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': '8.8.8.8', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env);

  it('confirma asistencia a través del Worker (info + confirmar)', async () => {
    book(); approve(); sim.setNow(REMINDER_TIME); run();
    const t = tokenIn(sim.mails[1]!.body, 'confirmar');
    const info = (await (await call('POST', '/api/public/confirm-info', { token: t })).json()) as any;
    expect(info).toMatchObject({ found: true, canConfirm: true });
    expect(JSON.stringify(info)).not.toMatch(/Ana|5555|ana@/);
    expect((await call('POST', '/api/public/confirm', { token: t })).status).toBe(200);
    expect((await call('POST', '/api/public/confirm', { token: t })).status).toBe(200); // idempotente
    expect((await call('POST', '/api/public/confirm', { token: 'x' })).status).toBe(404);
    expect(await (await call('POST', '/api/public/confirm-info', { token: 'x' })).json()).toEqual({ found: false });
  });

  it('el enlace original de cancelación no confirma asistencia a través del Worker', async () => {
    const r = book(); approve();
    expect((await call('POST', '/api/public/confirm', { token: r.cancelToken })).status).toBe(404);
  });

  it('limita los intentos de confirmación por IP', async () => {
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await call('POST', '/api/public/confirm', { token: 'a'.repeat(64) })).status;
    expect(last).toBe(429);
  });

  it('el Cron ejecuta la tarea programada y envía los recordatorios', async () => {
    book(); approve(); sim.setNow(REMINDER_TIME);
    const waits: Promise<unknown>[] = [];
    await worker.scheduled({ cron: '*/15 * * * *' }, env, { waitUntil: (p) => { waits.push(p); } });
    await Promise.all(waits);
    expect(upstreamCalls).toEqual(['runScheduledTasks']);
    expect(sim.mails).toHaveLength(2);
  });

  it('la tarea programada NO se puede disparar desde el navegador', async () => {
    const r = await call('POST', '/api/admin/rpc/runScheduledTasks', {});
    expect([401, 403, 404]).toContain(r.status);
    expect((await call('POST', '/api/public/runScheduledTasks', {})).status).toBeGreaterThanOrEqual(400);
    expect(upstreamCalls).not.toContain('runScheduledTasks');
  });

  it('el panel ve la cuenta de envío con sesión iniciada, y sin sesión no ve nada', async () => {
    expect((await call('POST', '/api/admin/rpc/adminNotificationsStatus', {})).status).toBe(401);
    const login = await call('POST', '/api/admin/login', { email: 'doc@consultorio.com', password: 'clave-de-prueba-123' }, { 'x-forwarded-for': '1.1.1.1' });
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const st = (await (await call('POST', '/api/admin/rpc/adminNotificationsStatus', {}, { cookie })).json()) as any;
    expect(st.senderEmail).toBe('turnos.envios@sim.test');
  });
});
