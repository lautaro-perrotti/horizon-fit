# Modelo de amenazas

## Responsabilidad y contrato

Activos: credenciales de Meta, OpenAI y WooCommerce; datos de contactos y pedidos; permisos de envío; integridad de precios y enlaces. Entradas adversariales: webhook falso, texto del cliente, descripciones de producto, conocimiento publicado, salida del modelo y API del dashboard.

## Invariantes y fronteras

HMAC bloquea webhooks WhatsApp falsos; IDs de evento evitan reprocesamiento local; el registro de herramientas bloquea operaciones inventadas; la autorización de pedidos limita intentos; la evidencia de producto vincula precio y enlace con entidad y tenant; la revisión de salida detiene algunas promesas y afirmaciones críticas sin fuente. Un reintento administrativo exige conversación y tenant correctos.

## Dependencias, errores y limitaciones

Un documento malicioso todavía puede sesgar la redacción natural; no se promete inmunidad a prompt injection. La revisión textual no cubre todas las afirmaciones. JSON carece de control entre varios escritores. El token administrativo único, aún de demostración, impide atribución fuerte por operador; 3030 debe permanecer en loopback. Pruebas adversariales actuales: `tests/control-plane.test.js`; falta un conjunto reservado y revisión humana.
