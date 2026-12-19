/** Utilidades de seguridad del Worker (WebCrypto: corre igual en Cloudflare y en Node ≥ 20). */

const enc = new TextEncoder();

const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (buf: ArrayBuffer | Uint8Array): string => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string): Uint8Array => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));

/** Comparación en tiempo constante (sobre bytes de igual longitud). */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= (a[i] as number) ^ (b[i] as number);
  return r === 0;
}

/**
 * Cloudflare Workers limita PBKDF2 a 100.000 iteraciones: ese es el valor usado.
 * Formato: pbkdf2$<iteraciones>$<salt b64>$<hash b64>
 */
export const PBKDF2_ITERATIONS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, PBKDF2_ITERATIONS))}`;
}

/** Siempre ejecuta PBKDF2 (aun con hash ausente/inválido) para no revelar por tiempo si el usuario existe. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const parts = (stored ?? '').split('$');
  const valid = parts.length === 4 && parts[0] === 'pbkdf2';
  const iterations = valid ? Math.min(Number(parts[1]) || PBKDF2_ITERATIONS, PBKDF2_ITERATIONS) : PBKDF2_ITERATIONS;
  const salt = valid ? unb64(parts[2] as string) : new Uint8Array(16);
  const expected = valid ? unb64(parts[3] as string) : new Uint8Array(32);
  const actual = await pbkdf2(password, salt, iterations);
  return timingSafeEqual(actual, expected) && valid;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export interface SessionData { sub: string; iat: number; exp: number }

export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export async function signSession(secret: string, sub: string, now = Date.now()): Promise<string> {
  const data: SessionData = { sub, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS };
  const body = b64url(enc.encode(JSON.stringify(data)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

export async function verifySession(secret: string, token: string | undefined, now = Date.now()): Promise<SessionData | null> {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64url(sig) as BufferSource, enc.encode(body));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64url(body))) as SessionData;
    if (typeof data.sub !== 'string' || typeof data.exp !== 'number' || data.exp * 1000 < now) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  (header ?? '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

/**
 * Límite de uso en memoria por aislado (best effort: en Cloudflare cada instancia tiene su contador).
 * Para protección fuerte en producción, agregar una regla de Rate Limiting de Cloudflare sobre /api/*.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  /** Devuelve true si todavía hay cupo; registra el intento. */
  take(key: string, max: number, windowMs: number, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < windowMs)) this.hits.delete(k);
    return true;
  }
  /** Cuenta sin registrar. */
  count(key: string, windowMs: number, now = Date.now()): number {
    return (this.hits.get(key) ?? []).filter((t) => now - t < windowMs).length;
  }
  reset(key: string) { this.hits.delete(key); }
}
