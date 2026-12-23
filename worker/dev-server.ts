/**
 * Servidor local para desarrollo: ejecuta el MISMO código de worker/index.ts sobre Node,
 * sin necesitar el runtime de Cloudflare (workerd), que no corre en macOS < 13.5.
 * Solo para desarrollo. En producción se despliega con `wrangler deploy`.
 *
 * Uso:  npm run worker:dev                    (lee worker/.dev.vars, usa Apps Script real)
 *       DEMO_MODE=true npm run worker:dev     (planilla simulada en memoria + usuario demo, sin Apps Script)
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import worker, { runScheduled, type Env } from './index';
import type { GasSim } from './gas-sim';
import { hashPassword } from './security';

const PORT = Number(process.env.PORT ?? 8787);
const DEMO = process.env.DEMO_MODE === 'true';
let demoSim: GasSim | null = null; // solo en modo demo: permite inspeccionar correos y Calendar simulados

function loadDevVars(): Record<string, string> {
  const vars: Record<string, string> = {};
  try {
    const raw = readFileSync(fileURLToPath(new URL('./.dev.vars', import.meta.url)), 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && m[1] && !line.trim().startsWith('#')) vars[m[1]] = (m[2] ?? '').replace(/^["']|["']$/g, '');
    }
  } catch {
    console.warn('[dev] No encontré worker/.dev.vars (ok si usás DEMO_MODE=true).');
  }
  return vars;
}

async function buildEnv(): Promise<Env> {
  if (!DEMO) return loadDevVars() as Env;
  // Modo demo: todo en memoria. Importa el simulador solo acá (nunca forma parte del Worker de producción).
  const { createGasSim } = await import('./gas-sim');
  const sim = createGasSim();
  demoSim = sim;
  sim.enableDefaultHours();
  const cfg = sim.call('getPublicConfig') as any;
  const svc = cfg.services[0].serviceId as string, cov = cfg.coverages[0].coverageId as string;
  // Datos de ejemplo con historia, para poder probar la Agenda y «Pacientes»: algunos vinieron varias veces,
  // otros nunca, uno faltó y uno canceló. Los turnos del pasado se cargan "viajando" en el tiempo y se vuelve a la hora real.
  const AR = 'America/Argentina/Buenos_Aires';
  const dateOf = (offset: number) => new Date(Date.now() + offset * 86400000).toLocaleDateString('en-CA', { timeZone: AR });
  const covs = cfg.coverages as { coverageId: string }[];
  const P = {
    laura: { name: 'Laura Gómez', dni: '30.111.222', phone: '11 4444-1001', cov: 0 },
    carlos: { name: 'Carlos Díaz', dni: '28333444', phone: '11 4444-1002', cov: 1 },
    marta: { name: 'Marta Ríos', dni: '12.456.789', phone: '11 4444-1003', cov: 0 },
    julian: { name: 'Julián Paz', dni: '40555666', phone: '11 4444-1004', cov: 1 },
    sofia: { name: 'Sofía Luna', dni: '5.111.222', phone: '11 4444-1005', cov: 0 },
  } as const;
  const seed = (offset: number, who: keyof typeof P, hour: number, outcome?: 'completed' | 'no_show' | 'confirmed' | 'cancelled') => {
    const person = P[who];
    // Si ese día no se atiende (fin de semana, feriado), se usa el siguiente día con horarios.
    let date = '', slot: { startTime: string } | undefined;
    for (let k = 0; k < 5 && !slot; k++) {
      date = dateOf(offset + k);
      const slots = sim.call('getAvailableSlots', { serviceId: svc, from: date, to: date }) as unknown as { startTime: string }[];
      slot = slots.find((x) => x.startTime >= `${String(hour).padStart(2, '0')}:00`) ?? slots[0];
    }
    if (!slot) return;
    const r = sim.call('createAppointment', { serviceId: svc, coverageId: covs[person.cov % covs.length]?.coverageId ?? cov, date, startTime: slot.startTime, patientName: person.name, patientDni: person.dni, phone: person.phone, idempotencyKey: randomBytes(12).toString('hex') }) as any;
    const id = r?.appointment && (sim.call('adminListAppointments', { actor: 'demo', from: date, to: date, includeArchived: true }) as any).appointments.find((a: any) => a.startTime === slot.startTime)?.appointmentId;
    if (!id || !outcome) return;
    const set = (status: string) => sim.call('adminUpdateAppointment', { actor: 'demo', appointmentId: id, status });
    if (outcome === 'cancelled') { set('cancelled'); return; }
    set('confirmed');
    if (outcome !== 'confirmed') set(outcome);
  };
  sim.setNow(`${dateOf(-40)}T08:00:00-03:00`);
  seed(-33, 'laura', 9, 'completed'); seed(-26, 'laura', 9, 'completed'); seed(-12, 'laura', 10, 'completed');
  seed(-30, 'carlos', 11, 'completed'); seed(-24, 'marta', 9, 'completed'); seed(-9, 'marta', 12, 'no_show'); seed(-20, 'sofia', 10, 'completed');
  sim.setNow(null);
  seed(1, 'carlos', 9); seed(1, 'julian', 10); seed(1, 'sofia', 11, 'confirmed'); seed(2, 'laura', 9, 'confirmed');
  seed(2, 'marta', 10, 'cancelled'); seed(3, 'julian', 9); seed(4, 'carlos', 10, 'confirmed');
  // Notificaciones ACTIVAS pero con Gmail/Calendar simulados: ningún correo sale y ningún calendario real se toca.
  // Los turnos de arriba quedan como "históricos" (sin gestionar), igual que pasaría al activar la función en producción.
  sim.enableNotifications('http://localhost:5173');
  return {
    UPSTREAM: async (action, payload) => sim.call(action, payload),
    ADMIN_EMAIL: 'demo@local',
    ADMIN_PASSWORD_HASH: await hashPassword('demo-demo-1234'),
    SESSION_SIGNING_KEY: randomBytes(32).toString('base64url'),
  };
}

// En desarrollo el navegador llega por Vite (:5173) y el proxy cambia el Host: se acepta ese origen para la verificación CSRF.
const env: Env = { ALLOWED_ORIGIN: 'http://localhost:5173', ...(await buildEnv()) };

const isLoopback = (addr?: string) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr ?? '');
const linkify = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');

/** Herramientas SOLO de desarrollo (este archivo no forma parte del Worker de producción). Solo desde localhost. */
async function devTools(method: string, path: string, body: string): Promise<{ status: number; type: string; text: string } | null> {
  if (!path.startsWith('/__dev/')) return null;
  const j = (o: unknown, status = 200) => ({ status, type: 'application/json', text: JSON.stringify(o, null, 2) });
  if (method === 'POST' && path === '/__dev/scheduled') {
    // Equivale a que Cloudflare dispare el Cron: recordatorios y reintentos.
    if (env.UPSTREAM) return j(await env.UPSTREAM('runScheduledTasks', {}));
    await runScheduled(env);
    return j({ ok: true, note: 'Apps Script real: el detalle está en la terminal.' });
  }
  if (!demoSim) return j({ error: 'solo_modo_demo' }, 404);
  if (method === 'GET' && path === '/__dev/mails') {
    const items = demoSim.mails.map((m, i) => `<section style="border:1px solid #ccc;border-radius:8px;padding:12px;margin:12px 0"><b>#${i + 1}</b> · Para: ${linkify(m.to)} · Asunto: <b>${linkify(m.subject)}</b><pre style="white-space:pre-wrap">${linkify(m.body)}</pre></section>`).join('');
    return { status: 200, type: 'text/html; charset=utf-8', text: `<meta charset="utf-8"><title>Correos simulados</title><body style="font-family:sans-serif;max-width:720px;margin:24px auto"><h1>Correos simulados (${demoSim.mails.length})</h1><p>Nada de esto se envió: es el modo demo.</p>${items || '<p>Todavía no hay correos.</p>'}</body>` };
  }
  if (method === 'GET' && path === '/__dev/calendar') return j(demoSim.events().map((e) => ({ id: e.id, title: e.title, start: e.start.toISOString(), end: e.end.toISOString(), description: e.description })));
  if (method === 'POST' && path === '/__dev/now') {
    // Mueve el reloj simulado, p. ej. {"iso":"2026-12-17T10:30:00-03:00"}; {"iso":null} vuelve a la hora real.
    try { const { iso } = JSON.parse(body) as { iso: string | null }; demoSim.setNow(iso); return j({ ok: true, now: iso }); } catch { return j({ error: 'invalid_request' }, 400); }
  }
  return j({ error: 'not_found' }, 404);
}

createServer(async (nodeReq, nodeRes) => {
  try {
    const url = new URL(nodeReq.url ?? '/', `http://${nodeReq.headers.host ?? 'localhost'}`);
    const chunks: Buffer[] = [];
    for await (const c of nodeReq) chunks.push(c as Buffer);
    const dev = isLoopback(nodeReq.socket.remoteAddress) ? await devTools(nodeReq.method ?? 'GET', url.pathname, Buffer.concat(chunks).toString('utf-8')) : null;
    if (dev) { nodeRes.writeHead(dev.status, { 'Content-Type': dev.type, 'Cache-Control': 'no-store' }); nodeRes.end(dev.text); return; }
    const hasBody = !['GET', 'HEAD'].includes(nodeReq.method ?? 'GET');
    const req = new Request(url, {
      method: nodeReq.method,
      headers: nodeReq.headers as Record<string, string>,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const res = await worker.fetch(req, env);
    const headers: Record<string, string | string[]> = {};
    res.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
    const cookies = res.headers.getSetCookie?.() ?? [];
    if (cookies.length) headers['set-cookie'] = cookies;
    nodeRes.writeHead(res.status, headers);
    nodeRes.end(Buffer.from(await res.arrayBuffer()));
  } catch (e) {
    console.error('[dev] Error en el Worker:', e);
    nodeRes.writeHead(500, { 'Content-Type': 'application/json' });
    nodeRes.end(JSON.stringify({ error: 'internal_error' }));
  }
}).listen(PORT, () => {
  const mode = DEMO ? 'DEMO (planilla simulada)' : 'REAL (Apps Script)';
  const ok = DEMO || (env.APPS_SCRIPT_URL && env.APPS_SCRIPT_SHARED_SECRET) ? 'credenciales cargadas' : 'SIN credenciales';
  console.log(`[dev] API local en http://localhost:${PORT}  ·  modo ${mode}  ·  ${ok}`);
  if (DEMO) console.log('[dev] Panel: /panel/ingresar  ·  usuario demo@local  ·  clave demo-demo-1234  (los datos se pierden al reiniciar)');
  if (DEMO) console.log('[dev] Notificaciones SIMULADAS: correos en http://localhost:8787/__dev/mails · Calendar en /__dev/calendar · recordatorios: POST /__dev/scheduled · reloj: POST /__dev/now');
  else void reportNotificationsMode();
  if (!DEMO && (!env.ADMIN_PASSWORD_HASH || !env.SESSION_SIGNING_KEY)) console.log('[dev] Panel deshabilitado: falta ADMIN_EMAIL / ADMIN_PASSWORD_HASH / SESSION_SIGNING_KEY en worker/.dev.vars (ver `npm run admin:hash`).');
}).on('error', (e) => { console.error('[dev] No se pudo abrir el puerto:', e.message); process.exit(1); });

/** Modo REAL: consulta (solo lectura) cómo está configurado el Apps Script, para no enviar correos reales sin darse cuenta. */
async function reportNotificationsMode(): Promise<void> {
  if (!env.APPS_SCRIPT_URL || !env.APPS_SCRIPT_SHARED_SECRET) return;
  try {
    const res = await fetch(env.APPS_SCRIPT_URL, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'adminNotificationsStatus', secret: env.APPS_SCRIPT_SHARED_SECRET, payload: { actor: 'dev-server' } }) });
    const d = JSON.parse(await res.text()) as { mode?: string; testMode?: boolean; calendar?: string; senderEmail?: string; error?: string };
    if (d.error) { console.log('[dev] Notificaciones: el Apps Script publicado es anterior a esta versión (falta publicar una nueva versión de la implementación).'); return; }
    if (d.mode !== 'live') { console.log('[dev] Notificaciones: APAGADAS en el Apps Script (NOTIFICATIONS_MODE). No se enviará nada.'); return; }
    if (d.testMode && d.calendar !== 'blocked') console.log(`[dev] Notificaciones: MODO PRUEBA. Correos redirigidos a TEST_MAIL_REDIRECT (envía ${d.senderEmail || 'cuenta desconocida'}) y Calendar de prueba.`);
    else if (d.testMode) console.log('[dev] Notificaciones: modo prueba con correos redirigidos y Calendar BLOQUEADO (falta CALENDAR_ID de prueba).');
    else console.warn(`[dev] ⚠ Notificaciones ACTIVAS EN REAL (${d.senderEmail || 'cuenta desconocida'}). Las reservas de prueba enviarán correos y crearán eventos de verdad. Usá TEST_MAIL_REDIRECT + CALENDAR_ID de prueba.`);
  } catch { /* sin conexión o sin credenciales: ya se informa en otra línea */ }
}
