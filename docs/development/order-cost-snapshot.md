# Costo histórico por venta

`order_merchandise_costs` conserva el costo privado de los artículos en la transacción que cambia `orders.payment_status` a `SUCCEEDED`. No modifica cobros, comisiones ni stock. Los reintentos y un nuevo cambio de estado posterior no reemplazan la primera captura.

Se toman cantidades de `order_items`; las ventas rápidas antiguas sin líneas usan el producto del enlace, con una unidad. El costo base es por producto: aún no hay costos por variante. Un costo desconocido o moneda distinta deja el total sin determinar, nunca lo convierte en cero. Los pedidos históricos y los insertados directamente como pagados no se rellenan con costos actuales. Los cobros manuales del libro no disparan esta captura.

La tabla es privada, con RLS, sin permisos del navegador. `/api/dashboard/order-costs` exige propietario y filtra por su vendedor. En Finanzas se muestran los últimos 50 pedidos pagados/reembolsados; los pedidos con reembolso total o parcial no presentan estimación. La resta visible descuenta envío cobrado, comisión registrada y mercancía; excluye procesamiento, costo efectivo de entrega, gastos, impuestos y ajustes. **No es utilidad neta**, conciliación ni cálculo fiscal.

Migración: `20261203035142_order_merchandise_cost_snapshot.sql`. Prueba transaccional: `tests/sql/order-cost-snapshot.sql` (revertir fixtures). La API tiene pruebas de acceso, aislamiento por propietario, costo cero frente a desconocido y errores. Aplicado únicamente en desarrollo; para producción requiere la secuencia de migraciones y validación independiente.
