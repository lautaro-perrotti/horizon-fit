# Ciclo de vida del mensaje

## Responsabilidad y contrato

`server.js` limita cuerpo HTTP, registra la solicitud y delega en el adaptador. WhatsApp verifica HMAC antes de `processMetaWebhookPayload`. El gateway valida texto e identificadores; `conversations.js` deduplica por tenant, canal e ID del proveedor, persiste el inbound con `traceId`, estado de autenticación, timestamp del proveedor y referencia de respuesta, y programa el turno. `runAgent` genera una respuesta, registra su resultado y agrega el mensaje al outbox antes de intentar enviarlo. Los estados de Meta se reconcilian en `meta.js`.

## Invariantes y fronteras

Un mensaje entrante se guarda antes de llamar a OpenAI. La URL pública sirve el puerto 3031; la API administrativa está en 3030. Una aceptación HTTP de Graph es `sent`, no `delivered` ni `read`. Un envío ambiguo se marca fallido y no se reintenta automáticamente. La toma humana cancela respuestas automáticas aún pendientes.

## Dependencias, errores y limitaciones

El proceso único y la persistencia JSON no garantizan transacciones entre procesos ni exactamente una entrega remota. El webhook ignora textos inválidos con motivo estructurado. Pruebas: HMAC, deduplicación, outbox y control humano en `tests/core.test.js`; contrato en `tests/control-plane.test.js`.
