/**
 * Worker/BFF. Único punto que habla con Apps Script.
 * - El navegador nunca ve APPS_SCRIPT_URL ni APPS_SCRIPT_SHARED_SECRET.
 * - Sesión del panel: cookie HttpOnly firmada (HMAC) emitida acá; Apps Script solo recibe `actor`.
 * - Defensas: verificación de Origin (CSRF) + SameSite=Strict, límites de uso, honeypot, validación con zod,
 *   mensajes de error genéricos (sin enumeración ni detalles internos).
 */
import { z } from 'zod';
import { RateLimiter, SESSION_TTL_SECONDS, parseCookies, signSession, verifyPassword, verifySession } from './security';

export interface Env {
  APPS_SCRIPT_URL?: string;
  APPS_SCRIPT_SHARED_SECRET?: string;
  SESSION_SIGNING_KEY?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD_HASH?: string;
  ALLOWED_ORIGIN?: string;
  /** Binding de archivos estáticos de Cloudflare (ver [assets] en wrangler.toml). */
  ASSETS?: { fetch(req: Request): Promise<Response> };
  /** Solo desarrollo/tests: reemplaza la llamada HTTP a Apps Script (ver worker/gas-sim.ts). */
  UPSTREAM?: (action: string, payload: Record<string, unknown>) => Promise<unknown>;
}

const COOKIE = 'tm_session';
const limiter = new RateLimiter();

const SECURITY_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });

/** Códigos de negocio de Apps Script → estado HTTP. Lo no listado es 400. */
const BIZ_STATUS: Record<string, number> = {
  slot_unavailable: 409, invalid_transition: 409, too_many_bookings: 429, not_found: 404,
  service_not_found: 404, coverage_not_found: 404, busy: 503, too_late: 409, not_cancellable: 409, cancellation_disabled: 409,
  not_confirmable: 409, invalid_dni: 400,
};

type Upstream = { ok: true; data: any } | { ok: false; res: Response };

async function upstream(env: Env, action: string, payload: Record<string, unknown>): Promise<Upstream> {
  let body: any;
  try {
    if (env.UPSTREAM) {
      body = await env.UPSTREAM(action, payload);
    } else {
      if (!env.APPS_SCRIPT_URL || !env.APPS_SCRIPT_SHARED_SECRET) {
        console.warn('[api] Faltan APPS_SCRIPT_URL o APPS_SCRIPT_SHARED_SECRET (revisá worker/.dev.vars).');
        return { ok: false, res: json({ error: 'not_configured' }, 503) };
      }
      const res = await fetch(env.APPS_SCRIPT_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita preflight en Apps Script
        body: JSON.stringify({ action, secret: env.APPS_SCRIPT_SHARED_SECRET, payload }),
      });
      const text = await res.text();
      try {
        body = JSON.parse(text);
      } catch {
        console.warn(`[api] Apps Script respondió HTML (HTTP ${res.status}). Revisá que la implementación sea "Aplicación web" con acceso "Cualquier usuario" y que la URL termine en /exec.`);
        return { ok: false, res: json({ error: 'upstream_not_json' }, 502) };
      }
    }
  } catch (e) {
    console.warn('[api] No se pudo contactar a Apps Script:', e instanceof Error ? e.message : e);
    return { ok: false, res: json({ error: 'upstream_unreachable' }, 502) };
  }
  if (body?.bizError) return { ok: false, res: json({ error: String(body.bizError) }, BIZ_STATUS[body.bizError] ?? 400) };
  if (body?.error) {
    console.warn(`[api] Apps Script devolvió error: ${body.error}`); // 'unauthorized' = el secreto no coincide
    return { ok: false, res: json({ error: 'upstream_error' }, 502) };
  }
  return { ok: true, data: body };
}

const relay = async (env: Env, action: string, payload: Record<string, unknown>): Promise<Response> => {
  const r = await upstream(env, action, payload);
  return r.ok ? json(r.data) : r.res;
};

const clientIp = (req: Request): string =>
  req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';

async function readJson(req: Request, maxBytes = 20_000): Promise<unknown | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** Defensa CSRF: los pedidos que modifican datos deben venir de nuestro propio origen. */
function originOk(req: Request, url: URL, env: Env, required: boolean): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return !required;
  return origin === url.origin || (!!env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN);
}

/* ───────────── Esquemas públicos ───────────── */

const bookingSchema = z.object({
  serviceId: z.string().min(1).max(80),
  coverageId: z.string().min(1).max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  patientName: z.string().trim().min(3).max(100),
  phone: z.string().trim().min(6).max(30),
  // DNI: se acepta como lo escribe la gente («12.345.678»); Apps Script lo normaliza y valida (7–8 cifras).
  patientDni: z.string().trim().min(7).max(12).regex(/^[\d.\s]+$/),
  email: z.string().trim().max(120).optional().or(z.literal('')),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{16,80}$/),
  website: z.string().max(200).optional(), // honeypot: las personas no lo ven ni lo completan
}).strict();

const tokenSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

/** Acciones de Apps Script que el panel puede invocar (lista cerrada). */
const ADMIN_ACTIONS = new Set([
  'adminDashboard', 'adminListAppointments', 'adminCreateAppointment', 'adminUpdateAppointment', 'adminReschedule',
  'adminGetAvailability', 'adminSaveAvailability', 'adminSaveException', 'adminDeleteException',
  'adminGetSlots', 'adminGetCatalog', 'adminSaveService', 'adminSaveCoverage', 'adminGetSettings', 'adminSaveSettings', 'adminListAudit', 'adminNotificationsStatus', 'adminListPatients',
]);

/* ───────────── Sesión ───────────── */

async function currentSession(req: Request, env: Env) {
  if (!env.SESSION_SIGNING_KEY || env.SESSION_SIGNING_KEY.length < 32) return null;
  return verifySession(env.SESSION_SIGNING_KEY, parseCookies(req.headers.get('cookie'))[COOKIE]);
}

const cookieHeader = (value: string, maxAge: number, secure: boolean): string =>
  `${COOKIE}=${encodeURIComponent(value)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

async function handleLogin(req: Request, url: URL, env: Env): Promise<Response> {
  const ip = clientIp(req);
  if (!env.SESSION_SIGNING_KEY || env.SESSION_SIGNING_KEY.length < 32 || !env.ADMIN_EMAIL || !env.ADMIN_PASSWORD_HASH) {
    console.warn('[api] Login deshabilitado: faltan SESSION_SIGNING_KEY (32+ caracteres), ADMIN_EMAIL o ADMIN_PASSWORD_HASH.');
    return json({ error: 'not_configured' }, 503);
  }
  const FAIL_WINDOW = 15 * 60_000;
  if (limiter.count(`login:${ip}`, FAIL_WINDOW) >= 5 || limiter.count('login:all', FAIL_WINDOW) >= 40) return json({ error: 'rate_limited' }, 429);
  const parsed = z.object({ email: z.string().max(200), password: z.string().min(1).max(200) }).strict().safeParse(await readJson(req, 2_000));
  if (!parsed.success) return json({ error: 'invalid_request' }, 400);
  const emailOk = parsed.data.email.trim().toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase();
  const passOk = await verifyPassword(parsed.data.password, env.ADMIN_PASSWORD_HASH); // se evalúa siempre
  if (!emailOk || !passOk) {
    limiter.take(`login:${ip}`, 1e9, FAIL_WINDOW);
    limiter.take('login:all', 1e9, FAIL_WINDOW);
    return json({ error: 'invalid_credentials' }, 401); // mismo mensaje para usuario o clave incorrectos
  }
  limiter.reset(`login:${ip}`);
  const token = await signSession(env.SESSION_SIGNING_KEY, env.ADMIN_EMAIL.trim().toLowerCase());
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(token, SESSION_TTL_SECONDS, url.protocol === 'https:') });
}

/* ───────────── Router ───────────── */

/**
 * Tarea programada (Cloudflare Cron Trigger, ver wrangler.toml): le pide a Apps Script que reintente Calendar/correo
 * y envíe los recordatorios que correspondan. Toda la lógica (ventana, estados, idempotencia) vive en Apps Script.
 * No hay ruta HTTP equivalente: el navegador no puede dispararla.
 */
export async function runScheduled(env: Env): Promise<void> {
  const r = await upstream(env, 'runScheduledTasks', {});
  if (!r.ok) { console.warn('[cron] runScheduledTasks falló'); return; }
  const d = r.data ?? {};
  if (d.mode === 'live') console.log(`[cron] recordatorios enviados: ${d.remindersSent ?? 0} · fallidos: ${d.remindersFailed ?? 0} · Calendar reintentado: ${d.calendarRetried ?? 0}`);
}

export default {
  async scheduled(_controller: { cron?: string; scheduledTime?: number }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(runScheduled(env));
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      // Todo lo que no es API es la web (SPA): se sirve desde los archivos estáticos.
      return env.ASSETS ? env.ASSETS.fetch(req) : json({ error: 'not_found' }, 404);
    }
    const method = req.method;
    const route = `${method} ${url.pathname}`;
    const mutating = method !== 'GET' && method !== 'HEAD';
    const ip = clientIp(req);
    const isAdminRoute = url.pathname.startsWith('/api/admin/');

    if (mutating && !originOk(req, url, env, isAdminRoute)) return json({ error: 'forbidden' }, 403);
    if (mutating && !(req.headers.get('content-type') ?? '').includes('application/json')) return json({ error: 'invalid_request' }, 415);

    /* — Públicas — */
    switch (route) {
      case 'GET /api/health':
        return json({ ok: true });
      case 'GET /api/health/upstream': // diagnóstico: ¿el Worker logra hablar con Apps Script?
        return relay(env, 'healthCheck', {});
      case 'GET /api/public/config':
        return relay(env, 'getPublicConfig', {});
      case 'GET /api/public/slots': {
        if (!limiter.take(`slots:${ip}`, 90, 60_000)) return json({ error: 'rate_limited' }, 429);
        const q = z.object({ serviceId: z.string().min(1).max(80), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
          .safeParse(Object.fromEntries(url.searchParams));
        return q.success ? relay(env, 'getAvailableSlots', q.data) : json({ error: 'invalid_request' }, 400);
      }
      case 'POST /api/public/appointments': {
        if (!limiter.take(`book:${ip}`, 6, 10 * 60_000)) return json({ error: 'rate_limited' }, 429);
        const body = bookingSchema.safeParse(await readJson(req));
        if (!body.success) return json({ error: 'invalid_request' }, 400);
        const { website, ...data } = body.data;
        if (website) return json({ appointment: { date: data.date, startTime: data.startTime, endTime: data.startTime, serviceName: '', coverageName: '', status: 'pending' } }); // bot: éxito falso, sin escribir nada
        return relay(env, 'createAppointment', data);
      }
      case 'POST /api/public/cancel-info':
      case 'POST /api/public/cancel': {
        if (!limiter.take(`cancel:${ip}`, 20, 10 * 60_000)) return json({ error: 'rate_limited' }, 429);
        const body = tokenSchema.safeParse(await readJson(req, 500));
        if (!body.success) return json(url.pathname.endsWith('info') ? { found: false } : { error: 'not_found' }, url.pathname.endsWith('info') ? 200 : 404);
        return relay(env, url.pathname.endsWith('info') ? 'getCancellationInfo' : 'cancelAppointmentByToken', body.data);
      }
      case 'POST /api/public/confirm-info':
      case 'POST /api/public/confirm': {
        // Confirmación de asistencia con la credencial del recordatorio. Mismas defensas que la cancelación.
        if (!limiter.take(`confirm:${ip}`, 20, 10 * 60_000)) return json({ error: 'rate_limited' }, 429);
        const isInfo = url.pathname.endsWith('info');
        const body = tokenSchema.safeParse(await readJson(req, 500));
        if (!body.success) return json(isInfo ? { found: false } : { error: 'not_found' }, isInfo ? 200 : 404);
        return relay(env, isInfo ? 'getConfirmationInfo' : 'confirmAttendanceByToken', body.data);
      }
      case 'POST /api/admin/login':
        return handleLogin(req, url, env);
      case 'POST /api/admin/logout':
        return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader('', 0, url.protocol === 'https:') });
      case 'GET /api/admin/session': {
        const s = await currentSession(req, env);
        return s ? json({ authenticated: true, user: s.sub }) : json({ authenticated: false }, 401);
      }
    }

    /* — Panel (requiere sesión) — */
    const m = url.pathname.match(/^\/api\/admin\/rpc\/([A-Za-z]+)$/);
    if (method === 'POST' && m) {
      const session = await currentSession(req, env);
      if (!session) return json({ error: 'unauthorized' }, 401);
      const action = m[1] as string;
      if (!ADMIN_ACTIONS.has(action)) return json({ error: 'not_found' }, 404);
      const payload = (await readJson(req, 50_000)) as Record<string, unknown> | null;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ error: 'invalid_request' }, 400);
      return relay(env, action, { ...payload, actor: session.sub }); // `actor` siempre lo fija el Worker
    }

    return json({ error: 'not_found' }, 404);
  },
};
