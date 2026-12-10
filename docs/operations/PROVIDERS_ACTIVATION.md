# Configuración pendiente para ventas reales

El Preview permanece en Stripe TEST, FedEx sandbox y correo de vista previa.
El propietario pidió preparar lo posible sin pagos ni envíos reales. No se
compró dominio ni se contrató un plan. Supabase Production está separado y
sin pedidos ni pagos, pero aún no hay aplicación LIVE verificada.

## Restauración aislada completada el 10 de diciembre de 2026

Con autorización de Diego y cotización de $0 mensuales, se pausó temporalmente
Production para liberar uno de los dos espacios activos de Free. Se creó
`RouteFlow Restore Test` (`poxvophmtiebcuoiqojr`) en la organización RouteFlow y
se comprobó que no contenía tablas de aplicación ni buckets. Se restauró allí
el respaldo de Production: 19 tablas de aplicación (incluidos los esquemas
privados), 24 funciones, 11 políticas y los tres registros de buckets.

Se compararon columnas, restricciones, índices, enumeraciones, políticas,
conteos, huellas de datos, definiciones de funciones y permisos. Coinciden con
el inventario del origen. Se comprobó además que los permisos de objetos y los
permisos predeterminados coincidieran con Production después de reactivarla.
Los ACL implícitos se normalizaron a sus permisos efectivos para la comparación.

El ensayo detectó y corrigió diferencias de restauración, sin modificar los
archivos SQL originales: un ajuste de `supabase_admin` no se puede aplicar como
postgres; pg_cron se administra mediante `cron.alter_job`, no mediante UPDATE
directo; los permisos predeterminados de la instancia nueva no deben volver a
conceder derechos que el origen revocó. El preparador ahora limpia esos defaults
antes de crear objetos y luego reproduce los del respaldo. También se
reconstruyeron los saltos de línea CRLF de 23 cuerpos de función, verificando
su hash contra el catálogo original; el restante coincidía directamente.

Nueve comprobaciones SQL pasaron en una transacción que terminó en ROLLBACK:
reserva y stock, rechazo de importe incorrecto, pago/pedido atómicos, pago
duplicado, generación privada del NIP, restricciones anónimas, rechazo del NIP
incorrecto, entrega correcta sin transferencia y entrega repetida sin duplicar
eventos. No se llamó a Stripe ni a transportistas. Después quedaron cero
vendedores, pedidos y pagos de prueba y cero tareas activas en la copia.

Estado final verificado: Production y Development `ACTIVE_HEALTHY`; Restore Test
`INACTIVE`. El inventario de Production después de reactivarla coincidió con el
anterior a la pausa. No se eliminó ningún proyecto ni se contrató un plan. La
evidencia privada y sus checksums se guardaron junto a los tres archivos SQL del
respaldo, en `restoration-evidence.json`, `restoration-summary.json` y
`source-inventory.json`, fuera de Git. Las 28 pruebas locales de scripts pasaron.

Este resultado acredita recuperación de la base actual respaldada, no despliegue
de la V2 ni aprobación comercial. Storage no tenía archivos: solo se recuperaron
los metadatos de sus buckets, sin prueba de recuperación de fotos o documentos.
Credenciales, acuerdos y configuración de servicios LIVE siguen pendientes. El
respaldo aún necesita una copia independiente protegida.

## Respaldo verificado el 9 de diciembre de 2026

El propietario restableció la contraseña y actualizó su archivo privado local.
La conexión Session pooler autenticó correctamente mediante una consulta de
solo lectura. Production usa PostgreSQL 17.11 y mantiene cero pedidos y pagos;
su esquema actual contiene 18 tablas, 11 políticas y 22 funciones en `public`.
Esto no corresponde todavía al esquema completo de la V2.

Se creó un respaldo lógico real: `roles.sql` (358 bytes), `schema.sql`
(86 422 bytes) y `data.sql` (17 137 bytes). Los tres archivos pasaron la
verificación independiente de proyecto, tamaño y SHA-256. Se conservan con
manifiesto bajo `.routeflow-data/production-backups`, ignorados por Git.
Los intentos anteriores fallidos conservan manifiestos incompletos; no usarlos.
No se aplicaron migraciones ni se restauró sobre la base activa.

Se emplearon las herramientas portables oficiales de PostgreSQL 18.7, con
checksum del paquete y firma de EnterpriseDB comprobados. La CLI Supabase 3.3.0
generó los planes con una contraseña ficticia y `--dry-run`; se retiraron sus
asignaciones de conexión y se suministró la conexión real solo al proceso de
exportación, con `default_transaction_read_only=on`. Para Windows se corrigió
la opción generada `--quote-all-identifier` a `--quote-all-identifiers` y se
ejecutaron archivos Bash en vez de pasar código multilínea por argumentos.
El ejecutor de esta operación queda en el archivo privado
`.routeflow-data/run-native-backup.cjs`; el comando npm convencional todavía
requiere Docker. No se instaló un servicio ni se cambió el PATH del sistema.

También se actualizó y verificó el inventario de Storage: tres buckets y cero
objetos. No acredita recuperación de archivos, porque no había ninguno.
La integridad del respaldo SQL tampoco acredita restauración. Solo existen
los proyectos Development y Production; no hay destino Supabase aislado
configurado. El PostgreSQL portable por sí solo no reproduce las extensiones
Supabase de origen (`pg_cron`, `pg_net`, `supabase_vault`). La prueba completa
requiere preparar un entorno Supabase separado compatible, sin reutilizar
ninguno de los proyectos activos como destino. No contratar recursos para ello
sin revisar costo y autorización. Las claves raíz de Vault, configuraciones de
proveedores y personalizaciones de esquemas administrados necesitan su revisión
independiente según la guía oficial; no afirmar que este respaldo cubre todo el
servicio. Los respaldos locales aún necesitan una copia independiente protegida.

## Preparación del ensayo aislado

El módulo `scripts/prepare-restore-test.cjs` verifica los checksums originales,
rechaza Development/Production como destino y genera SQL para una base vacía.
Conserva las 52 secciones COPY del respaldo como inventario y convierte sus
tres filas de Storage a valores INSERT escapados. El plan incluye transacción,
validación de base vacía y desactivación de cron antes de commit. Es preparación
local: las cinco pruebas nuevas y las 28 pruebas totales de scripts no acreditan
que una restauración remota haya ocurrido.

Se capturó un inventario privado del origen para comparar: 19 tablas y 24
funciones al incluir `private` y `routeflow_operations`, 11 políticas, cero filas
de aplicación, tres buckets, cero políticas personalizadas de Storage, cero
secretos en Vault y cero tareas cron. Los archivos de comparación no están en Git.

La organización RouteFlow sigue en Free, con ambos proyectos activos. La consulta
de costo cotizó un proyecto de prueba en $0 mensuales, pero no libera el límite
de dos proyectos activos. Se solicitó autorización para pausar temporalmente
Production, crear la prueba en esa organización, restaurar y comparar, pausar la
prueba y reactivar Production. Diego autorizó el procedimiento; su ejecución y
resultado se documentan en la sección del 10 de diciembre. Development permaneció
activo. Como alternativa local, este equipo aún no tiene Docker ni WSL instalados.

## Revisión del 6 de diciembre de 2026

Se consultó el inventario de Vercel sin descifrar valores. Production tiene Supabase e integración Stripe, pero no aparecen configuraciones de Clerk, FedEx ni Resend para ese entorno. Una integración Stripe instalada no acredita activación LIVE ni autorización del modelo comercial. El verificador local confirma pendientes los servicios reales; ahora también comprueba, sin modificarla, que Clerk corresponda a una instancia Production.

Supabase Production estaba INACTIVE. Se reactivó el mismo proyecto, sin cambiar plan, claves, esquema ni datos de aplicación; después respondió ACTIVE_HEALTHY. Se comprobaron cero pedidos, cero pagos y cero objetos en sus tres buckets. Se creó y verificó un inventario privado de Storage con esos tres contenedores vacíos. No contiene archivos porque no había ninguno; no acredita respaldo SQL ni restauración. Los archivos locales quedan en `.routeflow-data/storage-backups`, fuera de Git.

La base Production tampoco contiene todavía las tablas de equipo, costos y posventa de la V2. No se aplicaron esas migraciones: primero hace falta un respaldo SQL verificable y una prueba aislada de restauración. La conexión Postgres y Docker siguen sin configurarse en este equipo. Se corrigió el comando de respaldo para usar la CLI revisada 3.3.0 y su opción `--remote`; no se ejecutó un volcado SQL.

Preparado sin activar cargos: respaldo y comprobación de Storage, diagnóstico de Clerk, Stripe, FedEx y Resend, y pruebas locales del proceso. Para continuar con servicios reales hacen falta dominio controlado por RouteFlow, remitente verificado, cuentas y acuerdos válidos con apoyo adulto, origen real de envíos y conexión de base configurada en el archivo privado. No se deben pegar claves ni contraseñas en el chat.

## Correo

Para enviar a compradores hace falta un dominio propio, una cuenta de Resend
y verificar los registros DNS que Resend indique. La URL de Vercel sirve para
probar la app; no permite verificar un dominio de correo ajeno. Las variables
son RESEND_API_KEY y ROUTEFLOW_EMAIL_FROM. No enviar secretos por chat ni Git.
Mantener ROUTEFLOW_EMAIL_DELIVERY=preview hasta verificar remitente y autorizar
una prueba real a un destinatario acordado. Los correos TEST no se enviarán
aunque delivery esté enabled.

`npm run production:verify:services` consulta dominios de Resend sin enviar
correos. Requiere acceso para leer dominios; una clave limitada a envío puede
devolver 403. No ampliar permisos de una clave de envío solo para pasar este
chequeo: verificar el dominio desde el panel o una integración autorizada.
Las pruebas comprueban idempotencia, fallo/reintento y separación TEST/LIVE.

## Stripe, Clerk y FedEx

El propietario completa identidad, acuerdos y activación LIVE en Stripe, y
la instancia Production de Clerk. Las claves LIVE se configuran exclusivamente
en Production cuando se autorice su destino. Cada entorno necesita su webhook
Stripe y su secreto propio. No copiar el secreto del listener local.

FedEx necesita cuenta real, proyecto de producción, credenciales, dirección
y teléfono reales del origen, peso y dimensiones por producto. El diagnóstico
solo obtiene un token; no crea etiquetas ni valida tarifas o cobertura.
No usar la dirección DEMO de Tlajomulco como origen real.

El chequeo de servicios consulta Stripe balance/account y dominios Resend,
y autentica en FedEx. No cobra, transfiere, reembolsa, envía correo ni genera
envíos. Su resultado no valida Connect, checkout, webhooks, depósito bancario,
tarifas FedEx ni entrega de correo. Ejecutar también production:preflight y
production:verify:database, y completar el recorrido del entorno destino.

## Respaldo y restauración

`npm run production:backup:check` informa si están disponibles la referencia
Production, la conexión Postgres y Docker para el runtime pg_dump de Supabase.
La conexión autenticada ya está configurada; Docker sigue pendiente para ese
comando convencional. La exportación portable realizada se documenta arriba.
La contraseña de la base la introduce el propietario: configurar
ROUTEFLOW_PRODUCTION_DATABASE_URL únicamente en
el archivo local ignorado .env.production.local; no enviarla por chat.

Se comprobó en Connect → Direct → Session pooler que Production ofrece conexión
IPv4 sin contratar el complemento de IP dedicada. La URI mostrada incluye un
marcador de contraseña; copiarla sin sustituirlo no configura el acceso. El
propietario debe completar la contraseña existente únicamente en su archivo
privado. No se restableció ninguna credencial. El script rechaza marcadores,
otros proyectos, hosts ajenos, parámetros de redirección y el pooler transaccional.
El diagnóstico valida el destino, pero no demuestra que la contraseña autentique.

Cuando esos requisitos estén disponibles, production:backup genera roles,
esquema y datos con la CLI oficial. Conservar el respaldo incompleto si falla.
`npm run production:backup:verify -- RUTA_ABSOLUTA_DE_LA_CARPETA` valida proyecto,
archivos y checksums. Los respaldos se guardan en .routeflow-data/production-backups,
ignorados por Git; deben copiarse después a almacenamiento independiente protegido.

La integridad SQL no demuestra restauración. Preparar una base aislada vacía,
restaurar con el procedimiento oficial, comprobar tablas, RPC, RLS y datos,
y ejecutar pruebas de comercio. No restaurar sobre la base activa. Storage
necesita respaldar los archivos aparte de sus metadatos. No hay objetos en
Production por ahora; antes de ventas reales verificar también esa recuperación.
El plan Free no proporciona los respaldos automáticos del plan Pro.

## Antes de lanzar

Confirmar respaldo/restauración, proveedores del entorno destino, dominio HTTPS,
cron Production con secreto propio, compra, entrega, transferencia y reembolso.
Mantener ROUTEFLOW_LIVE_SETTLEMENTS=false hasta completar la validación.
No publicar la rama legacy master como si contuviera la V2.

Referencias: [Supabase backups](https://supabase.com/docs/guides/platform/backups),
[FedEx autorización](https://developer.fedex.com/api/es-es/catalog/authorization/docs.html),
[Stripe balance](https://docs.stripe.com/api/balance/retrieve),
[Resend dominios](https://resend.com/docs/api-reference/domains/list-domains).
