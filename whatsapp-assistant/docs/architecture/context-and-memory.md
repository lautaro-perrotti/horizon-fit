# Contexto y memoria

## Responsabilidad y contrato

`usableConversationHistory` incluye inbound y respuestas simuladas o confirmadas por canal; descarta respuestas fallidas. `relevantHistoryForInput` selecciona hasta ocho mensajes recientes para referencias explícitas; saludos y temas nuevos no recuperan automáticamente la recomendación anterior. `context-builder.js` conserva la última pregunta comunicada durante 30 minutos para una respuesta breve y hasta dos colecciones recientes de productos como referencias pasivas. Cuando una respuesta breve contesta la última pregunta, la siguiente búsqueda queda limitada a los productos mostrados, evitando introducir otra variante sin pedido explícito. `resolveProductReference` utiliza la última colección efectivamente mostrada y no salta a una colección más antigua cuando falta el ordinal solicitado.

## Invariantes y fronteras

La memoria conversacional no valida precios, stock, políticas ni pedidos. El estado de un pedido requiere nueva consulta y autorización. El contexto de seguridad no se envía en el texto del prompt. La identidad entre canales no se fusiona automáticamente.

## Dependencias, errores y limitaciones

La selección de referencias aún utiliza heurísticas; referencias lejanas o ambiguas pueden requerir aclaración. Las colecciones `referenceCollection` se guardan junto al mensaje, cuyo estado indica si se entregó. No existe memoria semántica persistente ni evaluación reservada. Pruebas: referencias, cambios de tema y respuestas no entregadas en `tests/assistant-quality.test.js` y `tests/control-plane.test.js`.
