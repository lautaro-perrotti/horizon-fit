# Integración omnicanal Meta

## Estado actual

El núcleo conversacional, CRM, memoria, automatizaciones, handoff y outbox son compartidos por los canales. WhatsApp conserva su adaptador y sus identificadores propios. Instagram y Messenger tienen adaptadores separados, rutas de webhook independientes y diagnósticos separados en `Canales e integraciones`.

La aplicación no considera Instagram ni Messenger operativos solo porque exista el adaptador. Cada uno debe tener credenciales completas y pasar su comprobación de conexión.

## Callbacks

| Canal | Callback URL | Verify token | Cuenta usada |
| --- | --- | --- | --- |
| WhatsApp | `https://whatsapp.horizonfit.com.ar/webhooks/whatsapp` | `WHATSAPP_VERIFY_TOKEN` | Phone Number ID / WABA de WhatsApp |
| Instagram Direct | `https://whatsapp.horizonfit.com.ar/webhooks/instagram` | `INSTAGRAM_VERIFY_TOKEN` | `INSTAGRAM_ACCOUNT_ID` |
| Facebook Messenger | `https://whatsapp.horizonfit.com.ar/webhooks/messenger` | `MESSENGER_VERIFY_TOKEN` | `MESSENGER_PAGE_ID` |

Los tres canales validan la firma `X-Hub-Signature-256` con `META_APP_SECRET`. Los verify tokens siguen siendo independientes.

## Instagram Direct

Para el modo `instagram_login` se necesitan, en el entorno del backend:

```text
INSTAGRAM_API_MODE=instagram_login
INSTAGRAM_ACCESS_TOKEN=...
INSTAGRAM_ACCOUNT_ID=...
INSTAGRAM_VERIFY_TOKEN=...
INSTAGRAM_GRAPH_API_VERSION=v27.0
```

En Meta debe estar autorizada la cuenta de Instagram profesional correspondiente y la aplicación debe contar con los permisos de Instagram Login necesarios para leer y administrar mensajes. Configurá el objeto/webhook de Instagram y suscribí el campo de mensajes desde Meta. Luego usá `Comprobar conexión` en el dashboard; el estado solo pasa a conectado si Graph API devuelve la cuenta.

## Facebook Messenger

Se necesitan:

```text
MESSENGER_PAGE_ACCESS_TOKEN=...
MESSENGER_PAGE_ID=...
MESSENGER_VERIFY_TOKEN=...
MESSENGER_GRAPH_API_VERSION=v27.0
```

La página debe estar vinculada a la aplicación, el token debe ser un Page Access Token con las tareas/permisos de mensajería necesarios y la aplicación debe estar suscrita a la página para recibir `messages`. Configurá el webhook de Pages con la callback anterior y comprobá la conexión desde el dashboard.

## Prueba segura

1. Configurar las variables solo en el entorno del backend, nunca en el frontend ni en Git.
2. Reiniciar únicamente el servicio backend para cargar las variables.
3. Abrir `Canales e integraciones` y ejecutar `Comprobar conexión` en el canal correspondiente.
4. Confirmar que el canal figure como conectado antes de habilitarlo.
5. Enviar un mensaje desde una cuenta de prueba y verificar recepción, conversación, respuesta y estado del outbox.

No se debe reutilizar un token, Page ID, cuenta, verify token o identidad de un canal en otro canal. La bandeja unificada comparte la conversación y la lógica comercial, pero conserva el origen y la identidad externa de cada canal.

## Referencias oficiales

- [Instagram API: changelog y permisos de Instagram Login](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)
- [Instagram Messaging: cambios y políticas](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog/)
- [Webhooks para Pages](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/)
- [Messenger Platform: quick start](https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start)
- [Messenger Send API](https://developers.facebook.com/docs/messenger-platform/send-messages/#limits)
