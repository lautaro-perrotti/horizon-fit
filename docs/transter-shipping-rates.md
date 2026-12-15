# Activación de tarifas de envío por zona

Horizon Fit usa una tarifa fija por destino. CABA y las subzonas GBA usan las tarifas SAME DAY / NEXT DAY del tarifario vigente: CABA $5.303, GBA A $8.477, GBA B $13.500 y GBA C $14.950, todos importes netos. Para las categorías Local, Regional, Nacional 1 y Nacional 2 se usa el tramo de 1–2 kg: $8.360, $10.667, $11.167 y $13.136 netos, respectivamente. El envío gratis conserva el umbral de $200.000 sobre el subtotal elegible después de descuentos.

1. Convertir el padrón completo aprobado por Transter a un archivo JSON privado, legible por PHP y ubicado fuera del directorio público. Cada fila usa `province` con el código de provincia de WooCommerce, `province: "*"` para códigos nacionales compartidos, `postcode` como texto de cuatro dígitos o CPA completo, y `zone` con `caba`, `gba_a`, `gba_b`, `gba_c`, `local`, `regional`, `nacional_1` o `nacional_2`. Cargar los códigos postales confirmados de la Ciudad de Buenos Aires con `province: C` y `zone: caba`. Para Buenos Aires (`province: B`) el CP/CPA resuelve GBA o la categoría nacional. Para las demás provincias se declaran filas `province_only: true`: si la provincia aparece en varias categorías, el resolver elige la tarifa neta menor y no exige CP. Un CPA exacto prevalece sobre su CP de cuatro dígitos únicamente para Buenos Aires. Si el CP bonaerense es ambiguo, cargar únicamente los CPA comprobados. Un conflicto para la misma provincia y código invalida el padrón.
2. En WooCommerce, habilitar impuestos, crear la clase `Transter shipping` (slug `transter-shipping`) y seleccionarla como clase fiscal del envío. Configurar la alícuota aplicable, marcada para envío. El tarifario Transter Fulfillment v1.8 indica 21% en las páginas 10 y 11. Verificar la configuración fiscal antes de activar y mantener los impuestos de producto en sus clases actuales.
3. Verificar la cobertura y el checkout en una instalación de prueba. Definir `HF_COMMERCE_TRANSTER_ZONES_FILE` con la ruta absoluta al padrón y `HF_COMMERCE_TRANSTER_RATES_ENABLED` con el booleano `true` en la configuración privada de WordPress. Publicar el frontend compatible antes de activar la tarifa. Los destinos sin tarifa quedan pendientes de cotización manual, fuera del checkout automático.
4. Para revertir, desactivar `HF_COMMERCE_TRANSTER_RATES_ENABLED` y restaurar la configuración fiscal de envío anterior. WooCommerce vuelve a las tarifas provinciales anteriores para las nuevas cotizaciones. Los importes de pedidos ya guardados se conservan. Un CP bonaerense que no esté confirmado en el padrón no se aproxima a una zona GBA: queda sin cotización automática hasta que se incorpore una asignación aprobada.

Bahía Blanca (por ejemplo, CP 8000) no pertenece a GBA A/B/C. En el padrón entregado se carga como `nacional_2`; no se deduce la categoría por el nombre de la ciudad ni por proximidad.

Formato de una fila de ejemplo, con datos ilustrativos:

```json
{"province":"B","postcode":"1804","zone":"regional"}
```

La prueba HTTP `tests/transter-shipping-http.php` usa un WordPress descartable con el repo montado en `/repo`, `HF_SHIPPING_TEST_RUN=1` y una base `shipping_test`. Ejecutar el script con PHP dentro del contenedor, primero con `install`, luego con `seed` y finalmente sin argumentos. Las zonas de prueba son sintéticas y el pedido se realiza mediante transferencia de prueba.
