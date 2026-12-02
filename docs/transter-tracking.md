# Seguimiento de envíos con Transter

La integración vive en `backend/wordpress/wp-content/plugins/horizon-fit-commerce/includes/transter-integration.php` y reutiliza la integración existente de envío de pedidos. No crea una segunda conexión ni toca WhatsApp, Meta o Cloudflare.

## Consulta de seguimiento

Para cada pedido que ya fue informado a Transter se consulta, mediante Action Scheduler, el endpoint configurado por Transter:

`https://www.transter.com.ar/wp-content/plugins/transter-api/`

Payload de solo lectura:

```json
{
  "user": {"email": "...", "password": "..."},
  "modelo": "GetOrden",
  "orden": {"id": "<identificador-guardado>"}
}
```

La respuesta se acepta tanto si el código `200` llega en HTTP como si llega en el cuerpo. Se leen `id`, `external_tracking`, `external_courier` y, si Transter lo entrega, una URL HTTPS de tracking. No se fabrica una URL a partir del nombre del courier.

## Persistencia

Las escrituras nuevas usan la familia `_horizon_transter_*` y las lecturas mantienen compatibilidad con la familia anterior `_hf_transter_*`:

- `_horizon_transter_order_id`
- `_horizon_transter_tracking_number`
- `_horizon_transter_external_courier`
- `_horizon_transter_tracking_url`
- `_horizon_transter_tracking_last_checked_at`
- `_horizon_transter_tracking_updated_at`
- `_horizon_transter_tracking_sync_status`
- `_horizon_transter_tracking_sync_attempts`
- `_horizon_transter_tracking_notification_sent_at`

Una respuesta vacía nunca elimina un tracking válido ya guardado. El acceso usa `WC_Order`, por lo que funciona con HPOS y con el almacenamiento clásico de WooCommerce.

## Operación

En `WooCommerce > Horizon Fit > Logística Transter` se configuran las credenciales, la activación, la frecuencia y el mapeo de transportes. El seguimiento automático queda limitado a pedidos informados a Transter y no consulta en cada visita. El botón del pedido y la acción de WooCommerce usan permisos, nonce y deduplicación.

Las notificaciones de tracking están desactivadas por defecto. Si se habilitan, se envía un único email cuando aparece por primera vez un código válido; no se envía ningún mensaje de WhatsApp.

Para inspección histórica sin cambios:

```text
wp horizon-fit transter historical --limit=20
```

El comando solo consulta la API cuando se ejecuta explícitamente con `--confirm=yes`. No hay activación masiva implícita.

Para validar el contrato local sin red ni pedidos reales:

```text
wp horizon-fit transter self-test
```

## E2E seguro de Transter

La prueba completa aislada se ejecuta con `tests/transter-safe-e2e.php`. Activa
`HF_TRANSTER_TEST_MODE=1` y exige el filtro del simulador; si ese transporte no
está instalado, la integración falla cerrada y nunca usa `wp_remote_request`.
Por lo tanto, no necesita credenciales reales, no crea operaciones en Transter
y no envía correos fuera del capturador de prueba.

El E2E crea y elimina su propio pedido/producto local, ejecuta el flujo real de
WooCommerce, Action Scheduler, persistencia, administración, Mi cuenta y
captura de correo. Cubre creación aceptada, rechazo de SKU, respuesta sin
tracking, tracking con courier y URL oficial, preservación ante respuestas
vacías, URL no verificada, timeout, JSON inválido, reintento y deduplicación.

En el entorno Docker local se ejecuta así:

```text
docker compose exec -T wpcli wp eval-file /workspace/tests/transter-safe-e2e.php
docker compose exec -T wpcli php /workspace/tests/transter-integration-tests.php
```

La programación de sincronizaciones es única por pedido y argumentos, no
global por hook; esto permite que varios pedidos tengan su propia sincronización
pendiente sin duplicar acciones.

## Gate de navegador local

La validación de navegador se ejecuta únicamente con pedidos simulados y en el
stack Docker local. El administrador mostró correctamente un pedido con estado
pendiente y otro con tracking disponible, incluyendo ID Transter, estado,
transportista, número de seguimiento, enlace HTTPS verificado, estado de
sincronización y el botón de actualización manual. Los pedidos y el producto de
la prueba fueron eliminados después de capturar la evidencia.

La automatización del navegador no pudo completar una sesión de cliente para
validar Mi cuenta ni forzar un viewport móvil en esta ejecución. Esas dos
comprobaciones quedan pendientes y no deben marcarse como aprobadas por la
salida HTML o por la prueba E2E aislada. Los logs de consola disponibles no
mostraron errores de JavaScript del sitio; los avisos observados pertenecían a
una extensión del navegador. Los avisos PHP vistos durante la página de prueba
fueron diagnósticos locales de WooCommerce sobre el fixture y no quedaron en el
flujo de producción.

## Primera orden real

No se crea una orden real para validar Transter. Cuando exista una orden
legítima aceptada por el negocio, el procedimiento controlado es:

```text
docker compose exec -T wpcli wp horizon-fit transter send <ID_PEDIDO>
docker compose exec -T wpcli wp horizon-fit transter sync <ID_PEDIDO>
```

La operación conserva el ID WooCommerce original, el ID remoto, la aceptación,
el resultado de `GetOrden`, el tracking, el courier, la fecha de consulta y los
errores en los metadatos/notas y en el logger existente. No se debe ejecutar
`send` sobre una orden de prueba ni usar `--force` salvo una decisión operativa
explícita. La presencia de tracking no cambia por sí sola el estado de entrega
del pedido.

## Despliegue y rollback

El procedimiento productivo existente es `scripts/deploy-vps.sh`, ejecutado por
el servicio systemd de autodeploy. Usa `/root/horizon-fit`, la rama configurada
por `HF_DEPLOY_BRANCH` (por defecto `main`), exige `git merge --ff-only`, levanta
Compose y recrea únicamente el storefront cuando corresponde. No se ejecutó
push ni despliegue en este gate. El commit `0c157bb6` permanece local y está dos
commits por delante de `origin/main`, por lo que primero debe ser revisado y
publicado mediante el proceso autorizado del repositorio.

Antes de desplegar, usar un checkout limpio del commit aprobado y comprobar que
no contiene cambios del árbol de trabajo:

```text
git worktree add --detach ..\\horizon-fit-transter-release 0c157bb6
git -C ..\\horizon-fit-transter-release status --short
git -C ..\\horizon-fit-transter-release diff --check 0c157bb6^ 0c157bb6
```

El despliegue debe conservar las credenciales existentes de Transter fuera de
Git, mantener las notificaciones desactivadas inicialmente y ejecutar después
las dos pruebas de arriba en el entorno aislado. No se deben incluir los
cambios no relacionados que aparecen en el checkout principal.

La compatibilidad de runtime se comprobó en lectura: producción ejecuta
WordPress 7.0, WooCommerce 10.7.0 y PHP 8.2.31; el entorno local ejecuta
WordPress 7.0, WooCommerce 10.7.0 y PHP 8.2.30. En producción `transter status`
reportó la integración configurada, sincronización automática de 15 minutos,
actualización automática del estado WooCommerce desactivada y cero acciones
Transter pendientes al cerrar este gate.

Para rollback, registrar antes del despliegue el commit activo y restaurar ese
commit mediante el mismo mecanismo `--ff-only`, o revertir únicamente el commit
Transter en una rama de release revisada. No borrar metadatos ni acciones de
Action Scheduler durante el rollback: conservan los argumentos por pedido y
deben inspeccionarse antes de reactivar la sincronización. No se reenvían
automáticamente pedidos históricos rechazados.

Configuración inicial que debe permanecer desactivada: notificaciones de
tracking y cualquier sincronización histórica confirmada. La sincronización
automática solo se activa después de comprobar credenciales, estados de pedido,
reglas de transporte y el primer envío legítimo.

## Estado de validación real

La auditoría de producción fue solo de lectura. Las credenciales configuradas
fueron aceptadas por Transter, pero los pedidos de prueba con
`TEST-DUX-001` fueron rechazados con código funcional `508`, por lo que no hay
un identificador remoto válido ni tracking real que consultar. No se hicieron
creaciones, cancelaciones, cambios de configuración ni envíos de correo en
producción. Para probar una orden real se requiere una orden que Transter haya
aceptado; esa prueba debe seguir siendo explícita y de solo lectura para el
seguimiento. Las credenciales no deben pegarse en el chat, Git ni logs.
