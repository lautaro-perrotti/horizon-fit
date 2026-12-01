# Versión local estable V1

La aplicación pertenece al repositorio principal `horizon-fit/whatsapp-assistant`. Este corte conserva el Conversational Control Plane V1, WhatsApp Cloud API, OpenAI, WooCommerce, outbox, BSUID y el dashboard. La suite de aceptación local tiene 51 pruebas (`npm test`).

## Contenido versionado

Código `src/`, interfaz `public/`, pruebas `tests/`, documentación `docs/`, scripts de métricas, `.env.example`, `package.json` y ejemplos de configuración de cloudflared. Los datos privados quedan fuera de Git mediante `.gitignore`: `.env*` salvo el ejemplo sin valores reales, `data/` salvo `.gitkeep`, logs, backups, temporales y análisis de conversaciones. Nunca agregar esos archivos con `git add -f` ni copiar credenciales a documentación.

## Operación local

1. Mantener secretos en `.env.local`; `ADMIN_TOKEN` es requerido. El dashboard solicita el token local al abrirlo y queda limitado a `127.0.0.1:3030`.
2. Iniciar Node con `npm start` desde esta carpeta. Comprobar `http://127.0.0.1:3030/health` y `http://127.0.0.1:3031/health`.
3. Para pruebas de desarrollo, iniciar un único Quick Tunnel de cloudflared hacia `http://127.0.0.1:3031`. Cada reinicio puede generar otra URL. Nunca apuntarlo a 3030.
4. En Meta Developers, actualizar manualmente la Callback URL a la nueva URL seguida de `/webhooks/whatsapp`, mantener el valor existente de `WHATSAPP_VERIFY_TOKEN` y confirmar que `messages` siga suscrito. Esto no cambia el App Secret ni la WABA.
5. Si Graph responde `401/190`, generar un nuevo Access Token en la pantalla de prueba de WhatsApp de la app y reemplazar sólo `WHATSAPP_ACCESS_TOKEN` en `.env.local`. Reiniciar únicamente Node para cargarlo. No pegar tokens en chats ni logs.
6. Confirmar Graph, WABA suscrita y número de prueba antes de pedir una conversación manual desde el teléfono autorizado. Verificar recepción, respuesta, `delivered/read` y dashboard. No enviar mensajes a otros contactos como prueba.

`npm run metrics` produce agregados sin texto de conversaciones. Los eventos de un turno se relacionan por `traceId` y `turnId` entre mensaje, herramientas, evidencia y outbox. La persistencia JSON admite un solo escritor; este proceso no tiene reinicio automático de Windows y el Quick Tunnel no ofrece URL permanente. Ninguna comprobación local sustituye una entrega real confirmada por Meta.
