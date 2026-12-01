# Fase 3 — Integraciones omnicanal

## WhatsApp

La aplicación existente `Horizon Fit Assistant` conserva WhatsApp Cloud API. El túnel debe apuntar al puerto webhook-only y no al dashboard:

```text
https://TU_HOST/webhooks/whatsapp
```

En Meta Developers: `WhatsApp → Configuration → Webhooks`, configurar callback, verify token y el campo `messages`. La suscripción de la app a la WABA se realiza separadamente mediante `/{WABA_ID}/subscribed_apps`.

## Instagram Direct

El adapter soporta dos modalidades mediante `INSTAGRAM_API_MODE`:

- `instagram_login`: recomendado para una cuenta profesional sin exigir Página de Facebook. Requiere `instagram_business_basic` e `instagram_business_manage_messages`, token de Instagram y `INSTAGRAM_ACCOUNT_ID`.
- `facebook_login`: modalidad compatible con cuentas profesionales vinculadas a Página. Requiere token de Página, `instagram_basic`, `instagram_manage_messages` y `pages_manage_metadata`.

En ambos casos el webhook es:

```text
https://TU_HOST/webhooks/instagram
```

La aplicación existente puede reutilizarse agregando el producto Instagram y solicitando los permisos correspondientes. Para cuentas y personas reales se requiere App Review/Advanced Access según el permiso. Durante desarrollo, las cuentas deben tener rol de administrador, desarrollador o tester.

Referencias oficiales:

- https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/
- https://developers.facebook.com/documentation/business-messaging/instagram-messaging/
- https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram/

## Facebook Messenger

Configurar el producto Messenger, una Página comercial y un Page Access Token:

```env
MESSENGER_PAGE_ID=
MESSENGER_PAGE_ACCESS_TOKEN=
MESSENGER_VERIFY_TOKEN=
```

El webhook es:

```text
https://TU_HOST/webhooks/messenger
```

El campo `messages` del objeto Page y la suscripción de la Página son independientes de la suscripción de la WABA. Para mensajes se requiere `pages_messaging`; la Página debe instalar la app y el usuario debe iniciar la conversación. Antes de App Review, el alcance queda limitado a roles de la aplicación.

Referencia oficial: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/ y https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start.

## Widget web

El starter se reutiliza mediante su contrato de payload, pero el procesamiento pasa por el core local:

```html
<script src="https://TU_HOST/widget/chat-widget.js"
  data-client-id="horizon-fit"
  data-webhook="https://TU_HOST/webhooks/webchat"
  data-assistant-name="Nora"
  data-color="#92b83e"></script>
```

El backend valida `Origin`, limita mensajes por minuto y persiste la sesión como identidad exclusiva de `webchat`. Configurar dominios en `WEBCHAT_ALLOWED_ORIGINS`; no usar `*` en producción.

## WooCommerce

La integración es de lectura y usa `/wp-json/wc/v3` con Basic Auth sobre HTTPS:

```env
WC_STORE_URL=https://tienda.example
WC_CONSUMER_KEY=
WC_CONSUMER_SECRET=
WC_API_VERSION=wc/v3
```

Las herramientas consultan productos, categorías y pedidos autorizados. Un pedido solo se devuelve si coinciden el número de pedido y el email o teléfono de facturación; no hay operaciones de escritura.

Referencia oficial: https://woocommerce.github.io/woocommerce-rest-api-docs/.

## Estados

El dashboard diferencia `not_configured`, `configured_not_checked`, `connected`, `auth_error`, `error` y `local`. La presencia de variables no se considera conexión: el botón **Comprobar conexión** ejecuta la API del proveedor correspondiente.
