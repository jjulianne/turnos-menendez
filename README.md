# Turnos Menéndez
 
Web de turnos para la Lic. María Fernanda Menéndez (otoemisiones acústicas, Arenales 2901, CABA).
Los pacientes reservan sin crear cuenta. La licenciada gestiona agenda, disponibilidad, prestaciones y coberturas desde un panel privado.
 
## Arquitectura
 
```
Navegador (React) ──/api/*──▶ Worker/BFF ──secreto server-to-server──▶ Apps Script ──▶ Google Sheets
```
 
- El navegador **nunca** conoce la URL ni la clave de Apps Script.
- Las validaciones críticas (disponibilidad, solapamientos, estados) viven en Apps Script, dentro de `LockService`.
- Google Sheets se accede solo desde Apps Script (capa de repositorio), para poder migrar de base más adelante.
- En desarrollo, el Worker corre sobre Node (`worker/dev-server.ts`). En producción se despliega en Cloudflare con `wrangler deploy`.
 
## Estructura
 
| Carpeta | Contenido |
|---|---|
| `src/domain` | Tipos, estados y reglas puras |
| `src/services` | Cliente de la API (solo habla con el Worker) |
| `src/features/public` · `admin` | Pantallas del sitio y del panel |
| `worker/index.ts` | BFF: proxy a Apps Script, manejo de errores (luego sesión y rate limiting) |
| `worker/dev-server.ts` | Servidor local en Node que ejecuta `index.ts` (no requiere `workerd`) |
| `apps-script/Code.gs` | API y esquema de Sheets |
| `apps-script/Notifications.gs` | Correos, Google Calendar y recordatorios (apagado por defecto) |
| `tests/notifications.test.ts` | Tests de correos, Calendar, recordatorios y errores |
| `docs/` | `DATA_MODEL.md`, `SECURITY.md`, `DEPLOYMENT.md`, `CHECKLIST.md`, `NOTIFICATIONS.md` |
 
## Puesta en marcha local
 
### 1. Google Sheets y Apps Script
 
1. Creá una planilla de Google.
2. Abrí **Extensiones → Apps Script** y pegá el contenido de `apps-script/Code.gs` y `apps-script/Notifications.gs` (dos archivos del mismo proyecto).
   El script debe crearse **desde la planilla** (vinculado a ella). Los correos y eventos saldrán de la cuenta que lo publique: ver `docs/NOTIFICATIONS.md`.
3. Ejecutá `setup`. Crea las 7 pestañas con sus encabezados y los datos iniciales.
4. En **Configuración del proyecto → Propiedades del script**, creá `SHARED_SECRET` con una clave larga y aleatoria (32 caracteres o más). Anotala: la necesitás en el paso 2.
5. **Implementar → Nueva implementación → Aplicación web**: ejecutar como "Yo", acceso "Cualquier usuario". Copiá la URL, que termina en `/exec`.
6. Cada vez que cambies `Code.gs`, creá una **nueva versión** de la implementación (Implementar → Administrar implementaciones → editar → Nueva versión). Si no, la URL sigue sirviendo el código anterior.
 
### 2. Variables del Worker
 
Creá `worker/.dev.vars` (ya está en `.gitignore`; nunca se sube al repositorio):
 
```
APPS_SCRIPT_URL=https://script.google.com/macros/s/XXXX/exec
APPS_SCRIPT_SHARED_SECRET=el_mismo_valor_que_SHARED_SECRET
```
 
### 3. Instalar y ejecutar
 
```bash
npm install
npm run dev:all        # frontend en :5173 y API local en :8787, juntos
```
 
Al arrancar, la terminal debe mostrar:
 
```
[api] [dev] API local en http://localhost:8787 · modo REAL (Apps Script) · credenciales cargadas
```
 
Otros comandos:
 
```bash
npm run dev                          # solo el frontend
npm run worker:dev                   # solo la API local
DEMO_MODE=true npm run worker:dev    # API con datos de demostración (sin Apps Script)
npm run typecheck && npm test        # tipos y tests
npm run build                        # build de producción
```
 
## Diagnóstico
 
Abrí http://localhost:8787/api/health/upstream. Si todo está bien, responde `{"ok":true,"schemaVersion":5}`.
 
| Síntoma | Causa probable |
|---|---|
| `ECONNREFUSED` en la terminal de Vite | La API local no está corriendo. Usá `npm run dev:all`. |
| `modo REAL … SIN credenciales` | Falta `worker/.dev.vars` o tiene nombres de variable incorrectos |
| `[api] Apps Script devolvió error: unauthorized` | `APPS_SCRIPT_SHARED_SECRET` no coincide con `SHARED_SECRET` del script |
| `[api] Apps Script respondió HTML` | La implementación no es "Aplicación web" con acceso "Cualquier usuario", o la URL no termina en `/exec` |
| `upstream_unreachable` | Sin conexión a internet, o URL mal copiada |
| Cambios en `Code.gs` que no se reflejan | Falta crear una nueva versión de la implementación |
| `Cannot read properties of null (reading 'getSheetByName')` | El script es independiente: creá el script desde la planilla (Extensiones → Apps Script) y pegá ahí los archivos |
| `wrangler dev` no abre el puerto | macOS menor a 13.5 no soporta `workerd`. Usá `npm run worker:dev` (Node). |
 
## Seguridad básica
 
- No pongas secretos en variables `VITE_*`: quedan visibles en el navegador.
- `.env`, `.env.*` y `.dev.vars` están en `.gitignore`. Si un secreto se comparte por error, generá uno nuevo y actualizalo en Apps Script y en el Worker.
- Detalle y pendientes: `docs/SECURITY.md`.
 
## Estado por etapas

- [x] **Etapa 1** — Esqueleto, dominio, estados, Worker, servidor local, `setup()` de Sheets
- [x] **Etapa 2** — Motor de slots, `createAppointment` con lock e idempotencia, sesión del panel (cookie HttpOnly)
- [x] **Etapa 3** — Flujo público completo y cancelación por token
- [x] **Etapa 4** — Panel: inicio, agenda, disponibilidad, prestaciones/coberturas, ajustes
- [x] **Etapa 5** — Tests (150), build, documentación de despliegue y checklist. Pendiente solo lo que requiere tu cuenta: ver `docs/DEPLOYMENT.md`.

## Acceso al panel

1. `npm run admin:hash` → pide la clave (12+ caracteres) e imprime `ADMIN_PASSWORD_HASH` y `SESSION_SIGNING_KEY`.
2. Pegá esas dos líneas y `ADMIN_EMAIL=correo@de.la.licenciada` en `worker/.dev.vars`.
3. Reiniciá `npm run dev:all` y entrá a http://localhost:5173/panel/ingresar.

## Probar sin Google Sheets (modo demo)

`DEMO_MODE=true npm run worker:dev` + `npm run dev`: planilla simulada en memoria, con el **mismo** `Code.gs`. Usuario `demo@local`, clave `demo-demo-1234`. Los datos se pierden al reiniciar.

## Migrar una planilla existente

Pegá el nuevo `Code.gs`, ejecutá `setup()` de nuevo (es idempotente: agrega columnas y ajustes que falten, no pisa datos) y creá una **nueva versión** de la implementación. Los horarios semanales se precargan lunes–viernes 09–13 **desactivados**: la licenciada los revisa y activa en *Panel → Disponibilidad*.

## Experiencia visual del sitio público

- **Landing** (`Landing.tsx` + `components/Door.tsx`): puerta de consultorio en 3D. Al pulsar «Solicitar un turno» la puerta se abre, el vano se expande hasta llenar la pantalla y se navega a `/turno` (≈1 s). Con «reducir movimiento» activado se navega de inmediato.
- **Reserva** (`BookingFlow.tsx` + `components/Printer.tsx`): formulario a la izquierda e impresora a la derecha (en móvil, el comprobante queda plegado arriba y se expande a pedido). Cada dato real del formulario se «imprime» en el papel. El estado final (confirmado o pendiente) lo decide **siempre el backend**.
- **Comprobante**: botón «Imprimir o guardar» (usa la impresión del navegador; elegir «Guardar como PDF»).
- **Movimiento**: un único vocabulario en `src/lib/motion.ts` (curvas, duraciones, variantes). Respeta `prefers-reduced-motion`.
- **Estilo**: paleta y tipografías en `tailwind.config.js` e `index.html` (Newsreader, Atkinson Hyperlegible Next, IBM Plex Mono).

## Correos y Google Calendar
Confirmación al reservar, recordatorio 24–25 h antes (confirmar asistencia o cancelar desde el correo) y sincronización con la agenda de la doctora. Todo queda **apagado** hasta definir `NOTIFICATIONS_MODE=live` en Apps Script. Configuración, permisos, cuenta de envío, Cloudflare y pruebas: [`docs/NOTIFICATIONS.md`](docs/NOTIFICATIONS.md). En modo demo los correos y eventos son simulados y se ven en `http://localhost:8787/__dev/mails`.

