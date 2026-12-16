# Activación de tarifas de envío por zona

Horizon Fit usa una tarifa fija por destino. CABA y las subzonas GBA usan las tarifas SAME DAY / NEXT DAY del tarifario vigente: CABA $5.303, GBA A $8.477, GBA B $13.500 y GBA C $14.950, todos importes netos. El interior de la provincia de Buenos Aires usa $12.000 netos ($14.520 con IVA 21%). Para las demás provincias, las categorías Local, Regional, Nacional 1 y Nacional 2 usan el tramo de 1–2 kg: $8.360, $10.667, $11.167 y $13.136 netos, respectivamente. El envío gratis conserva el umbral de $200.000 sobre el subtotal elegible después de descuentos.

1. Mantener `ops/transter-zones.json` como padrón privado de `province`, `postcode`/`postcodes` y `zone`. El mapa aprobado de GBA tiene prioridad; 54 CP adicionales se clasificaron por municipio y cordón, y 414 CP bonaerenses identificados fuera de GBA usan `ba_interior`. La clasificación adicional se contrastó con el [plan AMBA de Argentina.gob.ar](https://www.argentina.gob.ar/sites/default/files/2021/09/amba_parques_metropolitanos_pem_2021.pdf#page=15) y el [padrón postal normalizado](https://github.com/XtnPaez/cod_pos_AR/tree/65e26e705cc89495721008f8cf6735ff0ccd140a/normalizados), conservando las asignaciones de la tabla comercial cuando discrepan. Para las demás provincias se usan filas `province_only: true`: si una provincia aparece en varias categorías, se elige la tarifa neta menor y no se exige CP. Un CPA exacto prevalece sobre el CP de cuatro dígitos. Un CP compartido entre cordones o ausente del padrón solo muestra $14.520 como estimación y requiere validación antes de cerrar el pedido. Correo Argentino [no publica un padrón exhaustivo de CP/CPA](https://www.correoargentino.com.ar/servicios/paqueteria/web-service-de-normalizacion-de-base-de-datos); no se debe interpretar este archivo como exhaustivo.
2. En WooCommerce, habilitar impuestos, crear la clase `Transter shipping` (slug `transter-shipping`) y seleccionarla como clase fiscal del envío. Configurar la alícuota aplicable, marcada para envío. El tarifario Transter Fulfillment v1.8 indica 21% en las páginas 10 y 11. Verificar la configuración fiscal antes de activar y mantener los impuestos de producto en sus clases actuales.
3. Verificar la cobertura y el checkout en una instalación de prueba. Definir `HF_COMMERCE_TRANSTER_ZONES_FILE` con la ruta absoluta al padrón y `HF_COMMERCE_TRANSTER_RATES_ENABLED` con el booleano `true` en la configuración privada de WordPress. Publicar el frontend compatible antes de activar la tarifa. La estimación nunca se utiliza como precio final de una orden.
4. Para revertir, desactivar `HF_COMMERCE_TRANSTER_RATES_ENABLED` y restaurar la configuración fiscal de envío anterior. WooCommerce vuelve a las tarifas provinciales anteriores para las nuevas cotizaciones. Los importes de pedidos ya guardados se conservan.

Bahía Blanca (por ejemplo, CP 8000) no pertenece a GBA A/B/C: aplica la tarifa fija de interior bonaerense. Un CP ambiguo entre GBA B y C, como 1804 en el mapa comercial entregado, no recibe un precio final hasta disponer de un CPA confirmado.

Formato de una fila de ejemplo, con datos ilustrativos:

```json
{"province":"B","postcode":"8000","zone":"ba_interior"}
```

La prueba HTTP `tests/transter-shipping-http.php` usa un WordPress descartable con el repo montado en `/repo`, `HF_SHIPPING_TEST_RUN=1` y una base `shipping_test`. Ejecutar el script con PHP dentro del contenedor, primero con `install`, luego con `seed` y finalmente sin argumentos. Las zonas de prueba son sintéticas y el pedido se realiza mediante transferencia de prueba.
