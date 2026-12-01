# Política de acceso a pedidos

## Responsabilidad y contrato

`orderCredentials` extrae número y correo o teléfono del texto inbound. La herramienta `get_customer_order` ignora argumentos de identidad generados por el modelo, limita intentos de forma persistente y consulta `orders/{id}` con WooCommerce REST API. `findWooCommerceOrders` compara datos de facturación antes de devolver número, estado y campos mínimos de envío. `order-policy.js` guarda intentos por tenant, contacto y conversación (5 en 15 minutos), además de un máximo de 100 por tenant.

## Invariantes y fronteras

Una consulta fallida no revela si existe el pedido. Una autorización se ata a tenant, contacto, conversación y pedido, vence a los 15 minutos y se reemplaza al verificar otro pedido. No se exponen direcciones, datos de pago ni objetos completos de WooCommerce al modelo. No hay cambios, cancelaciones ni reembolsos automáticos.

## Dependencias, errores y limitaciones

Número más correo/teléfono es una verificación de posesión débil, no autenticación fuerte. La información expuesta se mantiene mínima; gestiones sensibles requieren operador. La extracción utiliza el número de pedido corregido más reciente. JSON persiste los límites tras reinicio de un proceso, confirmado con una conversación nueva del mismo contacto, pero no asegura concurrencia multiproceso. Pruebas: `tests/control-plane.test.js` y extracción en `tests/assistant-quality.test.js`.
