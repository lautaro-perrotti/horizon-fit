# Presupuestos de rendimiento

## Responsabilidad y contrato

`runAgent` registra latencia total de generación; los mensajes outbound la conservan en `latencyMs`. También registra `timings.contextMs`, `providerMs`, `toolsMs`, `validationMs` y uso de tokens cuando OpenAI lo informa. Responses API permite hasta tres rondas de herramientas, con máximo seis llamadas, y reintenta fallas transitorias de acuerdo con `reliability.js`. Las lecturas de herramientas independientes de cada ronda corren en paralelo. WooCommerce y páginas informativas tienen timeouts propios. El outbox registra `notBefore`, intentos y timestamps de entrega.

## Invariantes y fronteras

La validación local no requiere otra llamada a modelo. No se omiten errores para mejorar una métrica. Una aceptación de Graph y un estado `delivered` son mediciones distintas.

## Dependencias, errores y limitaciones

Línea base histórica de `data/horizon-fit.json` al 30/11/2026: 37 respuestas automáticas con `latencyMs`, p50 de 5350 ms y p95 de 11511 ms. Mezcla versiones previas y excluye espera de envío y entrega; no es un benchmark de esta revisión ni demuestra mejora. Cuatro turnos nuevos de esta revisión midieron 3112–6600 ms de procesamiento; OpenAI ocupó 3109–5761 ms y la validación 0–40 ms. La muestra no permite p95/p99. `npm run metrics` agrega métricas persistidas sin contenido personal; el detalle y la clasificación están en `control-plane-v1-audit-2026-12-01.md`. No hay medición de tiempo al primer token ni costo verificado. Los objetivos de 3/4,5/5,5/7 segundos del encargo siguen siendo presupuestos.
