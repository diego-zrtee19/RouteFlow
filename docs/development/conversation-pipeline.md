# Seguimiento comercial

En el bloque de ventas de una conversación de Instagram o WhatsApp hay un desplegable de seguimiento. Etapas manuales: consulta, cotizando, esperando pago, pausa y no continuó; nota privada de hasta 1000 caracteres. No hay etapa manual «pagado». El pago y la entrega continúan saliendo del pedido enlazado.

Cada canal/conexión/remitente mantiene revisión e historial. El servidor resuelve la conexión del propietario y exige un mensaje entrante existente; la función SQL repite propiedad y existencia. Revisiones antiguas no sobrescriben datos nuevos; reintentos idénticos no duplican historial. Un conflicto conserva el borrador. Consultar la versión actual mantiene el borrador y permite revisar los últimos diez cambios antes de guardar otra vez.

La métrica cuenta conversaciones distintas con mensajes almacenados de la conexión actual y cuántas tienen al menos un pedido asociado por enlace cuyo pago sigue `SUCCEEDED`. Incluye todo el histórico disponible, no solamente la página de 30 conversaciones. Excluye reembolsos completos y no prueba identidad del perfil ni causalidad comercial: un enlace puede reenviarse. No es un embudo por fecha, ni incluye ventas por otros canales/enlaces sin atribución.

Tablas privadas `conversation_pipeline` y `conversation_pipeline_activity`, RLS y acceso solo desde servidor. API `/api/dashboard/conversation-pipeline`; UI `ConversationPipeline`. Migración `20261203035616_conversation_pipeline.sql` solo desarrollo. Pruebas de entrada, autorización y `tests/sql/conversation-pipeline.sql` con rollback.

Pendientes: filtros de la bandeja por etapa, responsables, recordatorios y embudo por periodo. WhatsApp conserva sus restricciones de Meta; añadir etapas no desbloquea respuestas del proveedor.
