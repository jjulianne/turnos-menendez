/**
 * Genera ADMIN_PASSWORD_HASH y una SESSION_SIGNING_KEY nueva.
 *   npm run admin:hash                (pide la clave por entrada estándar)
 *   echo 'mi clave larga' | npm run admin:hash
 * Nunca guardes la clave en claro: solo el hash resultante.
 */
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { hashPassword } from '../worker/security';

const rl = createInterface({ input: process.stdin, output: process.stderr });
rl.question('Clave del panel (mínimo 12 caracteres): ', async (pw) => {
  rl.close();
  if (pw.length < 12) { console.error('La clave debe tener al menos 12 caracteres.'); process.exit(1); }
  console.log(`\nADMIN_PASSWORD_HASH=${await hashPassword(pw)}`);
  console.log(`SESSION_SIGNING_KEY=${randomBytes(32).toString('base64url')}`);
  console.error('\nPegá estas líneas en worker/.dev.vars (local) o cargalas con `wrangler secret put` (producción).');
});
