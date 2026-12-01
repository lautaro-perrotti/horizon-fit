# Contratos de herramientas

## Responsabilidad y contrato

`src/core/tool-policy.js` registra seis herramientas: `search_products`, `search_knowledge_base`, `get_business_information`, `get_payment_methods`, `get_customer_order`, `request_human_handoff`. Cada entrada declara nombre, versión, descripción, esquema de entrada, forma esperada de salida, capacidad, riesgo, fuente, timeout nominal, política de reintentos, autenticación y tipo de operación. `modelTools` publica esquemas estrictos a Responses API; `authorizeToolCall` valida nuevamente la llamada real y `validateToolResult` rechaza resultados malformados. Las lecturas independientes de una misma ronda se ejecutan en paralelo tras validar todas las llamadas.

## Invariantes y fronteras

No se ejecutan herramientas desconocidas, URLs arbitrarias ni código del modelo. Tenant, conversación y contacto provienen del backend. `get_customer_order` ignora credenciales propuestas por el modelo y extrae solamente datos escritos por el cliente. La solicitud de handoff no ejecuta operaciones externas.

## Dependencias, errores y limitaciones

El timeout nominal del registro todavía no gobierna cada implementación; WooCommerce y OpenAI usan sus propios límites. La validación de salida comprueba forma y campos mínimos, aún sin esquema detallado de cada campo ni permisos por operador. Una violación de esquema bloquea el turno y activa la respuesta técnica segura. Pruebas: `tests/control-plane.test.js` y `tests/assistant-quality.test.js`.
