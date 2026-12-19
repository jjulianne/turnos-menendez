# Correos y Google Calendar

Qué hace, cómo se configura y cómo se prueba. Código: `apps-script/Notifications.gs` (nuevo) y ganchos puntuales en `apps-script/Code.gs`.

## 1. Qué hace

| Momento | Acción |
|---|---|
| El paciente reserva | Correo «Tu turno ha sido registrado correctamente» (con el enlace de cancelación **original**) y evento en Calendar. Si el turno queda pendiente, el evento se titula `[PENDIENTE] Turno - Nombre` y el correo no promete nada. |
| La doctora confirma (pendiente → confirmado) | El **mismo** evento pasa a `Turno - Nombre`. Desde ese momento el turno es elegible para recordatorio. |
| 24–25 h antes (solo turnos confirmados) | Recordatorio con **CONFIRMAR TURNO** y **CANCELAR TURNO**. |
| El paciente confirma asistencia | Se anota `attendanceConfirmedAt`; el panel muestra «El paciente confirmó su asistencia» y el evento lo indica. **No cambia `status`** (ese lo decide la doctora). |
| Cancelación (paciente o panel) | Se elimina el evento. Si Calendar falla, la cancelación vale y se reintenta. |
| Reprogramación desde el panel | Se mueve el mismo evento; el token no cambia; se recalcula el recordatorio y se anula la confirmación de asistencia anterior. |
| Turno cargado por la doctora | Evento y recordatorio (si tiene correo). **No** se envía correo inicial. |

**Qué no hace:** no toca reservas históricas, no envía nada retroactivo, no agrega base de datos (todo el estado está en columnas de `Appointments`), no incluye datos clínicos ni teléfono en correos o eventos.

## 2. Decisiones de diseño (y por qué)

1. **Un solo proyecto de Apps Script.** Apps Script ya es la capa de acceso a Sheets (lock, validaciones, tokens). Gmail y Calendar se agregan ahí como funciones internas, no como acciones web: nadie puede pedir «enviar un correo» desde afuera. Las únicas entradas nuevas son confirmar asistencia (con credencial), la tarea programada y el estado del panel.
2. **Credencial secundaria para el recordatorio.** El token original solo existe como hash (se muestra una sola vez al reservar), así que 24 h después **no se puede reconstruir** para ponerlo en un correo. Al enviar el recordatorio se emite una credencial nueva, de 256 bits, de la que solo se guarda el hash (`reminderTokenHash`). Sirve para confirmar y cancelar, y llama a la **misma** función `cancelByPatient_` que el enlace original. El token original y sus enlaces no se tocan.
   - Confirmar asistencia acepta **solo** la credencial secundaria (el enlace original no sirve para eso).
   - Si se reprograma y sale un recordatorio nuevo, el enlace del recordatorio anterior deja de funcionar (el original sigue).
3. **Los efectos externos corren después de guardar la reserva**, fuera del lock de la reserva y dentro de `try/catch`. El estado pendiente se escribe junto con la reserva (patrón *outbox*): si algo se cae, la fila ya dice qué falta y la tarea programada lo retoma.
4. **Interruptor y marca por fila.** Sin `NOTIFICATIONS_MODE=live` el módulo no hace nada. Solo se gestionan las filas con `notifyManaged=true`, que se marca al crear la reserva con el modo activo. Las filas anteriores nunca se tocan.
5. **Envío único.** Cada envío se «reclama» bajo lock (`pending|error → sending`, con la hora) **antes** de enviar. Dos ejecuciones simultáneas no pueden enviar el mismo correo.
   - Si el correo falla de forma limpia → `error` y se reintenta (máx. 3).
   - Si la ejecución se corta en el medio y no se sabe si salió → pasa a `unknown` a los 30 min y **nunca se reenvía** (se prefiere no duplicar). El panel lo cuenta.

## 3. Cuenta de envío (Gmail dedicado)

Los correos y eventos salen de la cuenta que **despliega** el Apps Script (la aplicación web se ejecuta «como yo»). Esa cuenta es de envío: **nadie lee su bandeja**.

- Las **respuestas** de los pacientes van a «Correo de contacto» (Panel → Ajustes), que se pone como `replyTo`. **Cargalo**: si queda vacío, las respuestas se pierden. El panel avisa.
- El panel (Ajustes → «Correos y Calendar») muestra desde qué cuenta se envía.
- Límite de Google para cuentas Gmail comunes: alrededor de 100 correos por día. Se reservan 20 para recordatorios (las confirmaciones iniciales dejan de salir cuando quedan 20 y se reintentan al día siguiente).

### Si todavía no hay reservas reales (el caso actual: desarrollo local)
1. Entrá con la cuenta de envío. Creá la planilla y abrí **Extensiones → Apps Script**.
2. Pegá `Code.gs` **y** `Notifications.gs` (dos archivos del mismo proyecto) y `appsscript.json`.
3. Ejecutá `setup`, luego `autorizarNotificaciones` (aceptá los permisos; ver §4). Configurá las propiedades (§5) y publicá (§6).

### Si ya hay reservas reales en otra cuenta
No conviene asumir que una implementación se pueda «mudar» de una cuenta a otra, así que se hace una copia controlada:
1. Congelá las reservas nuevas (Panel → Disponibilidad: sin horarios) para no perder ninguna durante el cambio.
2. Compartí la planilla actual con la cuenta de envío (permiso de edición).
3. Con la cuenta de envío: **Archivo → Hacer una copia** (incluye el script vinculado). Reemplazá `Code.gs`, agregá `Notifications.gs` y ejecutá `setup`: la migración agrega las columnas nuevas al final **sin tocar datos** y se puede repetir.
4. Verificá que las reservas están en la copia. Seguí con §4–§6. La planilla original queda como respaldo.
5. Actualizá en Cloudflare `APPS_SCRIPT_URL` y `APPS_SCRIPT_SHARED_SECRET` (§7) y reabrí la disponibilidad.

### Calendario
Los eventos van al calendario principal de la cuenta de envío (o al de `CALENDAR_ID`). Para que la doctora los vea en su agenda: en Google Calendar con la cuenta de envío → Configuración del calendario → **Compartir con personas específicas** → su correo personal → «Ver todos los detalles» (o «Hacer cambios en eventos»). Ella lo acepta y lo ve junto a su agenda.

## 4. Permisos que pide Google
Al ejecutar `autorizarNotificaciones` (solo lee: no envía ni crea nada) Google pedirá:
- **Enviar correos como vos** (`script.send_mail`, solo envío: no lee la bandeja).
- **Ver y editar calendarios** (`calendar`).
- **Ver tu dirección de correo** (`userinfo.email`, para mostrarla en el panel).
- **Planillas** (ya lo usaba).

Hacelo **antes** de publicar la nueva versión. En cuentas nuevas aparece «Google no verificó esta aplicación»: es tu propio script; elegí *Configuración avanzada → Ir a … (no seguro)*.

## 5. Propiedades del script (Configuración del proyecto → Propiedades del script)

| Propiedad | Valor |
|---|---|
| `SHARED_SECRET` | La de siempre. |
| `NOTIFICATIONS_MODE` | `live` activa todo. Ausente o cualquier otro valor = **apagado** (valor por defecto). |
| `PUBLIC_BASE_URL` | Origen público **del sitio web** (donde viven `/turno/cancelar` y `/turno/confirmar`), sin barra final y sin ruta. Ej.: `https://turnos-menendez.pages.dev`. Solo `https://` (o `http://localhost`). Nunca se toma de un pedido: evita enlaces de phishing. |
| `TEST_MAIL_REDIRECT` | *(solo pruebas)* Todos los correos van a esta dirección con prefijo `[PRUEBA]`, y los eventos llevan `[PRUEBA]`. |
| `CALENDAR_ID` | *(opcional)* ID de un calendario. En modo prueba es **obligatorio**: sin él no se toca ningún calendario. |

> **Para producción: no definas `TEST_MAIL_REDIRECT`.** El panel muestra una advertencia si está activo.

## 6. Publicar
1. Guardá los dos archivos, ejecutá `setup` (migra las columnas; idempotente) y `autorizarNotificaciones`.
2. **Implementar → Administrar implementaciones → editar → Nueva versión.** Sin esto la URL sigue sirviendo el código viejo.
3. Con `NOTIFICATIONS_MODE` sin definir, publicar es inocuo: nada cambia hasta que lo actives.

## 7. Cloudflare
- **Sin secretos nuevos.** Solo si cambió la cuenta/planilla: `npx wrangler secret put APPS_SCRIPT_URL` y `APPS_SCRIPT_SHARED_SECRET`.
- `worker/wrangler.toml` ya trae el Cron: `crons = ["*/15 * * * *"]`. Desplegá con `npm run worker:deploy` y verificá en el panel de Cloudflare → Workers → Settings → Triggers.
- El recordatorio sale **una vez** entre 24 y 25 h antes aunque el Cron corra cada 15 min (se pide cada 15 min para no perder la ventana por demoras; el envío único lo garantiza Apps Script). Es el único apartamiento del «cada hora» del pedido original, y es deliberado.
- Logs: `npx wrangler tail` muestra `[cron] recordatorios enviados: N`.
- Los recordatorios y reintentos corren **solo** con el Cron (no hay ruta HTTP que los dispare).

## 8. Probar sin riesgo

### Modo demo (no usa Google, nada sale)
```bash
DEMO_MODE=true npm run worker:dev       # y en otra terminal: npm run dev
```
Correos simulados: `http://localhost:8787/__dev/mails` (con los enlaces clicables) · eventos: `/__dev/calendar` · disparar el Cron: `curl -X POST localhost:8787/__dev/scheduled` · mover el reloj: `curl -X POST localhost:8787/__dev/now -d '{"iso":"2026-12-15T09:30:00-03:00"}'` (`{"iso":null}` vuelve a la hora real). Las rutas `/__dev/*` solo responden desde localhost y no existen en el Worker de producción.

### Contra Google real, sin tocar nada de producción
En un Apps Script de **prueba**: `NOTIFICATIONS_MODE=live`, `PUBLIC_BASE_URL=http://localhost:5173`, `TEST_MAIL_REDIRECT=<tu correo>` y `CALENDAR_ID=<un calendario «TURNOS - PRUEBAS»>`. Al arrancar `npm run worker:dev` en modo real, la terminal avisa en qué modo está el script (apagado / prueba / **activo en real**). Identificá los turnos de prueba con nombres tipo «PRUEBA Ana»; no cargues datos clínicos.

### Correspondencia con la lista de pruebas del pedido
| # | Prueba | Cobertura automática (`tests/notifications.test.ts`) |
|---|---|---|
| 1–3 | Reserva, guardado y token original | «guarda la reserva, manda el correo con el token original…», «el token nunca queda en claro» |
| 4 | Correo de confirmación | ídem + «el nombre se escapa en el HTML» |
| 5–6 | Evento de Calendar y duración | «el evento dura lo que dura el turno…», «respeta una duración distinta de 60 minutos» |
| 7 | Recordatorio próximo | bloque «recordatorios» (ventana 24–25 h) |
| 8 | Confirmar desde el correo | bloque «confirmación de asistencia» y rutas del Worker |
| 9–10 | Cancelar desde el correo / enlace original | bloque «cancelación por el paciente» |
| 11 | Calendar elimina el evento | «con el enlace original: cancela, elimina el evento…» |
| 12 | Sin duplicaciones | idempotencia, «una sola vez», «no lo duplica», «sin duplicar» |
| 13–14 | Errores de Gmail y Calendar | bloque «errores de Gmail y Calendar: la reserva nunca se pierde» |
| — | Históricos, migración, entorno de prueba, panel | bloques homónimos |

Además hay un recorrido completo por HTTP (reservar → correo → aprobar → Cron → confirmar → cancelar) descrito en el informe de entrega.

## 9. Operación

- **Apagar todo:** borrá o cambiá `NOTIFICATIONS_MODE`. Las reservas siguen funcionando; lo pendiente queda anotado en la planilla.
- **Forzar un reintento** que agotó sus intentos: en la fila, poné `calendarSyncStatus=pending` y `calendarSyncAttempts=0` (Calendar), o `reminderStatus=error` y `reminderAttempts=0` (recordatorio), y esperá al próximo Cron.
- **Estados** (`calendarSyncStatus`): `pending` · `synced` · `error`. (`confirmationEmailStatus` / `reminderStatus`): vacío · `pending` · `sending` · `sent` · `error` · `unknown`.
- Si la doctora borra a mano un evento de Calendar, no se recrea solo; se recrea al próximo cambio del turno.

## 10. Límites conocidos
- **Turnos que entran a la ventana ya confirmados dentro de las 24 h** (p. ej. se reservan con 12 h de anticipación) no reciben recordatorio: les alcanza el correo inicial. Un recordatorio fallido se reintenta hasta 2 h antes.
- **Plazo de cancelación > 24 h:** el botón «Cancelar» del recordatorio llegaría vencido. En ese caso el correo omite el botón y manda a contactar al consultorio; el panel muestra una advertencia.
- **Reintento del correo inicial:** sale **sin** enlace de cancelación (el token original no se puede reconstruir). El paciente igual tiene el enlace que vio al reservar y recibe el recordatorio con enlaces nuevos.
- **Abuso del formulario:** alguien podría reservar poniendo el correo de otra persona. Está acotado (tope por teléfono, límite por IP, 100 correos/día) pero conviene sumar la regla de Rate Limiting de Cloudflare y, si hace falta, un captcha (Turnstile). El correo no incluye datos clínicos.
- Dos ejecuciones simultáneas del Cron dependen de `LockService` de Google; el simulador de tests es de un solo hilo y no reproduce esa carrera (el diseño la cubre con el «reclamo» bajo lock).

## 11. Cambios hechos en código existente (y motivo)
Todos preservan el comportamiento anterior (los 49 tests originales siguen pasando sin modificarse).
- `Code.gs · cancelAppointmentByToken` / `getCancellationInfo`: ahora buscan por `findByCredential_` y cancelan con `cancelByPatient_`. **Motivo:** que el enlace original y el del recordatorio compartan una única lógica. Mismas reglas, mismos códigos de error.
- `Code.gs · loadAppointments_` / `toSheetAppt_`: incluyen las columnas nuevas. **Motivo:** `updateRow_` reescribe la fila completa; sin esto cada edición borraría esos datos. Las celdas vacías se conservan vacías.
- `Code.gs · createAppointment`, `adminCreateAppointment`, `adminUpdateAppointment`, `adminReschedule`: una línea de estado inicial y un gancho posterior al lock. No cambian la disponibilidad ni las reglas.
- `schemaVersion` 2 → 3 (solo agrega columnas al final).
- `worker/index.ts`: rutas `confirm-info` / `confirm`, acción `adminNotificationsStatus`, handler `scheduled`.
- **Corrección de documentación previa:** el README mencionaba una función `configurar_()` que no existe; el script debe crearse desde la planilla (Extensiones → Apps Script).
