# Checklist de aceptación
Verificado automáticamente (`npm test`, 104 tests) o en navegador (modo demo) salvo lo marcado.

- [x] Reservar sin cuenta · [x] Dos solicitudes simultáneas: solo una confirma (lock + revalidación) · [ ] Persistencia en Sheets *(requiere probar con tu planilla real)*
- [x] Panel muestra el turno · [x] Cancelar audita y libera el horario · [x] Reprogramar conserva el original si falla
- [x] Días, franjas, pausas, excepciones y bloqueos editables · [x] Duración, prestaciones y coberturas editables · [x] La web pública refleja los cambios
- [x] Sin datos de pacientes en respuestas públicas · [x] Sin secretos en el bundle · [x] Panel inaccesible sin sesión
- [x] Móvil/desktop (revisado a 390 px y 1280 px) · [~] WCAG AA: foco visible, etiquetas, contraste de paleta, objetivos de 44 px; falta auditoría con lector de pantalla
- [x] Build y tests en verde · [x] README y DEPLOYMENT permiten desplegar sin adivinar

## Correos y Calendar
- [x] Tokens originales intactos y sin guardarse en claro · [x] El enlace original sigue válido después del recordatorio
- [x] Confirmación al reservar (correo + evento) · [x] Pendiente → confirmado actualiza el mismo evento · [x] Duración = la del turno
- [x] Recordatorio único entre 24 y 25 h, solo turnos confirmados · [x] Confirmar asistencia (idempotente) y cancelar desde el recordatorio
- [x] Cancelar elimina el evento; si Calendar falla, la cancelación vale y se reintenta · [x] Reprogramar mueve el mismo evento
- [x] Fallas de Gmail/Calendar no pierden reservas ni duplican · [x] Históricos intactos · [x] Migración idempotente
- [x] Entorno de prueba no envía ni toca calendarios reales · [x] El panel muestra la cuenta de envío
- [ ] *Requiere tu cuenta:* autorizar permisos, definir propiedades, probar con Gmail/Calendar reales (ver `NOTIFICATIONS.md`)

