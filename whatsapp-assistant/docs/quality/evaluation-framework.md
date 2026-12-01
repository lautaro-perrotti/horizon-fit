# Evaluación

## Responsabilidad y contrato

`npm test` ejecuta pruebas de regresión de estilo, WooCommerce, memoria, HMAC, BSUID, reintentos, control de entrada, herramientas, evidencia, pedidos y salida. Los tests no envían mensajes reales ni consultan pedidos de clientes. Los fixtures de `control-plane.test.js` incluyen un tenant y un producto sintético ajeno a Horizon Fit.

## Invariantes y fronteras

Una prueba verde significa que el caso automatizado pasó, no certificación de seguridad ni naturalidad. Cualquier caso reservado usado para corregir un fallo deberá migrarse a regresión. Las métricas humanas requieren evaluadores y un conjunto independiente.

## Dependencias, errores y limitaciones

No existe todavía conjunto reservado de generalización, muestra de evaluación humana ni benchmark externo. La cobertura de afirmaciones semánticas y carreras de múltiples procesos sigue parcial. Resultado actual: 51/51 tests locales, incluida una matriz sintética de cinco rubros y turnos completos en proceso aislado; repetir después de cada cambio. Las frecuencias observadas y sus límites están en `control-plane-v1-audit-2026-12-01.md`. Pruebas: `tests/*.test.js`.
