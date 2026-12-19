# Seguridad

**Aplicado**
- Sin secretos en `VITE_*`; el navegador solo conoce `/api`. Apps Script exige secreto compartido (comparación en tiempo constante).
- Panel: sesión en cookie `HttpOnly; SameSite=Strict; Secure` (8 h), firmada con HMAC-SHA256. Clave con PBKDF2-SHA256 (100.000 iteraciones, el máximo de Workers). Verificación siempre ejecutada (sin enumeración por tiempo) y mensaje único de error.
- CSRF: verificación de `Origin` en toda escritura del panel + `SameSite=Strict` + `Content-Type: application/json` obligatorio.
- Límites de uso: login (5 fallos/15 min por IP, 40 global), reservas (6/10 min), cancelaciones (20/10 min), horarios (90/min). En memoria por instancia: reforzar con Rate Limiting de Cloudflare.
- Reservas: validación zod `.strict()` (no se puede forzar estado ni campos), honeypot, tope de 2 turnos vigentes por teléfono, revalidación del horario dentro de `LockService`, idempotencia por clave.
- Cancelación: token de 256 bits; solo se guarda su hash SHA-256; se muestra una sola vez; sin enumeración (respuesta idéntica para inexistente/malformado).
- Respuestas públicas sin datos de pacientes. Errores de Apps Script no se reenvían al cliente. AuditLog sin datos personales.
- Panel: lista cerrada de acciones; el `actor` lo fija el Worker, nunca el cliente.
- Hoja: columnas de usuario en formato texto (sin interpretación de fórmulas) y control de caracteres removido.

- Correos y Calendar: sin acciones web para enviar correos o crear eventos (solo funciones internas); enlaces armados con `PUBLIC_BASE_URL` configurada, nunca con datos del pedido; nombre escapado en el HTML; sin datos clínicos ni teléfono en correos o eventos; AuditLog y logs sin nombre, correo ni tokens (los errores se guardan como código, no como mensaje).
- Credencial secundaria (recordatorio): 256 bits, solo hash, comparación en tiempo constante, no enumerable, confirmar asistencia no acepta el token original, y las rutas públicas tienen límite por IP. Abrir un enlace solo muestra el turno: confirmar o cancelar exige un clic (los antivirus y vistas previas no actúan por el paciente).
- Entorno de pruebas: `TEST_MAIL_REDIRECT` desvía todos los correos y, si está activo, no se toca ningún calendario salvo `CALENDAR_ID`.

**Riesgos conocidos**
- El formulario público puede usarse para que el sistema escriba a un correo ajeno (acotado por tope por teléfono, límite por IP y cupo diario de Gmail). Sumar Rate Limiting de Cloudflare y, si hace falta, Turnstile.
- La URL de Apps Script es pública; la defensa es el secreto server-to-server. Rotarlo ante cualquier sospecha.
- Una sola cuenta de panel (sin recuperación de clave: se regenera con `npm run admin:hash`).
- Google Sheets no es una base clínica: mantener la planilla restringida.
