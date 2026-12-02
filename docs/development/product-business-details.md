# Costo y control interno del producto

En Inventario, cada producto incorpora «Costo y control interno · privado». Sirve para productos creados manualmente e importados, sin añadir campos obligatorios a venta rápida ni al checkout.

Campos: SKU único por tienda, costo unitario en la moneda del producto, condición, umbral de stock bajo y procedencia/referencia interna. Costo vacío significa desconocido; cero representa costo registrado igual a cero. Precio público, stock, enlaces y pedidos anteriores permanecen independientes.

## Guardado y privacidad

- API `/api/dashboard/inventory/details`, sesión y propiedad comprobadas en servidor. Un producto ajeno devuelve 404 sin consultar su ficha ni historial. Escrituras del mismo origen y cuerpo limitado.
- Costos separados de `products`: no se añaden a consultas ni catálogos públicos. El catálogo privado obtiene únicamente el umbral necesario para filtros/avisos.
- Revisión esperada y bloqueo del producto evitan sobrescrituras. El conflicto conserva el borrador; recargar exige confirmar su descarte.
- UUID estable por intento y comparación de contenido: reintentos inciertos repiten el mismo cuerpo. Guardado e historial ocurren en una transacción. SKU duplicado revierte todo.
- Historial privado `product_business_history`: antes/después, revisión, fecha y actor de sesión. El navegador muestra los últimos 10 cambios. RLS y permisos solo del servidor. El borrado del producto elimina el historial por cascada; no es un registro contable inmutable.

Los campos se cargan al abrir el editor. Cambiar de cuenta reinicia el estado privado. Cerrar el panel no descarta el borrador.

## Integración

El umbral se refleja en el filtro/estado de Inventario y las tareas del panel; sin ficha se conserva el valor predeterminado de 3. Guardar no envía alertas externas.

Tener ficha privada no implica haber importado el producto. Borradores y publicación de importación comprueban `import_batch_id`: completar el costo de un artículo antiguo/inactivo no lo publica.

Migración `20261202132831_product_business_details_editing.sql`, solo desarrollo. Pruebas: `tests/productBusinessDetails.test.ts`, `tests/sql/product-business-details.sql` y regresión `tests/sql/inventory-import.sql`; fixtures SQL revertidos. Incluyen costo desconocido/cero, propiedad, reintentos, conflictos, SKU único, historial atómico y precio/stock intactos.

Pendiente: costo congelado por venta/variante, costo de mercancía asignado a pedidos, utilidad estimada y movimientos de stock con motivo/actor. El costo actual no recalcula ventas históricas ni implica utilidad neta.

## Verificación en navegador · 2 de diciembre de 2026

Con sesión de vendedor en Preview se probó el producto inactivo «QA Cotización · prueba interna»: guardado de SKU, costo 40.50 MXN, condición y procedencia; persistencia tras recargar; costo cero y posteriormente costo sin registrar. Una segunda ventana con revisión anterior intentó guardar 20 MXN: se rechazó la edición y se conservó su borrador, sin sobrescribir el dato vigente.

El historial mostró tres revisiones. El artículo terminó con costo sin registrar, condición sin especificar y umbral 3; conserva SKU `QA-BIZ-CONTROL-001` y una referencia marcada como prueba interna. Precio público 100 MXN, stock 3, estado inactivo y ausencia de enlace activo permanecieron iguales. Tampoco apareció como borrador importado. No se realizaron cobros ni envíos. La ventana auxiliar se cerró y el inventario quedó abierto para Diego.
