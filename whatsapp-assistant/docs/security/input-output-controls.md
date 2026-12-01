# Controles de entrada y salida

## Responsabilidad y contrato

`server.js` limita a 2 MB cada cuerpo HTTP y decodifica UTF-8 estricto. `input-gateway.js` limita texto a 16 KiB, valida tipo e IDs y conserva el texto original. `output-gateway.js` limita a 4096 bytes la respuesta automática, busca secretos configurados, exige URLs exactas registradas, vincula importes ARS con productos o variaciones de WooCommerce, comprueba stock por variante cuando se menciona talle, requiere evidencia de políticas en afirmaciones reconocidas y bloquea algunas promesas sin acción ejecutada.

## Invariantes y fronteras

El texto del cliente no determina tenant ni capacidades. La respuesta inválida se reemplaza por un texto seguro antes de entrar al outbox; se registra el motivo sin contenido privado. Solo resultados vivos de Store API autorizan evidencia de precio. Una URL del mismo dominio no basta si no fue recuperada para ese turno.

## Dependencias, errores y limitaciones

La validación de hechos naturales es parcial y basada en patrones. Ahora detecta también cantidades de stock, precios en pesos y estados básicos de pedido; compara términos y polaridad de políticas publicadas. Aún no verifica todas las paráfrasis, promociones o relaciones semánticas. No hay regeneración acotada: se usa fallback. Los falsos positivos históricos no pueden clasificarse porque no se conservó el borrador rechazado. Pruebas y métricas: `tests/control-plane.test.js` y `docs/quality/control-plane-v1-audit-2026-12-01.md`.
