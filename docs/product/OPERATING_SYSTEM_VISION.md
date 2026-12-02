# RouteFlow: operación conectada del negocio

Requisito de Diego del 23 de noviembre de 2026. Fuente: documento «RouteFlow será el sistema desde el que un negocio mexicano pequeño o mediano pueda operar sus ventas completas».

Esta visión amplía el producto existente; no autoriza reconstruirlo, activar proveedores LIVE, inventar datos empresariales ni presentar capacidades pendientes como terminadas. Se mantienen venta rápida y catálogo, compra sin registro y protección de datos por vendedor.

## Secuencia de integración y criterios de aceptación

1. **Clientes e historial**: ficha privada, notas y próximo contacto; creación de prospectos sin pedido por nombre/correo. `/dashboard/customers` reúne interesados y compradores sin duplicar el correo, conservando las notas tras la primera compra. Ver `../development/customer-prospects.md`. Agrupación por correo declarado, no verificación de identidad. Pendientes contactos sin correo, preferencias estructuradas, saldos dentro de la ficha y vinculación explícita a identidades sociales.
2. **Seguimiento de conversaciones**: reutilizar Instagram/WhatsApp y ventas por conversación. Pendiente estados de consulta/cotización/apartado, asignación a colaboradores, recordatorios y motivos de abandono. WhatsApp recibe pero Meta bloquea respuestas hasta verificar negocio; Facebook Messenger no está implementado.
3. **Cotizaciones a pedidos**: bloque inicial en `/dashboard/quotes`: propuestas con productos/variantes, snapshot, vencimiento de siete días, desactivación y conversión al checkout existente con reserva única. Ver `../development/quotes.md`. Pendientes edición, descuentos y condiciones negociadas; no cambiar inventario dos veces al convertir.
4. **Cobros y saldos**: implementación inicial en `/dashboard/finances`: registro privado de efectivo/transferencia, anticipos, gastos, saldos, anulación con motivo, alerta de doble origen y CSV. Ver `../development/finance-ledger.md` para límites. Pendientes comprobantes, conciliación completa y recorrido de venta totalmente manual; jamás marcar Stripe exitoso por una nota manual.
5. **Inventario completo**: productos, variantes, stock y reservas transaccionales. Costo, condición, procedencia, SKU y umbral privados editables en productos anteriores e importados, con revisión, reintentos e historial. Ver `../development/product-business-details.md`. Historial del stock total desde la actualización de importación. Pendientes movimientos por variante con motivo/actor y costos congelados por venta.
6. **Panel de tareas**: avisos existentes de contactos vencidos/próximas 24 h, stock bajo y borradores importados. «Mis tareas» añade pendientes propios con detalle/fecha, completar/reabrir, revisión e historial transaccional; ver `../development/seller-tasks.md`. Sin otro menú ni mensajes automáticos. Pendientes ventas detenidas por etapa, asignación a equipo y vínculos de tareas manuales con pedidos/conversaciones.
7. **Logística**: reutilizar FedEx sandbox, cotizaciones, guías, rastreo y entrega coordinada/NIP. Falta reparto propio con responsable y evidencia; verificar siempre configuración real antes de LIVE.
8. **Confianza y catálogo**: conservar identidad y políticas claras; faltan referencias externas diferenciadas de reseñas vinculadas a pedidos entregados y agenda para llamadas. No usar «auténtico», «verificado» ni «protegido» sin proceso que lo sustente.
9. **Posventa**: reutilizar casos, evidencia y reembolsos existentes. Faltan cambios/devoluciones con logística y reposición de stock controlada, y solicitud de reseña.
10. **Finanzas**: desglose por pedido, cobros/gastos manuales y resumen mensual acotado; costo unitario privado actual del producto. Pendientes costo de mercancía congelado/asignado a cada venta y utilidad estimada por periodo con datos incompletos señalados; no confundir ingresos, dinero pendiente y utilidad neta.
11. **Reportes**: existen indicadores operativos; faltan conversión desde consultas, recompra, ventas por canal, cancelaciones y tiempos de atención basados en eventos reales.
12. **Equipo y permisos**: pendiente membresías por negocio, invitaciones, permisos por acción y bitácora. El acceso administrativo global existente no sustituye permisos de colaboradores.
13. **Automatizaciones e IA**: reutilizar operaciones/notificaciones existentes. Pendientes tareas programadas, resúmenes y borradores sobre datos reales. No enviar mensajes, cambiar precios o reembolsar automáticamente sin controles específicos. Sin proveedor IA habilitado por este documento.
14. **Importación/exportación**: CSV UTF-8 exportado desde Excel, plantilla, vista previa, validación doble y lotes atómicos e idempotentes. Exportación privada protegida contra fórmulas. Productos importados como borradores ocultos; no modifica stock existente. Pendientes XLSX nativo y actualización comparada de artículos existentes. Límites y pruebas en `../development/inventory-import.md`.
15. **Crecimiento**: promociones, recuperación, campañas, referidos y atribución quedan después de registrar correctamente ventas y permisos/consentimientos.

## Entrega transversal

Cada bloque debe incluir migración versionada cuando corresponda, servidor con propiedad del vendedor, interfaz dentro del diseño existente, errores que conserven borradores, pruebas de aislamiento y concurrencia, verificación del recorrido real y documentación. Una pantalla o un mock no equivale a una integración terminada.

La comisión combinada cercana al 6% sigue siendo objetivo de negocio pendiente de validación. No modificar tarifas por esta ampliación. La formalización y revisión de proveedores permanecen pendientes, no resueltas por añadir módulos.
