# Núcleo conversacional

## Responsabilidad y contrato

Los adaptadores de `src/channels/` entregan eventos a `ingestInboundMessage`; `src/core/input-gateway.js` construye el contrato canónico. `src/core/conversations.js` deduplica, conserva y coordina turnos. `src/agent.js` usa Responses API o mock. Todas las llamadas de función se autorizan mediante `src/core/tool-policy.js`, se registran como hechos por `src/core/evidence.js` y la respuesta pasa por `src/core/output-gateway.js` antes de llegar al outbox.

## Invariantes y fronteras

El tenant proviene del adaptador confiable y de la configuración del proceso; el modelo no lo elige. El historial entregado sirve como contexto, no como evidencia comercial. WhatsApp conserva identidad observada, BSUID y destino de prueba verificado por separado. El modelo redacta; el backend autoriza herramientas y controla afirmaciones críticas.

## Dependencias, errores y limitaciones

La persistencia JSON de `store.js` es segura solo para un proceso escritor. Las consultas comerciales dependen de WooCommerce y las respuestas de OpenAI de su API; una caída no autoriza datos inventados. El gateway de salida bloquea patrones críticos conocidos, pero aún no demuestra validación semántica universal. La evidencia de cada turno se persiste hasta su vencimiento; el mensaje guarda referencias y el traceId. No hay mediciones de calidad humana ni prueba en vivo de esta revisión. Pruebas: `tests/control-plane.test.js`, `tests/core.test.js`, `tests/assistant-quality.test.js`.
