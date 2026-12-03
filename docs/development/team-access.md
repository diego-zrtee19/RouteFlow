# Equipo: acceso separado y limitado

El propietario administra invitaciones en `/dashboard/team` (Más → Equipo y accesos). Colaboradores entran por `/equipo`, sin crear tienda propia. `requireSeller` mantiene su significado estricto: dueño de la tienda. No se convierte a los colaboradores en propietarios ni se les abre el dashboard completo.

Permisos iniciales: consulta de tareas (solo lectura) y operación de tareas (completar; el servidor permite también reapertura controlada). No acceden a costos, finanzas, Stripe, reembolsos, clientes, mensajes ni ajustes. Los textos/detalles de tareas son información compartida con el equipo autorizado.

La invitación está vinculada a correo, caduca en siete días y no usa enlaces portadores de permisos. El destinatario inicia sesión con Clerk y acepta desde `/equipo`. Solo el servidor obtiene sus correos con verificación `verified`; jamás acepta email/identidad declarados por el cliente. No se envía correo automáticamente.

El propietario puede cancelar invitaciones o revocar membresías. Revocar cancela también invitaciones pendientes para correos previamente aceptados por ese usuario. Aceptar y revocar se serializan por tienda; los cambios de tareas bloquean la membresía durante su transacción. Repetir una invitación aceptada no reactiva un miembro revocado. Para volver a dar acceso se requiere una nueva invitación del dueño.

Tablas privadas con RLS y permisos solo del servidor. Historial transaccional de invitación, aceptación, cancelación y revocación. Límites visibles: 100 miembros/invitaciones recientes, 30 eventos y 50 tareas pendientes por equipo.

Migraciones: `20261203034534_seller_team_access.sql`, `20261203034903_serialize_team_revocation.sql`, solo desarrollo. Pruebas `tests/teamAccess.test.ts` y `tests/sql/seller-team.sql`: sesión, correo verificado, origen, roles, aislamiento, vencimiento, revocación y reintentos. Fixtures SQL revertidos, sin invitaciones reales.

Pendiente: identidad amigable del miembro, asignación de tareas, roles para pedidos/mensajes/envíos, notificaciones de invitación y prueba del recorrido con una segunda cuenta real autorizada. No afirmar que existe colaboración completa sobre esos módulos.
