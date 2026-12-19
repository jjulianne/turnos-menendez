# Modelo de datos (esquema v3)

Pestañas y columnas definidas en `apps-script/Code.gs` (`SHEETS`). Se mapean **por encabezado**; los IDs son UUID, nunca números de fila.

| Pestaña | Propósito |
|---|---|
| Appointments | Turnos. Cancelar = estado `cancelled`; archivar = `archived=true`. Nunca se borra la fila. |
| Availability | Reglas semanales (rangos y pausas en JSON validado) |
| Exceptions | `closed`, `special_hours`, `blocked` por fecha |
| Services · Coverage | Prestaciones y coberturas (activo / orden) |
| Settings | Clave–valor con `updatedBy` / `updatedAt` |
| AuditLog | Evento, entidad, actor, timestamp, metadatos sin datos personales |

## Estados
`pending → confirmed | cancelled` · `confirmed → cancelled | completed | no_show` · `cancelled`, `completed`, `no_show` son finales.
Ocupan horario: `pending`, `confirmed`, `completed`. Reprogramar es atómico: si el nuevo slot falla, se conserva el original.

## Migraciones
`schemaVersion` se guarda en `Settings`. Agregar columnas solo al final y mediante una función de migración versionada.
`setup()` agrega los encabezados que falten al final de cada pestaña, sin tocar datos, y se puede ejecutar cuantas veces haga falta (hay tests de idempotencia y de planilla con esquema anterior).

### v3 · columnas nuevas de `Appointments` (notificaciones; ver `NOTIFICATIONS.md`)
Todas opcionales: las filas anteriores las dejan vacías y siguen funcionando igual. **Todo cambio que reescriba la fila debe pasar por `toSheetAppt_`** (que ya las incluye), porque `updateRow_` guarda la fila completa.

| Columna | Valores / función |
|---|---|
| `notifyManaged` | `TRUE` si la reserva se creó con las notificaciones activas. Vacío = histórica: nunca se toca. |
| `confirmationEmailStatus` · `confirmationEmailSentAt` · `confirmationAttempts` | Correo inicial: vacío · `pending` · `sending` · `sent` · `error` · `unknown`; hora del último intento; intentos. |
| `reminderStatus` · `reminderSentAt` · `reminderAttempts` | Ídem para el recordatorio. `reminderSentAt` es la hora del último intento (se anota **antes** de enviar). |
| `reminderTokenHash` | SHA-256 de la credencial secundaria (confirmar/cancelar desde el recordatorio). Nunca el token en claro. |
| `attendanceConfirmedAt` | El paciente confirmó asistencia. **Independiente de `status`**, que lo decide la doctora. |
| `calendarEventId` · `calendarSyncStatus` · `calendarSyncAttempts` · `calendarFingerprint` | Evento de Calendar; `pending` · `synced` · `error`; intentos; huella (fecha, hora, estado, nombre…) para no actualizar sin cambios. |

## Datos personales
Solo nombre, teléfono y email opcional. Sin DNI, sin datos clínicos. Google Sheets no es una base clínica: restringir la planilla a cuentas autorizadas.
