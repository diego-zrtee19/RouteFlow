# Integración operativa — 3 de diciembre de 2026

## Entrega y alcance

Se amplió el MVP existente, conservando enlaces rápidos, catálogo, checkout, recibos y autorización del propietario. Migraciones aplicadas únicamente en Supabase de desarrollo `xnnkcgzijlpwxnvarqng`. Código publicado en la rama autorizada `codex/routeflow-v2-preview`; no se aplicaron migraciones ni datos a Production, ni se activaron operaciones LIVE.

1. **Equipo:** invitaciones vinculadas a correo verificado, aceptación, caducidad, cancelación/revocación e historial. Portal separado `/equipo`, con consulta u operación de tareas. No concede acceso completo a pedidos, mensajes, envíos, finanzas o ajustes. [Detalles](team-access.md).
2. **Finanzas:** costo base de mercancía capturado al confirmarse el pago, respetando cantidades y sin reescribir ventas anteriores al cambiar el costo del producto. Resumen privado de últimos 50 pedidos pagados/reembolsados. Un costo desconocido no es cero; reembolsos parciales/totales no muestran resultado estimado. No es utilidad neta ni cálculo fiscal. [Detalles](order-cost-snapshot.md).
3. **Operación:** reparto propio con responsable, planificación y salida, conservando confirmación por NIP. Casos internos de cambio/devolución por artículo, autorización, recepción inspeccionada y cierre/rechazo. Reposición de producto/variante transaccional y protegida contra repetición y exceso agregado por artículo. No ejecuta reembolsos ni crea automáticamente reemplazos. [Detalles](order-operations.md).
4. **Comercial:** etapa y nota privadas en cada conversación, control de revisión e historial. Conversión calculada con mensajes existentes y pedidos enlazados actualmente pagados; los datos actuales son pruebas, no evidencia de demanda. [Detalles](conversation-pipeline.md).
5. **Preparación:** verificador de base actualizado para comprobar 16 tablas privadas seleccionadas y detectar esquema faltante o lectura pública, incluso con tablas vacías. Se mantienen preflight, verificación de servicios, checksum y guías de respaldo/restauración. No equivalen a operación real aprobada. [Preparación](../operations/PRODUCTION_READINESS.md).

## Evidencia

- Suite de aplicación: **391 pruebas / 54 archivos aprobados**, con `npm test -- --testTimeout=20000`. Tipos y ESLint comprobados en los archivos afectados; build de Next correcto durante la ampliación y Preview `READY` para los cambios funcionales.
- Herramientas: **13 pruebas locales aprobadas** con `npm run test:scripts`, incluidos esquema ausente, costos públicamente legibles e integridad del respaldo simulado. Ninguna de estas pruebas restaura una base real.
- SQL: `tests/sql/seller-team.sql`, `order-cost-snapshot.sql`, `conversation-pipeline.sql` y `order-operations.sql`; fixtures sintéticos revertidos con `ROLLBACK`. Comprueban roles/propiedad, revisiones, reintentos, congelación de costo, costo desconocido, recepción autorizada, límite por línea y stock de variante repuesto una sola vez. No simulan transporte físico ni constituyen una prueba simultánea de múltiples procesos.
- Navegador con sesión del propietario: carga de Equipo y portal del colaborador sin invitaciones reales; resumen financiero con pedidos históricos sin costos inventados; reparto disponible en pedido pagado; devolución disponible en pedido completado; etapas y conversión visibles junto a pedidos TEST existentes de Instagram. No se envió otro mensaje ni se modificaron los pedidos existentes durante esta revisión visual.
- Asesores de seguridad de desarrollo: solo INFO de RLS habilitado sin políticas en tablas privadas de servidor; sin WARN/ERROR en esa consulta. No es una auditoría integral de seguridad ni de Production.
- Preflight local mantiene pendientes de configuración; verificación local de requisitos de respaldo no encontró conexión Postgres de producción ni Docker disponible. No se creó ni restauró respaldo remoto. La configuración de esta copia no representa el inventario completo de Vercel Production.

## Pendientes para el alcance completo

- Permisos y asignación de equipo sobre pedidos, mensajes y logística; recorrido autorizado con segunda cuenta, identidad amigable del colaborador y notificaciones de invitación.
- Costos por variante, conciliación de cargos reales/reembolsos, gastos de entrega y utilidad por periodo con cobertura de datos indicada. Los pedidos históricos no deben recalcularse con el costo de hoy.
- Logística de devolución, relación estructurada con soporte, reemplazo enlazado y seguimiento visible al comprador; evidencia de reparto propio y recepción. No confundir un registro de cambio con una orden de reemplazo ya enviada.
- Filtros por etapa, responsables, recordatorios y conversión por periodo/canal con atribución definida.
- Configuración y autorización reales de proveedores y correo, resolución de restricciones de Meta, revisión fiscal/legal con apoyo responsable, revisión de migraciones del destino y ensayo de respaldo/restauración de SQL y archivos. Después, pruebas completas del entorno real antes de admitir clientes.

El seguimiento general del producto permanece en [la visión operativa](../product/OPERATING_SYSTEM_VISION.md). Esta entrega incorpora bloques funcionales iniciales; **no cierra todo ese alcance ni autoriza producción**.
