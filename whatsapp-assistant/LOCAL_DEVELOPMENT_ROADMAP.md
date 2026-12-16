# Horizon Fit Assistant — Roadmap de desarrollo local

Fecha: 14 de diciembre de 2026

Este roadmap deriva del inventario funcional actual. Está pensado para terminar todo lo que pueda validarse offline antes de volver a depender de WhatsApp, Meta, OpenAI real, WooCommerce real o infraestructura productiva.

## Estado de Fase A

Fase A implementada localmente y validada con 100/100 pruebas aprobadas:

- Playground V2, sesiones, canales simulados, escenarios, reproducción, evaluación local y comparación A/B.
- Configuración editable con baseline Horizon Fit preservado, versiones, preview y restore.
- Feedback anotable sobre respuestas y alertas internas de handoff.

No se hizo deploy ni se enviaron mensajes externos. El correo de alertas queda pendiente de un proveedor de email; mientras tanto, las alertas persistentes del dashboard cubren el flujo operativo inicial.

## Principios

- No modificar producción para validar una hipótesis local.
- Cada mejora debe tener fixture, prueba automatizada o evidencia browser local.
- Mantener separados identidad, canal, proveedor, evidencia, estado de entrega y atención humana.
- No convertir datos demo en datos comerciales reales.
- No usar excepciones por producto o frase; corregir reglas generales y agregar regresiones.
- Toda integración externa debe tener contrato mockeable y prueba de error.

## Orden recomendado

| Prioridad | Iniciativa | Impacto | Dependencias | Riesgo | Validación offline | Definición de terminado |
|---|---|---:|---|---:|---|---|
| P0 | E2E local del ciclo completo | Muy alto | Simulator, agent, store, outbox, dashboard | Bajo | Sí | Mensaje atraviesa ingestión, debounce, agente, tools, evidencia, respuesta, outbox y UI sin duplicar |
| P0 | Estado limpio y fixtures versionados | Muy alto | store.js, tests | Bajo | Sí | Cada suite usa estado aislado; datos demo no contaminan escenarios; reset reproducible |
| P0 | Matriz de control WhatsApp | Muy alto | config, conversations, allowlist | Bajo | Sí | Tests de autoreply/controlled/allowlist y rechazo de no autorizados |
| P0 | Contrato offline WhatsApp | Muy alto | whatsapp.js, meta.js, adapters | Medio | Sí | Payloads firmados cubren challenge, texto, status, duplicado, phone, BSUID, mismatch y firma inválida |
| P0 | Outbox y recuperación de reinicio | Muy alto | outbox, reliability, store | Medio | Sí | Tres intentos, backoff, error permanente, crash, retry manual e idempotencia |
| P0 | Pruebas browser dashboard | Alto | Servidor local y navegador | Bajo | Sí | Login, inbox, conversación, manual, handoff, reactivar, error y SSE reconectado |
| P0 | Pruebas browser widget | Alto | widget y webchat adapter | Bajo | Sí | Origin permitido/denegado, sesión, respuesta, lead y rate limit |
| P1 | Congelar contrato catálogo | Muy alto | Woo mapping y fixtures | Bajo | Sí | Snapshot reproduce categorías, variantes, stock, precio, talle, color y URL pública |
| P1 | Recomendaciones y comparación | Alto | Intent, catalog response, context | Bajo | Sí | Dataset de filtros, preferencias, cambio de tema y comparación con evidencia |
| P1 | Catálogo stale y fallos de fuente | Alto | Woo, evidence, output gateway | Bajo | Sí | Distingue actual, snapshot y desconocido; nunca afirma stock/precio vencido |
| P1 | Pedidos y privacidad | Muy alto | Woo REST, order policy | Medio | Sí | Fixtures cubren autorización, denegación, tracking, shipping y minimización |
| P1 | Políticas y knowledge canónico | Alto | store, knowledge API, output gateway | Bajo | Sí | Contenido versionado; tests detectan frases obsoletas/contradicciones |
| P1 | Operadores, roles y handoff | Alto | auth, actions, UI | Medio | Sí | Admin y operador con permisos distintos; pausa humana prevalece sobre error técnico; auditoría |
| P1 | Observabilidad local | Alto | overview, outbox, reliability | Bajo | Sí | Turno registra latencia, proveedor, tools, evidencia, fallback, error y entrega; logs redacted |
| P1 | Calidad conversacional | Alto | agent, style, evaluations | Bajo | Sí | Consultas naturales, cambios de tema, tono, emojis acotados y cierre no mecánico |
| P1 | Media y mensajes no textuales | Medio | input gateway, adapters, UI | Medio | Sí con fixtures | Imagen/audio/documento/sticker tienen comportamiento explícito y no se silencian |
| P1 | Contratos Instagram/Messenger | Medio | Meta adapters | Bajo | Sí | Challenge, HMAC, normalización, dedupe y envío mock |
| P2 | Prueba contractual OpenAI real | Alto | API key y fetch | Medio | Parcial | Mock primero; luego prueba real controlada de latencia, costo, tools y fallback |
| P2 | Prueba WooCommerce real | Muy alto | URL y keys | Medio | No completamente | Catálogo, variantes, stock y pedido real verificados sin mutaciones |
| P2 | Validación Meta controlada | Muy alto | Token, secret, subscription, webhook | Alto | No | Challenge, POST, envío, statuses y destinatario autorizado verificados |
| P2 | Persistencia productiva | Muy alto | PostgreSQL/Redis | Alto | Parcial | Migraciones, lock, backup, restore, idempotencia multi-proceso y retención |
| P2 | Backend permanente | Muy alto | Host/runtime, dominio, TLS | Alto | No | Process manager, logs, health, SSE, HTTPS, rollback y reinicio |
| P3 | Instagram/Messenger reales | Medio | Cuentas y permisos Meta | Alto | No | Cada canal autenticado/probado de forma independiente |
| P3 | Analítica comercial avanzada | Medio | Eventos confiables y storage | Medio | Sí para modelo | Ventas, conversión, tools, tiempos y errores por periodo, tenant y origen |

## P0 — cerrar el núcleo offline

### E2E local

Usar simulator para probar:

1. Ingesta de mensaje.
2. Debounce y flush.
3. Router y agente.
4. Tools.
5. Evidencia y contexto.
6. Outbox.
7. Estado simulado.
8. Consulta de conversación por API.
9. Visualización en dashboard.

Cubrir al menos producto, talle, pedido y derivación humana.

### Fixtures aislados

El store tiene seed demo y normalización automática. El siguiente paso debe ser un factory de estado por prueba, no un reset global. El fixture mínimo necesita:

- productos padre y variaciones;
- stock disponible, agotado y desconocido;
- precio vigente y desactualizado;
- knowledge publicado/no publicado;
- pedido autorizado/no autorizado;
- conversación assistant/human/error;
- outbox pending/sent/delivered/read/retry/failed.

### Contrato WhatsApp sin red

Usar cuerpos JSON locales y HMAC con secret de prueba. Validar:

- challenge correcto e incorrecto;
- firma correcta, ausente, truncada y raw body modificado;
- phone_number_id y WABA coincidentes/no coincidentes;
- messages.from, from_user_id, contacts.wa_id y contacts.user_id;
- teléfono normalizado y BSUID preservado;
- sent, delivered, read y failed fuera de orden;
- duplicado por message ID;
- payload solo status;
- payload de media sin texto.

Esto no reemplaza Meta, pero evita regresiones de parsing, seguridad e identidad antes del webhook real.

### Outbox y recuperación

Agregar pruebas de proceso interrumpido, error ambiguo, retry manual, respuesta superseded por handoff y múltiples procesos intentando entregar el mismo messageId. El criterio es que ninguna respuesta quede duplicada y que un fallo técnico no cambie por sí solo humanState.

### Dashboard y widget

Con navegador local probar login/logout, expiración, inbox, búsqueda, filtros, detalle, manual, handoff, takeover, reactivación, retry, notas, tags, asignación, SSE reconectado, móvil, CORS y rate limit.

## P1 — producto comercial y operación local

### Catálogo

Congelar un snapshot anonimizado de la tienda. Separar pruebas de descubrimiento de categoría, color/talle/precio, disponibilidad, selección, links públicos, producto excluido y cambio de tema.

Criterio de terminado: ninguna respuesta cita URL de API, media interna, precio sin evidencia o variante no disponible en fixture.

### Pedidos

Completar matriz de autorización. Conocer un número de pedido no debe alcanzar sin el segundo dato comercial definido. Minimizar nombre, dirección, teléfono y tracking. No probar mutaciones: la integración auditada es read-only.

### Políticas y knowledge

Convertir pagos, cambios, devoluciones, envíos y retiro en entradas versionadas. Agregar una prueba que falle si el seed contiene una frase vieja o contradice la fuente aprobada. Separar “lo que sabe el bot” de “lo que calcula el checkout”.

### Operadores

El código actual expone un operador fijo en /api/operators. Antes de ofrecer acceso a terceros, implementar roles reales o mantener el panel limitado a un único administrador. Probar que la pausa humana prevalezca sobre retries y errores técnicos.

### Calidad conversacional

Expandir el dataset con typos, mensajes cortos, referencias a “lo de antes”, cambios bruscos de producto a pedido, preferencias de calce, consultas de envío, pedido de persona, fuera de alcance y varios turnos. Medir comprensión, evidencia, brevedad, tono, follow-up y ausencia de invención.

### Media

Definir explícitamente qué ocurre con imagen, audio, documento y sticker. Si no se pueden procesar, responder con un fallback honesto o derivar; nunca descartarlos silenciosamente. Probar los contratos con fixtures antes de habilitar canales reales.

### Observabilidad

Un turno debe poder reconstruirse con message ID, conversation ID, proveedor, tools, evidencia, latencia, regeneraciones, fallback, outbox y estado de entrega, sin registrar tokens, App Secret, datos innecesarios ni bodies sensibles.

## P2 — dependencias externas

Estas tareas no pueden declararse terminadas solo con código local:

1. OpenAI: provider real, modelo, tools, timeout, costo y latencia.
2. WooCommerce: Store API/REST, permisos, stock y pedido.
3. Meta/WhatsApp: token, app secret, WABA, Phone ID, suscripción, payload, Graph send y statuses.
4. Infraestructura: dominio, TLS, proxy, listener 3031, dashboard privado, logs y rollback.
5. Instagram/Messenger: cuentas, permisos, callbacks y ventanas.
6. Persistencia: migración cuando haya más de un proceso u operador concurrente.

Ejecutar cada validación externa después de que su contrato offline esté verde.

## Riesgos y controles

| Riesgo | Señal | Control local | Control externo pendiente |
|---|---|---|---|
| Respuesta duplicada | Dos outbox para un inbound | message ID, idempotencia y crash tests | Lock distribuido |
| Cliente no autorizado recibe respuesta | flags/allowlist ambiguos | Matriz de configuración | Meta staging controlado |
| Precio/stock inventado | Evidencia ausente/vencida | output gateway + fixtures | Sincronización de catálogo |
| Pedido expuesto | Email/teléfono no coincidente | order-policy tests | Auditoría Woo real |
| Dashboard abierto | Legacy token o proxy incorrecto | Auth/browser tests | TLS, WAF, secret store |
| Mensajes perdidos | Crash, SSE caído, webhook repetido | Outbox/recovery tests | Process manager y DB durable |
| Contexto viejo | Cambio de tema/restart | TTL/focus fixtures | Observabilidad y feedback real |
| Adapter preparado pero no operativo | configured_not_checked | Contract tests | Permisos/subscription reales |
| Datos demo mezclados | Seed visible como conversación | Clean-state test | Bootstrap productivo |

## Criterio de salida del desarrollo local

Antes de volver a probar producción deberían estar verdes:

- suite automatizada existente sin regresiones;
- E2E simulator y webchat;
- contrato WhatsApp firmado offline;
- matriz de flags/controlled mode;
- catálogo con fixture versionado;
- pedidos con autorización negativa;
- outbox/recovery/idempotencia;
- pruebas browser dashboard/widget;
- logs sin secretos;
- evaluación comercial con consultas no preparadas;
- documentación de variables y operación.

Después conviene validar externamente, en este orden: OpenAI/Woo read-only, Meta challenge/POST, envío controlado, entrega/status y recién luego habilitación general. La ausencia de una prueba productiva no justifica reescribir el núcleo que ya puede validarse offline.

