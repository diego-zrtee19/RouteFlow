# Operación de entrega y devoluciones

En cada pedido del vendedor, «Reparto propio, cambios y devoluciones» reúne gestión interna. API `/api/dashboard/order-operations`, propietario estricto, origen de escritura comprobado y respuestas privadas. Migración `20261203035835_order_operations.sql`, solo desarrollo.

## Reparto propio

Para entregas coordinadas pagadas en `PAID`/`READY_TO_SHIP`: responsable, salida prevista, instrucciones y marca de salida. Revisión e historial transaccionales. La fecha es una planificación interna y se captura con zona horaria desde el navegador. No modifica el estado del pedido, no crea una guía ni transfiere fondos; la entrega se confirma por el NIP existente. No expone notas internas al comprador. Aún no incorpora identidad/verificación del repartidor, geolocalización ni evidencia fotográfica.

## Cambios y devoluciones

Registro del vendedor por línea y cantidad, sobre pedidos pagados/reembolsados enviados, entregados, completados o en revisión posterior. No habilita devoluciones sobre una reserva impagada. Flujo: solicitud → autorización → recepción inspeccionada → cierre, o rechazo antes de recibir. Motivos y actor quedan en el historial.

La solicitud usa UUID de reintento; cada transición usa revisión. Solo la recepción puede reponer stock y necesita una decisión explícita. El servidor bloquea el pedido para sumar las cantidades recibidas de todos los casos y evitar exceder lo comprado. La reposición actualiza producto y variante en la misma transacción que el caso e historial. Repetir la recepción no suma otra vez. Mercancía dañada puede recibirse sin reponer; posteriormente no se permite cambiar esa decisión sin otro proceso de revisión. Reservas históricas no confirmadas o ya liberadas, productos/variantes eliminados requieren revisión y bloquean reposición automática.

Un caso de cambio registra la devolución; el reemplazo requiere una nueva venta acordada. No crea automáticamente producto, envío, cobro ni reembolso. Los casos de ayuda y los reembolsos existentes continúan siendo procesos separados; este bloque no los resuelve ni declara que se haya devuelto dinero. No se ofrecen botones al comprador para crear este registro interno.

Límites visibles: últimos 50 casos y 20 eventos por pedido. Las ventas rápidas antiguas sin `order_items` necesitan revisión manual. Pruebas `tests/sql/order-operations.sql`: fixtures revertidos, aislamiento, transiciones, stock de variante una sola vez y límite agregado por línea. Entrada y acceso cubiertos en las suites de aplicación.

Pendientes: relación estructurada con el caso de soporte, guía de devolución, seguimiento visible al comprador, nueva orden de reemplazo enlazada y prueba real de recepción sin automatizar decisiones monetarias.
