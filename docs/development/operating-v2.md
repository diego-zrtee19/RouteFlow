# Operación conectada V2

Ampliación del MVP existente, revisada el 5 de diciembre de 2026. Conserva enlaces rápidos y catálogo. Las migraciones de esta ampliación se aplicaron solo a Supabase de desarrollo; los proveedores continúan en pruebas.

## Equipo y autorización

`src/lib/storeAccess.ts` resuelve el espacio de trabajo explícito de un colaborador. `requireSeller` conserva su comportamiento exclusivo del propietario. El servidor vuelve a consultar la membresía y sus permisos; no confía en el rol enviado por el navegador.

El propietario elige permisos para consultar pedidos, despachar, gestionar devoluciones, leer mensajes, responder y preparar enlaces de venta. Las invitaciones siguen vinculadas al correo verificado. Los miembros anteriores no reciben permisos adicionales automáticamente. El portal `/equipo` reutiliza los componentes operativos sin mostrar costos privados, ajustes bancarios ni botones de reembolso monetario.

Las tareas admiten responsable, revisión e historial. Un colaborador de operaciones puede completar las tareas sin asignar o asignadas a él. Las conversaciones admiten responsable, fecha de seguimiento, etapa y nota. Los filtros de seguimiento consultan los registros guardados del canal conectado, con paginación; no filtran únicamente los primeros mensajes de la bandeja. Programar un seguimiento no envía mensajes ni modifica las ventanas de Meta.

## Finanzas

`src/domain/financialReport.ts` contiene el cálculo independiente de la interfaz. El costo por variante sustituye al costo base cuando existe; un valor vacío hereda el costo base y cero significa costo conocido de cero. El pago captura el costo de ese momento; cambiarlo después no modifica ventas anteriores.

El reporte mensual selecciona ventas por `paid_at` en UTC y distingue monedas. Descuenta mercancía consumida y gastos registrados. Una compra de inventario no se descuenta de nuevo como gasto cuando su costo ya está en la mercancía. La mercancía devuelta solo se acredita cuando fue inspeccionada y repuesta. Un reemplazo consume mercancía sin crear otra venta. Los costos desconocidos, gastos sin clasificar y consultas truncadas impiden mostrar un resultado completo. El número exacto de gastos se compara con los registros recibidos para detectar también límites de filas impuestos por la base de datos.

El resultado puede cambiar si después se devuelve mercancía o se registra un gasto vinculado a esa venta. Es un resultado según los registros, no utilidad neta ni cálculo fiscal. Los cobros manuales siguen separados: registrar un ingreso no confirma un pago en Stripe.

`processorCostService.ts` consulta el cargo y su movimiento de saldo en Stripe. Comprueba pedido, importe, moneda, cuenta de cobro y modo TEST/LIVE. Guarda el costo real del cobro original, pagado por la plataforma en el flujo actual; no lo vuelve a descontar al vendedor. No calcula cuotas mensuales de Connect, impuestos propios ni costos posteriores de contracargos. La consulta LIVE está bloqueada por defecto.

## Cambios y devoluciones

El comprador accede desde su pedido con token privado, sesión de checkout vinculada o correo verificado. Una credencial presentada pero inválida nunca se sustituye por otra identidad. El número de pedido solo no concede acceso. Las mutaciones exigen el mismo origen.

Puede solicitar cambio o devolución por artículo y cantidad. La solicitud abre o vincula el caso de soporte; una devolución abierta del comprador impide iniciar la liquidación al vendedor. La aprobación no repone inventario. La recepción física, inspección y reposición siguen siendo acciones explícitas del vendedor o colaborador autorizado. El comprador ve estado, respuesta e instrucciones; no recibe notas internas de inspección, costos ni credenciales del transportista.

El reemplazo se reserva contra inventario del mismo vendedor y moneda. No genera otra compra ni otro cobro. Una entrega coordinada usa un NIP nuevo visible únicamente al comprador; cinco errores bloquean los intentos durante quince minutos. Un cambio no puede cerrarse antes de entregar el reemplazo o completar el reembolso. Cancelar una reserva restaura sus unidades una sola vez y requiere que no exista una guía activa.

La preparación de reemplazos tiene identificadores de intento persistentes y control de revisión. Reintentar una preparación antigua no reabre una reserva cancelada; reintentar una cancelación antigua no afecta una preparación posterior. Se conserva el historial en `replacement_requests`.

La logística de posventa utiliza FedEx sandbox. Las guías de devolución y reemplazo tienen registros únicos separados del envío original. Un resultado incierto requiere revisión: no se compra otra guía automáticamente. Si el resultado se guardó pero falló el PDF, se recupera la misma etiqueta. Los PDF se guardan en el bucket privado `shipping-labels`; su descarga vuelve a comprobar el acceso al pedido. El comprador solo descarga la guía de devolución.

La dirección y el paquete se comprueban antes de cotizar; la confirmación muestra ruta, peso y dimensiones. Un cambio de datos exige cotizar nuevamente. El comprador puede sustituir el origen de la devolución antes de crear su guía. El trabajador de operaciones consulta el rastreo con un arrendamiento temporal por trabajo. Una devolución entregada por FedEx aún requiere inspección; un reemplazo entregado completa su entrega física sin modificar el pago original.

## Verificación y límites

Build de producción local completado; ESLint, formato y comprobación de rutas del repositorio aprobados. Suite de aplicación: 419 pruebas en 61 archivos. Herramientas de preparación y respaldos: 13 pruebas. Caché y detección de errores de estilo: 8 pruebas. Las seis verificaciones SQL de equipo, costos, posventa, asignaciones, operación anterior y etapas pasaron en desarrollo con fixtures revertidos. Las migraciones locales conservan las versiones del historial remoto para evitar reaplicarlas como si fueran nuevas.

Pruebas SQL reproducibles, con datos sintéticos y `ROLLBACK`:

- `tests/sql/team-workspace.sql`: permisos explícitos, revocación y actor real.
- `tests/sql/financial-costs.sql`: costos por variante, captura y categorías.
- `tests/sql/after-sales.sql`: solicitud del comprador, bloqueo financiero, límites de unidades, reserva, NIP, cancelación y reintentos antiguos.
- `tests/sql/assignments-followups.sql`: responsables, revisiones, revocación y compatibilidad con clientes anteriores.

Las pruebas de aplicación cubren acceso privado, filtrado de datos, resultados financieros, vínculo de comisiones y recuperación de guías. Los verificadores de preparación incluyen las nuevas tablas privadas. La revisión de Supabase no mostró avisos WARN/ERROR de seguridad; los INFO de RLS sin políticas corresponden a tablas privadas reservadas al servidor.

El alcance de software no sustituye la activación y autorización de proveedores LIVE, el dominio de correo verificado, la revisión fiscal/jurídica, las restricciones vigentes de Meta ni un ensayo real de restauración de base y archivos. No hay aprobación de producción. Las pruebas simuladas no demuestran demanda ni entregas físicas reales. El recorrido visual con una segunda cuenta colaboradora y las pruebas completas de los proveedores reales requieren cuentas y autorizaciones correspondientes.
