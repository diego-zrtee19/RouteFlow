# Preparación de producción

## Revisión del 2 de diciembre de 2026

Los nuevos bloques de equipo, costo histórico, etapas comerciales y operación de devoluciones se aplicaron exclusivamente en **desarrollo**. No se copiaron migraciones ni datos a Production. El inventario de preparación local no valida la configuración guardada en Vercel: este checkout no tiene configuración completa de producción. Su preflight marca pendientes los ocho requisitos de entorno y el chequeo de respaldo no encuentra conexión de producción ni Docker disponible. No se creó un respaldo remoto ni se ensayó restauración. Las diez pruebas de herramientas pasaron con fixtures; no acreditan un respaldo real.

Antes de autorizar clientes reales se requiere revisar el inventario de variables del entorno destino sin exponer valores, comparar migraciones instaladas, respaldar base y archivos, restaurar en un proyecto aislado y probar el recorrido con proveedores autorizados. Los estados históricos más abajo no sustituyen esta revisión actual. Los avisos INFO de RLS sin políticas pertenecen a tablas privadas de servidor; la revisión de desarrollo de esta ampliación no reportó WARN/ERROR de esos asesores.

La formalización, representación adulta y acuerdos con proveedores se resolverán con apoyo responsable y asesoría contable/legal. El código no concede autorización para custodiar fondos ni confirma que el margen objetivo sea viable. Dominio/remitente verificado, autorización del modelo de pagos, cuentas de transporte y restricciones de Meta siguen necesitando evidencia externa. No activar pagos, mensajes comerciales o envíos reales para aparentar que estos pendientes están resueltos.

`production:verify:database` ahora comprueba 16 tablas privadas seleccionadas, incluidas las nuevas de equipo, tareas, costos, conversaciones y devoluciones. Una tabla ausente del servidor o una tabla privada legible públicamente, aunque esté vacía, impide aprobar la comprobación. El reporte enumera cuáles se revisaron; no representa una auditoría de todas las tablas ni una restauración. Trece pruebas locales de las herramientas pasaron con fixtures, incluidas estas protecciones. Este cambio del verificador no ejecutó consultas contra Production.

## Estado actualizado — 11 de octubre de 2026

Las 12 alertas anteriores quedaron retiradas: Vitest 5.0.3, Tailwind 4.3.3,
parser CSS corregido y reglas de Next sin fast-glob/braces. Next conserva la
versión 15.5.27. Las reglas de lint usan un adaptador de ESLint 9; no se deshabilitó
lint durante el build. La migración de estilos conserva colores y adapta las
utilidades con la herramienta oficial. Tailwind 4 requiere navegadores modernos:
Safari 16.4+, Chrome 111+ y Firefox 128+.

Audit completo: cero vulnerabilidades. Build, lint y tipos pasaron, junto con
162 pruebas de aplicación y diez comprobaciones de preparación/seguridad de
proveedores e integridad de respaldos. Las pruebas de correo usan mocks y no
enviaron correos reales. Production conserva cero pedidos, pagos y objetos de
Storage. El propietario confirmó que todavía no tiene los datos y proveedores
definitivos, y pidió preparar todo sin pagos ni envíos reales.

Se agregaron `production:verify:services`, `production:backup:check` y
`production:backup:verify`. El primer comando comprueba autenticación LIVE y
dominio Resend únicamente cuando existen sus credenciales; no crea operaciones
comerciales. El chequeo real actual devuelve PENDING para Stripe, FedEx y correo.
El chequeo de respaldo detectó falta de conexión Postgres y Docker. No se creó
un respaldo real ni se ensayó una restauración; las pruebas de checksum son
fixtures explícitos y no sustituyen ese ensayo. Ver `PROVIDERS_ACTIVATION.md`.

Los apartados históricos siguientes documentan el avance anterior; este estado
actualizado reemplaza los conteos de alertas y pruebas previos.

Supabase de producción: `kgoaenzfzkakndkgrwkn`, «RouteFlow Production», en la
organización RouteFlow y región us-east-1. Se confirmó vacío antes de instalar
el paquete canónico V3/V5/V6 y las migraciones en una transacción. Tiene 19 tablas
de RouteFlow (18 públicas y una privada), con RLS y acceso de datos reservado al
servidor. Se configuraron buckets privados para etiquetas/evidencias y fotos de
producto públicas de hasta 3 MB. Se retiró el acceso público a la función de RLS
que Supabase creó automáticamente.

Las cinco suites SQL (comercio, NIP, reembolsos, confiabilidad de webhooks y
reservas antiguas) pasaron usando service_role, con rollback de todos los fixtures.
Sellers, products, orders, payments y webhook_events quedaron en cero. Advisors
no reporta WARN/ERROR; los INFO sobre RLS sin políticas son intencionales para
tablas que solo usa el servidor. Esto valida la base; no valida pagos Stripe LIVE,
correo, identidad ni transporte real. No se copiaron datos TEST. No se configura
un cron LIVE hasta tener una aplicación LIVE verificada y secretos propios.

Las credenciales de Supabase Production y un secreto propio de operaciones están
en `.env.production.local`, ignorado por Git. `npm run production:verify:database`
pasó contra la API real: claves del proyecto correctas, acceso del servidor y
denegación de acceso público a sellers/orders/payments/notification_outbox. Las
variables de Stripe, Clerk, webhook, correo y transporte LIVE siguen pendientes.
Con autorización explícita del propietario, la URL, la clave pública y la clave
privada de Supabase Production se guardaron solo en el entorno Production del
proyecto `route-flow` en Vercel. La clave privada es Secret; URL/clave pública y
referencia del proyecto están cifradas. Se comprobó el alcance con la API de
Vercel. Las variables existentes de Preview se mantienen. No se redeployó la
aplicación Production ni se activaron pagos, correo o transporte LIVE. El secreto
de operaciones propio de Production sigue únicamente local hasta configurar su
endpoint y programador.

El Preview conserva Supabase desarrollo, Stripe TEST y FedEx sandbox. No se
activaron pagos reales ni correos a compradores. El bootstrap se ejecutó en una
base recién creada sin usuarios, objetos de Storage ni datos de aplicación; no
equivale a un respaldo/restauración de una base con ventas. Antes de ventas reales
falta configurar y probar respaldo y restauración. El esquema se instaló vía SQL
Editor; conservar el manifiesto local y revisar el historial antes de usar db push.

Actualización 10 de octubre: se configuró Supabase Cron en desarrollo para atender
el Preview cada cinco minutos, con el secreto en Vault y una función privada.
El worker local se detuvo. La llamada de verificación devolvió HTTP 200, sin
errores. Ver `OPERATIONS_HOSTING.md`. La automatización de Preview ya no depende
del equipo local; producción necesita su propio job y verificación. El propietario
confirmó que todavía no tiene dominio ni datos reales de origen. Resend no aparece
conectado. Inicialmente solo existía el Supabase de desarrollo; el propietario
creó después RouteFlow Production en el plan Free, tras revisar el costo en el
navegador. No se contrató un plan de pago.

1. Completar Connect en el sandbox de Stripe, usando la misma cuenta que las claves de RouteFlow. Probar alta, capacidades, transferencia, depósito y reversión. Los acuerdos y datos personales los completa el propietario.
2. Completar correo del vendedor, dirección real y peso/dimensiones de cada producto. Los datos DEMO no se consideran válidos para lanzar.
3. Supabase Production ya está separado y sus credenciales están configuradas. Completar `.env.production.local`, sin subirlo a Git, con sus claves, Stripe LIVE, Clerk LIVE, FedEx LIVE, dominio HTTPS y secretos del proceso automático.
4. Configurar Resend, verificar el dominio del remitente y habilitar envío. El modo TEST conserva vistas previas y no envía a compradores reales.
5. Ejecutar `npm run production:preflight`. Solo revisa configuración y conserva un reporte sin secretos. No valida capacidades de Stripe ni conectividad de FedEx por sí solo.
6. Ejecutar `npm run production:backup` con ROUTEFLOW_PRODUCTION_PROJECT_REF y ROUTEFLOW_PRODUCTION_DATABASE_URL. El script usa la CLI oficial de Supabase para roles, esquema y datos, y registra checksums. Requiere conexión y Docker disponibles. Los archivos de Storage necesitan un respaldo aparte. Probar la restauración en un entorno separado antes de aplicar migraciones.
7. Para una base nueva y vacía, ejecutar `npm run production:prepare`: genera `.routeflow-data/production-package/bootstrap.sql` y un manifiesto de hashes para revisión. Parte del esquema canónico V3, V5, V6 y las migraciones locales. Excluye V2, que usa relaciones distintas, y la reparación V4 que cambia inventario agotado a 10. El stock por defecto permanece en cero. El paquete rechaza una base que ya contenga tablas RouteFlow y agrupa la instalación en una transacción. El bootstrap inicial se instaló y verificó en RouteFlow Production; la corrección posterior de la función automática de RLS se aplicó incrementalmente. Para una base existente, comparar su historial y aplicar únicamente migraciones incrementales faltantes después de respaldo/restauración. No ejecutar este bootstrap sobre desarrollo ni sobre producción con datos.
8. Registrar webhooks de checkout/pagos y refund.created/refund.updated/refund.failed en el entorno correspondiente. Configurar eventos Accounts v2 o mantener la consulta de capacidades antes de transferir.
9. Para producción, programar `/api/internal/operations` cada cinco minutos con CRON_SECRET en un plan/programador que permita esa frecuencia. El preview Hobby usa un cron diario a las 12:00 UTC para admitir el despliegue; no proporciona la frecuencia necesaria para lanzar. En desarrollo Supabase Cron atiende el Preview cada cinco minutos; el worker local está detenido para evitar duplicar programadores. `/admin/operations` muestra ejecuciones, alertas, webhooks y correos fallidos; requiere rol ADMIN. Si no hay ejecución en quince minutos, muestra advertencia.
10. Realizar una compra completa, entrega, transferencia y reembolso del entorno destino. Habilitar ROUTEFLOW_LIVE_SETTLEMENTS únicamente después de validar el recorrido. Vigilar al menos la primera hora: cero fallos acumulados, cron activo, importes conciliados y ningún pedido pagado sin registro de pago.

Los reembolsos parciales se registran individualmente con claves de idempotencia y total acumulado. El pedido mantiene su estado mientras quede saldo; solo se marca REFUNDED al devolver el total. La comisión retenida se reduce proporcionalmente al importe devuelto. Los casos de fallo bancario o reembolsos hechos fuera de RouteFlow requieren revisión, y se bloquean nuevas transferencias mientras haya una devolución en curso.

Las reservas antiguas se consultan en Stripe. Si no hay evidencia de que descontaron stock, el vendedor debe revisar inventario y elegir si devolver las unidades. Si Stripe no encuentra la sesión con las claves actuales, no se cancelan automáticamente. Las disputas vencidas generan alertas y notificaciones, sin decisiones monetarias automáticas.

## Entrega a hosting

`.env.production.example` enumera las variables necesarias, sin credenciales. La V2 está guardada en GitHub en `codex/routeflow-v2-preview`; master conserva el MVP legacy. El preview permite revisar sin comprar dominio. Los correos del producto necesitan un remitente/dominio verificado. El cron de cinco minutos no debe contratarse ni darse por disponible sin verificar el plan.

El proyecto `route-flow` existe en el equipo `diego-zarates-projects-03e0bdab`. La primera importación del commit legacy `0462ea34ee6002e61427f55a83746e6e9458f334` falló por Next 15.1.0 incompatible con Clerk 7.9.2. Se corrigieron Next y eslint-config-next a 15.5.27 y el lockfile; Vercel usa Node 24 y npm ci. La instalación limpia, 149 pruebas y build local pasaron.

El deployment Preview `dpl_7YZwXwev48nKruJYfwYf8DqJJZeY` del commit `6ce92f1` terminó READY el 10 de octubre de 2026. URL estable: https://route-flow-git-codex-rou-c78e45-diego-zarates-projects-03e0bdab.vercel.app . Con autorización del propietario, las credenciales de Supabase desarrollo, Clerk TEST, Stripe TEST y FedEx sandbox se guardaron únicamente para esa rama Preview; las privadas son Secret. NEXT_PUBLIC_APP_URL usa HTTPS. No se copiaron secretos a Git ni se modificaron las variables de Production.

El propietario autorizó hacer público únicamente el dominio estable de esta rama Preview mediante Deployment Protection Exceptions. Require Log In sigue activo para los demás dominios. Se verificó que el dominio individual del deployment aún redirige al acceso de Vercel (HTTP 302), mientras el dominio autorizado devuelve HTTP 200. Dashboard sin sesión redirige a Clerk; API de pedidos del vendedor, recibo sin token y operaciones sin CRON_SECRET devuelven HTTP 401. Firmas de webhook inválidas devuelven HTTP 400. Operaciones con su secreto propio de Preview devuelve HTTP 200, sin errores.

Stripe TEST endpoint `we_1UPBt6PveSPGbRqIb2mt59Bk` está habilitado para /api/webhooks/stripe en ese dominio. Su secreto propio está cifrado exclusivamente para la rama Preview; el secreto del listener local no se copió. Se completó Stripe Checkout de 100 MXN en el navegador: pedido `RF-A4UNAX` (`dafe8116-e768-4dbd-9823-a0c1a959e2a6`), evento `evt_1UPBwcPveSPGbRqImFNVEh1l` PROCESSED, un solo pago SUCCEEDED, stock de su producto temporal en cero y recibo PAID con NIP de seis dígitos. El listener local estaba detenido durante la compra; Stripe tenía cero entregas pendientes. Reenvío firmado del mismo evento: HTTP 200, already_processed, un solo pago y un intento procesado. Prueba sintética separada de recuperación: HTTP 500/FAILED sin pedido, luego HTTP 200/PROCESSED al restaurar su fixture; duplicado sin repetir pago ni evento de negocio. Los fixtures sintéticos se eliminaron. El pedido real TEST se conserva como evidencia.

El checkout remoto TEST está verificado. Esto no aprueba producción: falta su infraestructura separada y validación LIVE. El cron diario de Hobby no se ejecuta automáticamente en Preview. Supabase Cron en desarrollo atiende el Preview cada cinco minutos con su secreto en Vault, sin depender del equipo local. Production todavía necesita su propio programador y verificación. La gestión del vendedor en el navegador remoto necesita iniciar sesión en ese dominio.

## Continuación sin comprar dominio — 11 de octubre de 2026

Se mantiene la URL estable de Preview para terminar las pruebas del MVP. El
despliegue del commit 07dc0a3 está READY. La comprobación remota confirmó landing
HTTP 200, APIs privadas sin autorización HTTP 401, firma de webhook inválida
HTTP 400 y operaciones autorizadas HTTP 200 sin errores. Los demás dominios
de despliegue siguen protegidos por Vercel. No se compró un dominio, no se
publicó Production ni se habilitaron pagos LIVE. Correo real y proveedores LIVE
siguen pendientes; continuar pruebas TEST no requiere comprar un dominio.

Revisión técnica del 11 de octubre: se fijó PostCSS >=8.5.29 y se unificó su resolución con overrides para retirar la copia vulnerable de Next 15. Se comprobó npm ci y npm ls postcss. Las 157 pruebas, las dos pruebas del paquete SQL y TypeScript pasaron. npm audit --omit=dev del lockfile no reporta vulnerabilidades. El audit completo conserva 12 alertas de herramientas de desarrollo (dos críticas asociadas a Vitest/tinypool); no equivale a una auditoría completa de seguridad ni aprueba producción. La migración de esas herramientas requiere validar compatibilidad y no se aplicó audit fix --force.
El build optimizado con credenciales TEST terminó correctamente el 11 de octubre, incluyendo lint, tipos y generación de páginas.
