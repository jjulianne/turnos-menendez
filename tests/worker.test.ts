import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import worker, { type Env } from '../worker/index';
import { createGasSim, type GasSim } from '../worker/gas-sim';
import { hashPassword, signSession, verifySession, verifyPassword } from '../worker/security';

const ORIGIN = 'http://app.test';
const KEY = 'k'.repeat(40);
let sim: GasSim;
let env: Env;
let hash: string;

beforeAll(async () => { hash = await hashPassword('clave-de-prueba-123'); });
beforeEach(() => {
  sim = createGasSim();
  sim.setNow('2026-12-14T10:00:00-03:00');
  sim.enableDefaultHours();
  env = { UPSTREAM: async (a, p) => sim.call(a, p), SESSION_SIGNING_KEY: KEY, ADMIN_EMAIL: 'Doc@Consultorio.com', ADMIN_PASSWORD_HASH: hash };
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, {
    method, headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': headers['x-forwarded-for'] ?? '9.9.9.9', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);

async function login(): Promise<string> {
  const r = await call('POST', '/api/admin/login', { email: 'doc@consultorio.com', password: 'clave-de-prueba-123' }, { 'x-forwarded-for': '1.1.1.1' });
  expect(r.status).toBe(200);
  const cookie = r.headers.get('set-cookie')!;
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Strict/);
  return cookie.split(';')[0]!;
}

describe('seguridad criptográfica', () => {
  it('hash de clave: verifica correcta, rechaza incorrecta y formatos rotos', async () => {
    expect(await verifyPassword('clave-de-prueba-123', hash)).toBe(true);
    expect(await verifyPassword('otra', hash)).toBe(false);
    expect(await verifyPassword('x', undefined)).toBe(false);
    expect(await verifyPassword('x', 'basura')).toBe(false);
  });
  it('sesión: detecta manipulación, firma ajena y vencimiento', async () => {
    const t = await signSession(KEY, 'a@b.c');
    expect((await verifySession(KEY, t))?.sub).toBe('a@b.c');
    expect(await verifySession(KEY, t.slice(0, -2) + 'xx')).toBeNull();
    expect(await verifySession('z'.repeat(40), t)).toBeNull();
    expect(await verifySession(KEY, t, Date.now() + 9 * 3600_000)).toBeNull();
    expect(await verifySession(KEY, 'a.b')).toBeNull();
  });
});

describe('panel', () => {
  it('sin sesión no hay acceso a ninguna acción', async () => {
    expect((await call('POST', '/api/admin/rpc/adminDashboard', {})).status).toBe(401);
    expect((await call('GET', '/api/admin/session')).status).toBe(401);
    expect((await call('POST', '/api/admin/rpc/adminDashboard', {}, { cookie: 'tm_session=falsa.firma' })).status).toBe(401);
  });
  it('login correcto da acceso; incorrecto da error genérico', async () => {
    const bad = await call('POST', '/api/admin/login', { email: 'doc@consultorio.com', password: 'mala' });
    expect(bad.status).toBe(401);
    const bad2 = await call('POST', '/api/admin/login', { email: 'otro@x.com', password: 'clave-de-prueba-123' });
    expect(await bad2.json()).toEqual(await bad.json());
    const cookie = await login();
    const r = await call('POST', '/api/admin/rpc/adminDashboard', {}, { cookie });
    expect(r.status).toBe(200);
    expect(((await (await call('GET', '/api/admin/session', undefined, { cookie })).json()) as any).authenticated).toBe(true);
  });
  it('bloquea tras 5 intentos fallidos desde la misma IP', async () => {
    for (let i = 0; i < 5; i++) await call('POST', '/api/admin/login', { email: 'x@y.z', password: 'mala' }, { 'x-forwarded-for': '7.7.7.7' });
    const r = await call('POST', '/api/admin/login', { email: 'doc@consultorio.com', password: 'clave-de-prueba-123' }, { 'x-forwarded-for': '7.7.7.7' });
    expect(r.status).toBe(429);
  });
  it('CSRF: rechaza origen ajeno y falta de Origin en el panel', async () => {
    const cookie = await login();
    expect((await call('POST', '/api/admin/rpc/adminDashboard', {}, { cookie, origin: 'http://evil.test' })).status).toBe(403);
    const noOrigin = await worker.fetch(new Request(`${ORIGIN}/api/admin/rpc/adminDashboard`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' }), env);
    expect(noOrigin.status).toBe(403);
  });
  it('lista cerrada de acciones y el actor lo fija el Worker', async () => {
    const cookie = await login();
    expect((await call('POST', '/api/admin/rpc/healthCheck', {}, { cookie })).status).toBe(404);
    expect((await call('POST', '/api/admin/rpc/__proto__', {}, { cookie })).status).toBe(404);
    await call('POST', '/api/admin/rpc/adminSaveSettings', { settings: { logisticsNote: 'x' }, actor: 'impostor' }, { cookie });
    const ev = (await (await call('POST', '/api/admin/rpc/adminListAudit', {}, { cookie })).json()) as any;
    expect(ev.events[0].actor).toBe('doc@consultorio.com');
  });
  it('sin configuración de acceso, el login queda deshabilitado', async () => {
    env = { UPSTREAM: env.UPSTREAM };
    expect((await call('POST', '/api/admin/login', { email: 'a', password: 'b' })).status).toBe(503);
  });
});

describe('flujo público a través del Worker', () => {
  it('reserva, aparece en el panel y se cancela con el token', async () => {
    const cfg = (await (await call('GET', '/api/public/config')).json()) as any;
    const svc = cfg.services[0].serviceId, cov = cfg.coverages[0].coverageId;
    const slots = (await (await call('GET', `/api/public/slots?serviceId=${svc}&from=2026-12-16&to=2026-12-16`)).json()) as any[];
    expect(slots.length).toBeGreaterThan(0);
    const body = { serviceId: svc, coverageId: cov, date: '2026-12-16', startTime: slots[0].startTime, patientName: 'Ana Pérez', patientDni: '30.111.222', phone: '11 5555 1234', idempotencyKey: 'abcdefabcdefabcdef12' };
    const ok = await call('POST', '/api/public/appointments', body);
    expect(ok.status).toBe(200);
    const created = (await ok.json()) as any;
    expect(JSON.stringify(created)).not.toMatch(/Ana|5555/);
    const dup = await call('POST', '/api/public/appointments', { ...body, idempotencyKey: 'zzzzzzzzzzzzzzzzzzzz', patientName: 'Otra Persona', phone: '11 6666 0000' });
    expect(dup.status).toBe(409);
    const cookie = await login();
    const list = (await (await call('POST', '/api/admin/rpc/adminListAppointments', {}, { cookie })).json()) as any;
    expect(list.appointments[0].patientName).toBe('Ana Pérez');
    const info = (await (await call('POST', '/api/public/cancel-info', { token: created.cancelToken })).json()) as any;
    expect(info.found).toBe(true);
    expect((await call('POST', '/api/public/cancel', { token: created.cancelToken })).status).toBe(200);
    expect((await call('POST', '/api/public/cancel', { token: created.cancelToken })).status).toBe(409);
  });
  it('valida entradas, ignora campos extra y atrapa bots con el honeypot', async () => {
    const cfg = (await (await call('GET', '/api/public/config')).json()) as any;
    const base = { serviceId: cfg.services[0].serviceId, coverageId: cfg.coverages[0].coverageId, date: '2026-12-16', startTime: '10:00', patientName: 'Bot Bot', patientDni: '30111222', phone: '1155551234', idempotencyKey: 'abcdefabcdefabcdef12' };
    expect((await call('POST', '/api/public/appointments', { ...base, status: 'confirmed' })).status).toBe(400); // .strict(): no se puede forzar estado
    expect((await call('POST', '/api/public/appointments', { ...base, date: 'mañana' })).status).toBe(400);
    expect((await call('POST', '/api/public/appointments', { ...base, website: 'http://spam' })).status).toBe(200);
    expect(sim.call('adminListAppointments', { actor: 't' }).appointments).toHaveLength(0);
    expect((await call('GET', '/api/public/slots?serviceId=x')).status).toBe(400);
    expect(((await (await call('POST', '/api/public/cancel-info', { token: 'x' })).json()) as any).found).toBe(false);
  });
  it('los errores de Apps Script no filtran detalles internos', async () => {
    env.UPSTREAM = async () => ({ error: 'unauthorized' });
    const r = await call('GET', '/api/public/config');
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'upstream_error' });
  });
});
