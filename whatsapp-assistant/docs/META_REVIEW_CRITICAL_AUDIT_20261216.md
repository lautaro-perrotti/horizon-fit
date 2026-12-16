# Meta App Review — auditoría crítica y decisión de despliegue

Fecha: 2026-12-16
Rama: `demo/meta-app-review-20261216`
Producción: preservada sin cambios

## Hallazgos comprobados

### Producción y código

- Vercel mantiene el deployment `dpl_EmnazUj3toAMRbYWuYGFHKNC6rec` en estado `READY`, con alias `horizon-fit-assistant.vercel.app`.
- El deployment de Vercel fue creado por CLI y no expone un SHA de Git en la referencia consultada. Por eso no se afirma que el frontend publicado corresponda exactamente al `HEAD` local.
- Hostinger mantiene activo `horizon-fit-whatsapp.service` y escucha el backend real de Horizon Fit.
- La comparación de hashes encontró 46 archivos comunes idénticos entre `whatsapp-assistant/src` local y Hostinger. Hostinger tiene además tres copias `.before` que no participan del runtime.
- `main` local conserva su estado y sus cambios sucios. No se hizo push ni deploy desde esta rama.

### Problemas de interfaz relevantes para la revisión

1. La bandeja existente es funcional, pero presenta demasiadas superficies administrativas para una demostración corta.
2. El botón de simulación estaba visible en la bandeja, lo que puede confundir una revisión de Instagram real.
3. El hilo mostraba identificadores externos en el encabezado y en el inspector lateral aunque no aportan valor para demostrar el permiso.
4. Los productos y herramientas consultados existían en el contrato de datos, pero no tenían una zona visual clara que explicara su evidencia.
5. El frontend tiene varias implementaciones históricas de la bandeja; `omnichannelInboxView` es la implementación efectiva porque al final se asigna a `inboxView`.
6. El modo de presentación no es un límite de autorización. La API sigue siendo la que decide qué conversaciones puede leer el usuario autenticado.

### Riesgo de Preview

`whatsapp-assistant/vercel.json` reescribe `/api/*` hacia `https://whatsapp.horizonfit.com.ar/api/*`. Una Preview pública con esta configuración consultaría y podría modificar producción. Por criterio de seguridad, no se desplegó una Preview ni se inventó una URL de demostración.

La rama implementa un modo visual `?mode=meta-review`, pero solo debe ejecutarse en un entorno local o en un frontend protegido cuya API esté previamente aislada. El modo no oculta datos mediante una falsa seguridad ni modifica la persistencia.

## Decisión de producto para la grabación

La alternativa segura actual es **A: entorno local autenticado conectado al sistema real**, usando una cuenta de prueba autorizada y una conversación de Instagram real. Es auténtica y no introduce una arquitectura nueva.

La alternativa B queda bloqueada hasta disponer de un backend demo separado. La alternativa C requiere aprobación explícita porque cambia el frontend accesible públicamente, aunque no toque Hostinger.

## Alcance visual implementado

- Banner `META APP REVIEW` con estado real de Instagram.
- Vista de bandeja enfocada en `Instagram Direct`, manteniendo los canales en el menú principal.
- Botón de simulación oculto solamente en el modo de presentación.
- Identificadores numéricos protegidos visualmente en el hilo de revisión.
- Evidencia real del proveedor, estado de entrega, herramientas ejecutadas y referencias de productos guardadas en los mensajes.
- Enlaces de productos tomados de `message.productRefs`; no se generan nombres, precios ni URLs.
- El modo fuerza la consulta de conversaciones del canal Instagram mediante el filtro existente del backend.
- No se agregaron mensajes, productos, métricas ni estados ficticios.

## Permisos de Meta: punto que debe verificarse antes de enviar la revisión

La documentación actual distingue el API de Instagram con Instagram Login del flujo histórico basado en Facebook Login. Para el API de Instagram con Instagram Login, Meta documenta los permisos `instagram_business_basic` y `instagram_business_manage_messages`; la documentación de referencias de mensajes todavía menciona `instagram_basic` y `instagram_manage_messages` para el flujo de mensajería correspondiente.

No debe enviarse una combinación de nombres por costumbre. Hay que seleccionar en App Dashboard los permisos que correspondan exactamente al producto de Instagram Login utilizado por `@horizonfit.oficial` y describir en el video cómo se recibe y responde un DM.

Fuentes oficiales:

- [Instagram API changelog — Instagram Login y permisos](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)
- [Instagram Messaging](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/)
- [Referencia de Message](https://developers.facebook.com/docs/graph-api/reference/message)
- [Facebook App Review — Introduction](https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction/)

Meta indica que el video debe mostrar cada permiso solicitado y que el revisor debe poder acceder a la aplicación; una pantalla que no pueda probarse puede impedir la aprobación.

## Backup privado

Hostinger tiene un backup restringido en `/root/horizon-fit/backups/meta-review-20261216` con unidad systemd, configuración Nginx, hashes del código, nombres de variables sin valores y la persistencia privada de conversaciones. El directorio es `0700` y la persistencia `0600`.

El backup no está cifrado. No se generó una clave improvisada junto al backup porque eso no proporcionaría protección real. Antes de una retención de largo plazo debe cifrarse con una clave fuera del servidor o con un secret manager/KMS. No se modificó la operación del servicio para resolverlo.

## Pruebas y límites

- Suite local existente: 156/156 aprobadas.
- Los tests cubren contratos de bandeja, normalización de listas, Instagram fixture, handoff, realtime y seguridad del backend.
- No se declara validada una respuesta nueva de Instagram en producción en esta etapa: requeriría una prueba desde la cuenta autorizada y no se ejecutó automáticamente.
- No se declara validada la Preview pública porque no existe un backend aislado.

## Guion auténtico de 60–90 segundos

1. Abrir el dashboard autenticado en `?mode=meta-review`.
2. Mostrar el banner de Instagram Direct y el estado real del canal.
3. Mostrar brevemente que WhatsApp, Instagram, Messenger y Webchat siguen siendo canales del producto.
4. Abrir el hilo real de la cuenta de prueba.
5. Enviar desde Instagram una consulta comercial que pueda resolverse con catálogo, por ejemplo una búsqueda de prenda, color o talle.
6. Mostrar la llegada del DM, la respuesta de OpenAI y la referencia de producto proveniente de WooCommerce.
7. Abrir el enlace real del producto en una pestaña separada, sin mostrar identificadores privados.
8. Volver al hilo y mostrar estado de entrega, herramienta utilizada y persistencia del mensaje.
9. Si corresponde, mostrar la acción de derivación humana; no provocar una derivación artificial.

## Rollback

No hay rollback de producción porque no hubo deploy. Para abandonar la demo basta cerrar el modo `meta-review` y continuar usando el deployment original. El punto de preservación Git está en `backup/horizon-assistant-pre-meta-review-20261216`.
