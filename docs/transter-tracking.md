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
docker compose exec wpcli wp eval-file /workspace/tests/transter-safe-e2e.php
```

La programación de sincronizaciones es única por pedido y argumentos, no
global por hook; esto permite que varios pedidos tengan su propia sincronización
pendiente sin duplicar acciones.

## Estado de validación real

La auditoría de producción fue solo de lectura. Las credenciales configuradas
fueron aceptadas por Transter, pero los pedidos de prueba con
`TEST-DUX-001` fueron rechazados con código funcional `508`, por lo que no hay
un identificador remoto válido ni tracking real que consultar. No se hicieron
creaciones, cancelaciones, cambios de configuración ni envíos de correo en
producción. Para probar una orden real se requiere una orden que Transter haya
aceptado; esa prueba debe seguir siendo explícita y de solo lectura para el
seguimiento. Las credenciales no deben pegarse en el chat, Git ni logs.
