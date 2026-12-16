# Validación local del asistente comercial

## Cambios

| Archivo | Motivo |
| --- | --- |
| `src/core/commercial-intent.js` | Separa intención, tipo, modelo, color, talle, presupuesto y preferencias. Los sinónimos de ajuste interpretan el pedido, nunca verifican un atributo de una prenda. |
| `src/core/context-builder.js` | Resuelve colecciones ordenadas, referencias ordinales y preguntas de seguimiento. Usa mensajes de la organización y conversación activas, con confirmación de entrega para WhatsApp y ventana de 30 minutos. |
| `src/agent.js` | Enruta catálogo antes del modelo, conserva filtros en la conversación existente, usa respuestas de respaldo por intención y pasa la respuesta final por el validador. |
| `src/integrations/woocommerce.js` | Limita las búsquedas a fichas publicadas, cruza nombre, SKU y taxonomía, normaliza alias de atributos y revisa padre, talle, color, stock y comprabilidad cuando ofrece una variante. |
| `src/core/catalog-response.js` | Compone fichas y comparaciones de precio, color y largo publicado sin atribuir propiedades no verificadas. |
| `src/core/output-gateway.js` | Mantiene los controles de URL, precio, políticas y stock; separa recuperación de catálogo de devoluciones y construye parámetros con evidencia por variante. |
| `src/config.js` | Define `WC_SIZE_LINKS_READY`, desactivada por defecto hasta que el sitio de destino compruebe la preselección. |
| `tests/commercial-regressions.test.js`, `tests/commercial-dialog.test.js` | Flujos y fallos reproducibles con fixtures derivados de la auditoría. |

## Evidencia ejecutada

- Antes del cambio, las tres pruebas focalizadas nuevas fallaron: comparación que perdía foco, ordinal que reactivaba referencias caducadas y borrador de catálogo enviado al respaldo de devoluciones. Después pasan las tres.
- `npm.cmd test`: 95 aprobadas. El simulador ejerció reinicio de proceso, aislamiento entre conversaciones, cambio S → M, comparación, selección ordinal sin destruir la colección, producto pendiente, variante L agotada, error de categoría, presupuesto, afirmaciones sobre opacidad, cambio a envíos y selección de enlaces activada o desactivada. WooCommerce y WhatsApp se sustituyeron por fixtures en esa suite. Los recorridos instrumentados de catálogo hacen cero llamadas al modelo.
- Lectura HTTP real de Store API desde código local: tres shorts comprobados en S (IDs de variante 187, 206, 196), cero resultados para el short Heaven rosa en L y aclaración por tipo de prenda para «Heaven rosa en L» sin contexto. Las tres comprobaciones tomaron aproximadamente 1,65 s, 1,40 s y 1,01 s, respectivamente. Muestras puntuales, sin estimación de p95 ni comparación de latencia con el modelo viejo.
- Navegador en ancho de 390 px: la ficha local preseleccionó M y bloqueó el carrito para un talle inexistente. La ficha pública de Short Dynamic black con `?talle=M` mostró S. En ese estado el bot envía la ficha común; no promete preselección.
- `git diff --check` y sintaxis JavaScript pasaron. No se realizaron escrituras de WooCommerce, envíos de WhatsApp, cambios de infraestructura ni despliegues.

## Límites

La consulta estructurada hace una lectura de padres publicados (hasta 100 fichas en la página actual) y, cuando requiere verificaciones por variante, revisa hasta 16 candidatos en lotes de cuatro dentro de un plazo total de 8 segundos. Si hay más páginas, se supera la ventana o falla una lectura, el resultado puede estar incompleto y la respuesta comunica que no pudo confirmarlo. El plan no presupone que el catálogo crezca sin revisar estos límites. Los porcentajes reales de precisión, recuperación, derivación y latencia aún no se midieron sobre tráfico real.

Las contradicciones de Zenith y el caso pendiente documentado tienen controles específicos de lectura. Una contradicción nueva no se resuelve adivinando la categoría. Quedan pendientes de aprobación editorial las propiedades físicas, en particular calce, compresión, opacidad, elasticidad, transpirabilidad, composición y protocolo de medidas. Los costes de envío calculados por destino quedan fuera de este corte.
