# Auditoría y cierre técnico del Control Plane V1

Fecha: 01/12/2026, America/Buenos_Aires.

## Alcance recuperado

La carpeta `whatsapp-assistant/` completa aparece como `??` en Git. `git diff -- whatsapp-assistant` no ofrece una base anterior para comparar los 32 archivos mencionados en el encargo; no se descartó ni se incorporó ninguno al índice. Se revisaron las rutas efectivas de entrada, agente, herramientas, evidencia, salida, conversaciones, pedidos, administración, outbox y entrega, junto con los 11 documentos de arquitectura, seguridad, calidad y operaciones ya generados. Se conservaron WhatsApp, HMAC, BSUID, la asociación de prueba, WooCommerce y la persistencia existente.

## Controles verificados y correcciones

- El modelo sólo recibe las seis herramientas de `toolRegistry`; cada llamada de OpenAI pasa por `authorizeToolCall` y `validateToolResult`. La ruta mock ahora autoriza sus lecturas antes de ejecutarlas. Las rutas de búsqueda del panel son operaciones administrativas autenticadas, fuera de la interfaz de herramientas del modelo.
- Toda respuesta automática de `runAgent` pasa por `validateDraftResponse` antes de persistirse en outbox. El fallback determinista se valida de nuevo. Los mensajes manuales siguen una ruta separada del panel autenticado; aún no existe atribución fuerte por operador.
- La evidencia se crea en backend a partir de resultados de herramientas; el modelo no aporta `evidenceId`. La validación de salida recibe sólo evidencia del turno actual, filtra por tenant y caducidad y exige entidad/variación para precio y stock detectados. La evidencia persistida conserva fuente, entidad, campo y vigencia. El vínculo explícito del `turnId` al hecho individual queda como mejora futura; hoy el aislamiento se obtiene por el array local del turno.
- Se cerró una evasión: una política no relacionada ya no respalda cualquier afirmación de pagos o envíos. Se compara el término y su polaridad con la política publicada. También se revisan precios expresados en pesos o con verbos de precio, cantidades de stock y estado de pedido asociado al número correcto. Esta validación textual sigue siendo parcial: no certifica todas las paráfrasis ni promociones posibles.
- La extracción de datos de pedido usa la última corrección del número, correo o teléfono entregado por el cliente. El límite de cinco intentos por contacto/conversación y cien por tenant en 15 minutos sobrevivió en una prueba con reinicio y conversación nueva. La consulta privada sólo expone número, estado y datos de envío minimizados tras comparar el dato de facturación. Número más correo/teléfono no constituye autenticación fuerte.
- Las lecturas administrativas de conversación, notas y leads ahora filtran también los recursos asociados por tenant; una prueba con datos sintéticos cruzados no devolvió contacto, mensaje, outbox o lead ajeno. El panel aún usa un único token de demostración; no hay sesiones ni roles reales.
- El resumen administrativo dejó de mostrar un gasto de IA inventado y una latencia fija. El gasto queda sin calcular hasta disponer de precios verificados; la latencia muestra la mediana del procesamiento persistido. La lista visual de actividad del dashboard conserva textos de demostración y no debe interpretarse como auditoría real.
- Un envío `sending` interrumpido queda `failed` y `ambiguous` tras reinicio y no se reintenta automáticamente. Estados `delivered` y `read` no retroceden por eventos tardíos. La revisión de atención humana y mensajes nuevos antes del despacho conserva los controles de `conversations.js` y `outbox.js`. La entrega remota exactamente una vez no puede garantizarse con Graph API y JSON.

## Evaluaciones

`npm test`: 51/51. Casos nuevos: política ajena y negada, formatos de precios, stock cuantificado, estado de otro pedido, cinco catálogos sintéticos (electrónica, calzado, cosmética, muebles y servicios), corrección del número de pedido, límite persistente tras reinicio, aislamiento administrativo y envío ambiguo tras reinicio. Los catálogos sintéticos sólo viven dentro de las pruebas; no se agregaron a Horizon Fit.

En la matriz sintética de cinco rubros hubo 20 afirmaciones comerciales válidas aprobadas, 20 afirmaciones inválidas rechazadas y una pregunta inocua aprobada. Es una muestra dirigida de regresión, no un conjunto reservado. Los cuatro turnos nuevos del simulador local pasaron directamente el control de salida sin fallback: saludo, catálogo, consulta compuesta de pagos/envíos y pedido sin dato de facturación. No se consultó un pedido real ni se envió WhatsApp a un cliente.

En los 16 turnos persistidos con `outputValidation`, 13 pasaron directamente, 3 borradores fueron rechazados, 1 recuperado con catálogo y 2 recibieron fallback genérico. Los borradores históricos rechazados no se conservaron, por lo que la tasa de falsos positivos en producción **no se puede calcular**. En los cuatro turnos actuales: 4/4 pasaron directamente, 0 fallback, 0 errores técnicos. La muestra es demasiado pequeña para inferir tasas estables. Tampoco existe evaluación humana de naturalidad o precisión ni conjunto reservado de generalización.

## Rendimiento observado

Cuatro turnos sintéticos reales con OpenAI y WooCommerce, medidos después de reiniciar con la versión auditada:

| Tipo | Procesamiento backend | OpenAI | Herramientas | Tokens entrada/salida |
| --- | ---: | ---: | ---: | ---: |
| Saludo | 5658 ms | 5650 ms | 0 | 966 / 498 |
| Catálogo | 6600 ms | 5761 ms | 791 ms | 2624 / 369 |
| Pagos + envíos | 5380 ms | 5282 ms | 93 y 82 ms en paralelo | 4641 / 395 |
| Pedido sin dato de verificación | 3112 ms | 3109 ms | 0 | 976 / 253 |

El proveedor domina la latencia; la validación de salida fue 0–40 ms. En 16 turnos persistidos de varias revisiones el p50 de procesamiento fue 7598 ms; no se publica p95 con menos de 20 muestras ni p99 con menos de 100. La muestra nueva de cuatro turnos tiene p50 5380 ms según rango más cercano. No hay tiempo al primer token, costo verificado ni medición de entrega por canal. `npm run metrics` reproduce los agregados sin imprimir contenido de conversaciones. No se ajustó el modelo ni se redujeron controles con una muestra tan pequeña.

## Estado operativo y límites

Node PID 30048 arrancó después del último cambio de código y escucha en `127.0.0.1:3030` y `0.0.0.0:3031`. Salud local 200 en ambos puertos; el resumen administrativo actual devolvió gasto sin calcular y mediana de procesamiento real de 6,1 s. Antes del reinicio final, el mismo código de webhook comprobó challenge local con token actual 200, POST HMAC correcto 200, sin firma 401 y API administrativa en 3031 con 404. WooCommerce respondió `catalog_connected`. OpenAI respondió HTTP 200 con estado `completed` en una comprobación mínima y también generó los cuatro turnos del simulador.

Graph API devuelve 401/código 190 porque el Access Token de prueba venció el 30/11. `cloudflared` no está activo y el hostname del Quick Tunnel anterior no resuelve. Bajo las restricciones actuales no se regeneró el túnel, no se cambió Meta ni se tocaron credenciales. El challenge público, recepción y entrega de WhatsApp **no están verificados en esta ejecución**.

Persisten estas limitaciones: JSON permite un único escritor y no ofrece transacciones multiinstancia; el token administrativo de demostración exige mantener 3030 en loopback; el control semántico de claims es parcial; el fallback genérico se observó dos veces en borradores históricos; no hay evaluación reservada ni humana; el backend es un proceso independiente pero no un servicio Windows con reinicio automático. La lista de actividad de `public/app.js` contiene ejemplos estáticos. Ningún resultado de 51 pruebas garantiza ausencia universal de fugas o errores.

## Archivos de esta revisión y rollback

Archivos modificados: `src/agent.js`, `src/core/output-gateway.js`, `src/server.js`, `tests/assistant-quality.test.js`, `tests/control-plane.test.js`, `package.json`; creado `scripts/control-plane-metrics.js` y este informe. Los documentos previos se actualizaron sólo para reflejar resultados comprobados.

Rollback selectivo: restaurar las versiones previas de esos archivos desde una copia conocida, detener únicamente Node y reiniciarlo. Conservar `data/`, `.env`, `.env.local`, cloudflared, la asociación BSUID y la Callback URL. Git no proporciona una versión previa de `whatsapp-assistant/` porque toda la carpeta está sin seguimiento; crear un commit o snapshot revisado antes de intentar rollback mediante Git. Nunca borrar la carpeta entera para deshacer esta revisión.
