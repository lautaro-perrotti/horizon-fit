# Horizon Fit · WhatsApp Assistant

MVP funcional y reusable del asistente comercial de Perkor Studio. Vive en `whatsapp-assistant/` dentro del repositorio Horizon Fit y trata la marca como una configuración (`tenant`), no como una dependencia del core.

## Qué está implementado

- Dashboard responsive con overview, bandeja de conversaciones, base de conocimiento, leads, configuración y playground.
- Persistencia local atómica en `data/horizon-fit.json` para desarrollo; el acceso está encapsulado en `src/store.js` para reemplazarlo por PostgreSQL sin cambiar la lógica conversacional.
- Agente con proveedor `mock` explícito para desarrollo y adapter OpenAI Responses API con function calling real mediante `AI_PROVIDER=openai`; si OpenAI falla en ese modo, no se usa mock silenciosamente ni se deriva automáticamente a humano. El error técnico queda registrado para reintento.
- Herramientas internas de búsqueda de productos y base de conocimiento, captura de leads y derivación humana.
- Agrupación de mensajes consecutivos con debounce configurable (`MESSAGE_DEBOUNCE_MS`).
- Webhook Meta: challenge de verificación, HMAC `x-hub-signature-256`, deduplicación por `message.id`, recepción de texto, estados `sent/delivered/read/failed` y procesamiento asíncrono.
- Sender real de WhatsApp Cloud API con `POST /{PHONE_NUMBER_ID}/messages`, reintentos ante 429/5xx, persistencia de `wamid` y diagnóstico de conexión.
- Puerto público aislado `3031` para `/webhooks/whatsapp`; el dashboard y sus APIs permanecen en `3030`.
- Simulador local: mensajes entrantes, flush inmediato para QA, outbox de mensajes salientes y takeover/reactivación humana.
- Fixtures claramente marcados como snapshot local del catálogo. El asistente no afirma stock ni cuotas sin verificación.
- Pruebas automatizadas para firma, normalización, intents y grounding.

## Ejecutar

Requiere Node 20+ y no necesita dependencias externas:

```bash
cd whatsapp-assistant
Copy-Item .env.example .env
node src/server.js
```

Antes de iniciar en una instalación nueva, definí un `ADMIN_TOKEN` aleatorio en el archivo ignorado `.env.local`. No copies el valor en documentación ni lo agregues a Git. El Verify Token se genera al primer arranque si permanece vacío.

Abrir <http://localhost:3030>. Configurá un `ADMIN_TOKEN` propio en `.env.local`; el dashboard lo solicita al ingresar y lo guarda localmente en ese navegador. Para ejecutar pruebas:

```bash
node --test
```

Al iniciar por primera vez se crea `.env.local` con un `WHATSAPP_VERIFY_TOKEN` criptográficamente seguro si todavía no existe. Ese archivo está ignorado por Git. No se muestran tokens completos en el dashboard ni en logs.

## WhatsApp Cloud API

El endpoint es `POST /webhooks/whatsapp` en el puerto webhook-only. El servidor también responde el challenge `GET /webhooks/whatsapp`. Las variables manuales viven en `.env.local` o en un `.env` local:

```env
META_APP_ID=1634348218468665
META_APP_SECRET=...
META_GRAPH_API_VERSION=v27.0
WHATSAPP_ACCESS_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_BUSINESS_ACCOUNT_ID=...
WHATSAPP_VERIFY_TOKEN=...
AI_PROVIDER=openai
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-5-mini
```

`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `META_APP_SECRET` y `OPENAI_API_KEY` requieren intervención manual. No los pegues en el repositorio, en el dashboard, en una URL ni en el chat.

### Configuración exacta en Meta Developers

Usá la aplicación existente [Horizon Fit Assistant](https://developers.facebook.com/apps/1634348218468665/dashboard/):

1. En la app de Meta Developers, abrí **Casos de uso → WhatsApp → Personalizar → Paso 1. Pruébalo**. En **Token de acceso**, pulsá **Generar token** y guardalo como `WHATSAPP_ACCESS_TOKEN` en `.env.local`. En esa pantalla figuran también Phone Number ID, WABA ID y el destinatario de prueba.
2. Entrá a **App settings → Basic → Show** junto a **App secret**. Copialo a `META_APP_SECRET` y no lo compartas.
3. Iniciá el backend y el túnel. La URL pública actual de esta sesión es `https://baking-civilization-pioneer-does.trycloudflare.com`; configurá como callback `https://<tu-url>/webhooks/whatsapp`. El túnel quick cambia al reiniciarse.
4. En **WhatsApp → Configuration → Webhooks**, presioná **Edit**, ingresá la callback URL y el valor de `WHATSAPP_VERIFY_TOKEN`, presioná **Verify and save** y suscribí el campo **messages**.
5. Si el panel muestra un botón **Manage / Subscribe to this object**, aceptalo para la WABA de prueba. La aplicación debe quedar suscrita a la cuenta de WhatsApp; la API oficial también permite consultar `/{WABA_ID}/subscribed_apps`.
6. Después de verificar el webhook, escribí desde el teléfono autorizado al número de prueba y comprobá recepción, respuesta y estados `delivered/read`. No uses una plantilla para declarar entregada una respuesta automática.

El endpoint de envío implementado es `POST https://graph.facebook.com/v27.0/{PHONE_NUMBER_ID}/messages`; Meta documenta el mismo formato para `hello_world` y mensajes de texto. El dashboard muestra el token enmascarado, el último evento, último envío y el último error.

Coexistence no se puede declarar habilitado solo desde código: Meta exige Embedded Signup y que el proveedor sea Solution Partner o Tech Provider. La implementación debe usar el onboarding de WhatsApp Business app, suscribir `history`, `smb_app_state_sync` y `smb_message_echoes`, y validar elegibilidad de la cuenta de Horizon Fit antes de activarla. Ver [documentación oficial de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users).

## Reutilización del starter

Se inspeccionó `perkor-studio/chatbot-starter` (widget vanilla JS, backends Vercel/Cloudflare/n8n y Claude directo). Se reutilizó su contrato conceptual `message/history/leadData`, la idea de adapters por proveedor y la orientación white-label. Se reemplazó el flujo stateless por persistencia, herramientas, memoria resumida, webhook Meta, handoff y dashboard. No se modificó el starter ni el WooCommerce.

## Pendientes con dependencia externa

- Provisionar PostgreSQL/Redis para producción, migraciones y locking distribuido.
- Cargar credenciales de la app existente, autorizar el destinatario de prueba y completar la verificación del callback desde Meta.
- Agregar media endpoints para audio/imágenes; transcripción y visión todavía requieren credenciales y una prueba específica.
- Importar catálogo/políticas desde una fuente administrable real y acordar retención, borrado y consentimiento de datos.
- Agregar autenticación de producción con sesiones, roles, rate limiting y observabilidad externa.

## Costos

El simulador con `AI_PROVIDER=mock` no consume OpenAI ni envía WhatsApp. El modo real sí utiliza OpenAI, WooCommerce y Graph API. En producción el costo dependerá de tokens por respuesta, proveedor, hosting y mensajería; verificar tarifas vigentes antes del despliegue.

## Estado de las pruebas

- Automatizadas: firma HMAC, challenge, normalización, intents, grounding y proveedor mock — 4/4 pasan.
- Simuladas: mensajes consecutivos, memoria, lead, handoff, reactivación y outbox — verificadas localmente.
- Integración Meta real: credenciales, permisos, suscripción de la app y número de prueba validados; quedan pendientes la confirmación del callback desde el panel y una prueba con mensaje recibido en el celular. No se declara exitosa sin evento `messages` y confirmación en el celular.

### Validación realizada con la cuenta de prueba

Con las credenciales locales de Meta se verificó contra Graph API:

- Número de prueba: `+1 555-146-6187`.
- Phone Number ID: `1470941296102398`.
- WABA de prueba: `1112632871610596`, nombre `Test Messaging Account`, estado `ACTIVE`.
- Estado del número: `VERIFIED`, plataforma `CLOUD_API`, calidad `GREEN`.
- Token: válido y con `whatsapp_business_management` y `whatsapp_business_messaging`.
- Aplicaciones suscriptas a la WABA de prueba: `Horizon Fit Assistant` y `WA DevX Webhook Events 1P App`.

La WABA comercial `1609214737302400` no fue modificada. El token de prueba devuelve `GraphMethodException`/permisos insuficientes al consultar esa WABA, por lo que su inventario de números y suscripciones queda pendiente de un token con acceso a esa cuenta.
## Arquitectura omnicanal

El motor conversacional no depende de WhatsApp. `src/core/conversations.js` normaliza identidades, conversaciones, mensajes, deduplicaciÃ³n, memoria operativa y scheduling del agente. `src/channels/index.js` registra adapters por canal y `src/agent.js` envÃ­a la respuesta mediante el adapter de la conversaciÃ³n.

Actualmente están activos `whatsapp`, `simulator` y `webchat`; `instagram` y `messenger` tienen adapters configurables, capacidades declaradas y estados independientes, pero requieren credenciales y permisos antes de procesar mensajes reales. Las identidades se buscan por `(tenant, channel, externalUserId)`; no se fusionan contactos entre canales sin una identificación confiable.

La bandeja unificada expone el origen de cada conversaciÃ³n, permite filtrar por canal y conserva la respuesta manual en el mismo adapter. El dashboard es una herramienta propia y no depende de Meta Business Suite.

## Estado actualizado de la integraciÃ³n real

- Graph API: credenciales, permisos, nÃºmero de prueba y WABA de prueba validados.
- SuscripciÃ³n WABA: `Horizon Fit Assistant` suscripta correctamente; la app de desarrollo anterior tambiÃ©n permanece suscripta.
- Callback local: `http://localhost:3031/webhooks/whatsapp` responde el challenge correctamente.
- Callback pÃºblico de esta sesiÃ³n: `https://baking-civilization-pioneer-does.trycloudflare.com/webhooks/whatsapp`.
- Para cada Quick Tunnel nuevo, comprobar la Callback URL pública y el campo `messages` en Meta Developers; el Verify Token permanece igual. Confirmar la recepción y entrega de un mensaje nuevo desde el teléfono autorizado antes de declarar WhatsApp operativo.

## Fase 3: estado de canales y WooCommerce

La bandeja usa el mismo core para todos los adapters. Los endpoints de webhook son `/webhooks/whatsapp`, `/webhooks/instagram`, `/webhooks/messenger` y `/webhooks/webchat`; solo el último acepta orígenes configurados en `WEBCHAT_ALLOWED_ORIGINS` y aplica `WEBCHAT_RATE_LIMIT_PER_MINUTE`.

Instagram soporta el modo `instagram_login` y deja preparado `facebook_login` para cuentas profesionales vinculadas a una Página. Messenger usa Page Access Token y PSID. Ambos validan HMAC, challenge, deduplicación, ventana de conversación y persistencia común. Las APIs de Meta siguen requiriendo permisos, roles de prueba y App Review para operar con usuarios reales.

El widget `public/widget/chat-widget.js` conserva el contrato del starter (`clientId`, `sessionId`, `message`, `history`, `leadData`) y se instala con un único script:

```html
<script src="https://TU_BACKEND/widget/chat-widget.js"
  data-client-id="horizon-fit"
  data-webhook="https://TU_BACKEND/webhooks/webchat"
  data-assistant-name="Nora"
  data-color="#92b83e"></script>
```

WooCommerce se consulta en modo lectura mediante `/wp-json/wc/v3`. Configurar `WC_STORE_URL`, `WC_CONSUMER_KEY` y `WC_CONSUMER_SECRET` habilita productos, categorías, precios, stock, variantes, imágenes y enlaces actuales. La herramienta de pedidos exige número de pedido y coincidencia de email o teléfono de facturación; no permite modificar pedidos, precios ni inventario.

El dashboard expone `/api/events` mediante SSE para refrescar cambios, asignación de operadores, etiquetas, notas internas y activación independiente de cada canal. Las credenciales nunca se incluyen en el catálogo de integraciones.
