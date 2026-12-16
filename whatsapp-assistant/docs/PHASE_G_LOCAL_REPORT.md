# Fase G — Integración comercial local

## Estado

Implementación local completada sobre las fases A–F. La suite actual queda en **140/140 pruebas aprobadas**. No se hizo deploy, push, escritura en WooCommerce real, envío de mensajes ni llamada a Meta.

## Catálogo

La integridad reproducible (`/api/woocommerce/catalog-integrity`) identifica 56 registros semánticos:

- 52 registros provenientes del snapshot auditado.
- 4 fixtures locales: `Calsa rejilla blanca`, `Top falda Bordó`, `Falda conjunto bordó` y `Falda conjunto negro`.
- IDs duplicados: 0.
- Variantes WooCommerce huérfanas: 0 en el estado local actual.

Los cuatro registros locales no se eliminan ni se mezclan con la auditoría.

## Implementado

- `src/integrations/woocommerce-sync.js`: normalización y sincronización inicial/incremental por fixtures, hash de contenido, conteos created/updated/unchanged, paginación REST, categorías, atributos, productos, variaciones, clientes y pedidos.
- Variantes: `Talle`/`Size` y `Color`/`Colour` se normalizan a `size` y `color`; se conserva padre, stock, precio, compra, imagen y URL.
- CRM: un pedido WooCommerce se proyecta únicamente después de una coincidencia exacta de email o teléfono. La coincidencia probable no habilita acceso.
- `src/core/shipping.js`: importador JSON, reglas por provincia/CP/zona/método/vigencia, umbral gratuito, estados `needs_input`, `quoted`, `free` y `unavailable`. Toda cotización indica `estimated: true` y `wooFinalRequired: true`.
- Automatizaciones: sincronizaciones de inventario y consultas comerciales reutilizan el motor existente; no se creó un segundo motor.
- `src/core/commerce-workflows.js`: recorridos locales A–G con trazas, tiempos, herramientas y evidencia de `externalCalls: 0` y `messagesSent: 0`.
- Nuevos endpoints autenticados: sincronización/estado/integridad WooCommerce, reglas y cotización de envío, catálogo de recorridos y ejecuciones.
- Dashboard: nueva vista `Operación comercial` para integridad, sincronización, reglas de envío, ejecución y exportación de diagnósticos.

## Pruebas

Además de las 131 existentes, se agregaron 9 pruebas de Fase G:

- 4 de WooCommerce: taxonomías, idempotencia, cambios de stock/precio, variantes y proyección CRM exacta.
- 3 de envíos: cotización, umbral gratuito, falta de datos, aislamiento y bloqueo de fixtures de producción.
- 2 de recorridos: A–G locales sin proveedores externos e idempotencia de eventos.

Los tests de API externa permanecen opt-in. La sincronización REST exige `allowExternalRead: true`; ninguna ruta de Fase G escribe en WooCommerce.

## Limitaciones pendientes

- La tarifa definitiva debe importarse desde una fuente aprobada; no se cargaron valores reales automáticamente.
- La validación contra la tienda WooCommerce real requiere ejecutar la lectura REST con credenciales vigentes y autorización explícita.
- No se agregó Playwright porque el proyecto no tenía esa dependencia. Las pruebas visuales locales existentes y los endpoints internos siguen disponibles; la cobertura visual automatizada queda pendiente de incorporar como dependencia controlada.
- La migración a PostgreSQL no se ejecutó. Los datos transaccionales, eventos, tareas y conversaciones son candidatos a transacciones; el catálogo semántico puede migrarse por separado.

## Operación segura

Para probar en local, usar fixtures y la vista `Operación comercial`. No activar la sincronización REST sin revisar primero el origen, el tenant y el permiso de lectura. No ejecutar el endpoint de workflow con un proveedor WooCommerce real si el objetivo es una prueba sin llamadas externas.
