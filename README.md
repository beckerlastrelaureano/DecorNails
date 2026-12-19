# Decor Nails — agenda de turnos

App de reserva de turnos para Decor Nails (Magali Ampudia). Páginas:

- `index.html` — página principal (landing), la que va en el link de Instagram.
  Muestra la marca y dos caminos: pedir un turno, o entrar como administradora.
- `reservar.html` — el calendario y el flujo de reserva en sí. Sin login.
- `admin.html` — panel privado de Magali (Agenda, Turnos de hoy, Pagos,
  Ganancias). Magali entra con email y contraseña (Firebase Authentication).
  Cada turno tiene un botón "Confirmar pago", que guarda `pagado` y
  `pagadoEn`. Ganancias suma lo cobrado por mes (según el día del turno),
  por servicio, y muestra los últimos 6 meses.
  En "Precios y bloqueos" cambia los precios (se guardan en
  `configDecorNails/precios` y pisan los de `js/marca.js`), bloquea días
  sueltos o de corrido y ve y desbloquea lo bloqueado de hoy en adelante.

## Antes de subir esto a producción

1. Abrí `js/marca.js` y completá `whatsappSalon` con el número de WhatsApp
   del salón (ya está cargado).
2. En Firebase Console → Authentication, creá la cuenta de Magali con su
   email (proveedor "Correo electrónico/contraseña").
3. En Firebase Console → Firestore Database → Reglas, reemplazá el bloque de
   Decor Nails por el de `firestore-decornails.rules`, con el email de
   Magali en lugar de `CORREO_DE_MAGALI`. Ese proyecto de Firebase lo
   comparten otras apps: no toques el resto de las reglas.

Orden recomendado: primero la cuenta, después publicar esta versión de la
página y enseguida las reglas. Con las reglas nuevas, la versión vieja de la
página (la del DNI) deja de funcionar.

## Seguridad

- Nombre y WhatsApp de las clientas solo los puede leer la cuenta de Magali.
  Lo controlan las reglas de Firestore, no la página.
- Sin login se puede: ver qué horas están ocupadas, reservar un turno válido
  y cancelar un turno con su link (el turno se borra junto con sus horas).
- Sin login no se puede: listar ni leer turnos, marcar pagos, bloquear horas
  ni guardar campos que la página no usa.
- Las reglas se prueban con el emulador de Firestore: reservas de 1 y 2
  horas, choque de horarios, accesos denegados, panel de Magali y links de
  cancelación viejos y nuevos.

## Cómo funciona por dentro

- Colección `franjasDecorNails/{fecha}_{hora}`: si el documento existe, esa
  hora está tomada (por un turno o por un bloqueo de Magali). Si no existe,
  está libre. **Esto es lo único que la página mira para decidir si una
  hora está libre u ocupada** — así que si alguna vez borrás un turno a
  mano desde la consola de Firebase, acordate de borrar también su(s)
  documento(s) en esta colección, o la hora va a seguir apareciendo
  ocupada aunque el turno ya no exista. Desde el panel (botón "Cancelar
  turno") esto se hace solo.
- Colección `turnosDecorNails/{turnoId}`: el turno completo (nombre,
  WhatsApp, servicio, precio). Solo lo lee Magali desde el panel; la página
  pública solo dice "Turno ocupado".
- La primera franja de cada turno guarda también el nombre del servicio,
  para que el link de cancelación lo muestre sin leer el turno.
- Cada turno reservado le da a la clienta un link de cancelación propio
  (con el ID del turno como código, imposible de adivinar). Ese link vive
  únicamente en su pantalla de confirmación — no se guarda en ningún otro
  lado, así que si lo pierde, tiene que pedirle a Magali que se lo cancele
  desde el panel.
