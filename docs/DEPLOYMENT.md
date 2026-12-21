# Despliegue

## 1. Google Sheets + Apps Script
1. Crear una planilla **con la cuenta de envío** → Extensiones → Apps Script → pegar `apps-script/Code.gs`, `apps-script/Notifications.gs` y `appsscript.json` (ver `NOTIFICATIONS.md` §3).
2. Ejecutar `setup()` (crea pestañas, encabezados, formato texto, datos y ajustes iniciales). Se puede volver a ejecutar sin riesgo.
3. Propiedades del script → `SHARED_SECRET` (32+ caracteres aleatorios).
4. Implementar → Aplicación web → ejecutar como "Yo", acceso "Cualquier usuario". Copiar la URL `/exec`.
5. Cada cambio en `Code.gs` requiere una **nueva versión** de la implementación.
6. Compartir la planilla solo con cuentas autorizadas (contiene teléfonos de pacientes).

## 2. Worker (Cloudflare)
```bash
cd worker
npx wrangler secret put APPS_SCRIPT_URL
npx wrangler secret put APPS_SCRIPT_SHARED_SECRET
npx wrangler secret put SESSION_SIGNING_KEY     # salida de `npm run admin:hash`
npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD_HASH     # salida de `npm run admin:hash`
cd .. && npm run worker:deploy
```
`ALLOWED_ORIGIN` solo hace falta si el frontend se sirve desde un origen distinto al del Worker.

### Notificaciones (correos y Calendar)
Siguen **apagadas** hasta definir `NOTIFICATIONS_MODE=live` en Apps Script. Pasos completos, permisos y pruebas: `docs/NOTIFICATIONS.md`. En resumen: ejecutar `setup` y `autorizarNotificaciones` → definir `PUBLIC_BASE_URL` (y `CALENDAR_ID`/`TEST_MAIL_REDIRECT` para pruebas) → nueva versión de la implementación → compartir el calendario con la doctora → cargar su «Correo de contacto» en Ajustes. El Cron (`*/15 * * * *`) ya está en `wrangler.toml` y se activa con `npm run worker:deploy`.

## 3. Frontend
`npm run build` → publicar `dist/` en Cloudflare Pages y enrutar `/api/*` al Worker (misma origen: cookie `SameSite=Strict`). Fallback SPA: todas las rutas a `index.html`.

## 4. Antes de abrir al público
- Panel → Disponibilidad: activar días y horas reales.
- Panel → Ajustes: revisar textos, anticipación, plazo de cancelación y si se confirma automáticamente.
- Reservar y cancelar un turno de prueba, y confirmar que aparece en la planilla.
- Agregar una regla de Rate Limiting de Cloudflare sobre `/api/*` (el límite interno es por instancia).
- Si `worker/.dev.vars` o `.env` se compartieron por algún medio: **rotar** `SHARED_SECRET` (y actualizarlo en el Worker).


## Actualización v4 (licencias por período)

La pestaña `Exceptions` suma la columna `endDate` (último día del período). Para aplicarla:

1. Pegar el `Code.gs` nuevo en Apps Script y ejecutar `setup()` (agrega la columna sin tocar datos; las licencias viejas siguen valiendo como un solo día).
2. **Implementar → Administrar implementaciones → lápiz → Nueva versión → Implementar.**
3. Comprobar `/api/health/upstream`: debe responder `"schemaVersion":4`.

Además del Worker, hay que volver a desplegar la web (cambios de panel, puerta, WhatsApp y «Cómo llegar»).
