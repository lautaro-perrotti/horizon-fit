# Horizon Fit Assistant — Inventario funcional

Fecha de auditoría: 14 de diciembre de 2026 (America/Buenos_Aires)

## Alcance y método

Auditoría de solo lectura sobre el código actual de whatsapp-assistant, no solo el README. Se revisaron src, public, tests, scripts, ops, docs, configuración de Vercel, rutas HTTP, adapters de canales, persistencia, agente, herramientas, integraciones, seguridad, outbox, realtime y dashboard.

No se hicieron llamadas a Meta, WhatsApp, OpenAI, WooCommerce, producción ni a ningún servicio externo. No se iniciaron servicios, no se tocaron credenciales, no se modificó la base de datos ni se hizo deploy. El único cambio de esta auditoría son este archivo y LOCAL_DEVELOPMENT_ROADMAP.md.

La última ejecución observada de la suite terminó con 98 pruebas aprobadas y 0 fallas. Eso demuestra cobertura de comportamiento local; no demuestra que las credenciales, webhooks, permisos, DNS, OpenAI o WooCommerce estén operativos.

## Criterio de estados

- Implementada: existe el flujo y hay evidencia local suficiente.
- Parcial: existe el flujo principal, pero depende de validación externa, tiene límites o carece de cobertura importante.
- Preparada: existe adapter, contrato o configuración, pero no es una capacidad operativa completa.
- Rota: hay evidencia reproducible de falla en la configuración actual.
- Pendiente: no existe una implementación funcional suficiente.

## Resumen ejecutivo

### Implementado en local

- Servidor Node con dashboard en 3030 y listener aislado de webhooks en 3031.
- Persistencia JSON atómica local, normalización/migraciones y estado por tenant.
- Agente con proveedor mock y camino OpenAI Responses API con tools/function calling.
- Debounce, batching, memoria conversacional y recuperación de agentes pendientes.
- Router comercial, aliases de categorías, recomendaciones, comparación, talles, colores, stock, precios y links públicos.
- Herramientas de catálogo, conocimiento, información comercial, pagos, consulta privada de pedidos y handoff.
- Evidencia y gateway de salida para bloquear URLs internas, precios sin respaldo y afirmaciones no autorizadas.
- WooCommerce Store API para catálogo público y REST autenticada para consulta privada de pedidos.
- Outbox persistente, idempotencia, estados de entrega, clasificación de errores y reintentos.
- WhatsApp Cloud API: challenge, HMAC sobre raw body, recepción, deduplicación, statuses, texto/templates, typing y soporte phone/BSUID.
- Widget Webchat, rate limiting, allowlist de orígenes y bandeja unificada.
- Adapters de Instagram y Messenger con webhook, firma, normalización y envío textual.
- Dashboard con inbox, filtros, realtime SSE, handoff, operador, notas, tags, leads, conocimiento, settings, playground y diagnósticos.
- Autenticación por sesión con usuario/contraseña y compatibilidad legacy por token.

### No puede considerarse terminado

- WhatsApp productivo y cualquier canal Meta no fueron validados contra sus APIs en esta auditoría.
- OpenAI real requiere OPENAI_API_KEY y prueba externa; el mock sí puede probarse localmente.
- WooCommerce real requiere URL y credenciales; el catálogo local puede estar desactualizado.
- El almacenamiento es un archivo JSON local, no PostgreSQL ni un store distribuido.
- Vercel no contiene el backend Node: vercel.json sirve el frontend y reenvía /api al backend de https://whatsapp.horizonfit.com.ar.
- No hay roles reales por operador: /api/operators devuelve un operador administrativo fijo de Horizon Fit.
- Instagram y Messenger tienen adapters, pero no configuración ni verificación real.
- No hay motor propio de tarifas de envío; las tarifas son conocimiento/política salvo que el checkout externo las calcule.
- Media/audio/documentos y procesamiento multimodal no están demostrados como flujo completo.
- No hay PostgreSQL, Redis, colas distribuidas, observabilidad externa ni backups automáticos en este proyecto.

## Rutas HTTP reales

El router está en src/server.js. Las rutas /api requieren autenticación; los webhooks usan verificaciones propias del canal.

| Método | Ruta | Finalidad | Estado |
|---|---|---|---|
| GET | /health | Health básico en ambos listeners | Implementada local |
| GET | /webhooks/whatsapp | Challenge de Meta | Implementada; requiere Verify Token |
| POST | /webhooks/whatsapp | HMAC, parseo y eventos WhatsApp | Implementada; requiere App Secret y Meta para continuar |
| GET/POST | /webhooks/instagram | Challenge y eventos Instagram | Preparada/parcial |
| GET/POST | /webhooks/messenger | Challenge y eventos Messenger | Preparada/parcial |
| OPTIONS/POST | /webhooks/webchat | CORS, rate limit, ingestión y respuesta del widget | Implementada local |
| GET | /api/auth/session | Estado de sesión y modo auth | Implementada |
| POST | /api/auth/login | Login por usuario/contraseña | Implementada |
| POST | /api/auth/logout | Borrar sesión | Implementada |
| GET | /api/bootstrap | Tenant, settings y overview inicial | Implementada |
| GET | /api/overview | Métricas del dashboard | Implementada local |
| GET | /api/channels | Catálogo y diagnóstico de adapters | Implementada |
| GET | /api/events | SSE para realtime | Implementada local |
| GET | /api/whatsapp/status | Estado enmascarado de Meta/WhatsApp | Implementada |
| POST | /api/whatsapp/test | Diagnóstico Graph de phone, WABA, números, suscripción y token | Implementada; llama Graph al ejecutarse |
| GET | /api/conversations | Lista, búsqueda, filtro y errores de entrega | Implementada |
| GET/POST | /api/conversations/:id | Detalle, handoff, takeover, reactivate, retry, asignación, tags, notas y envío manual | Implementada; operador fijo |
| GET | /api/conversations/:id/notes | Notas internas | Implementada |
| GET/POST | /api/products | Store API y productos locales del dashboard | Implementada/parcial |
| GET/POST | /api/knowledge | Leer/publicar conocimiento | Implementada |
| GET | /api/leads | Leads del tenant | Implementada |
| GET/PUT | /api/settings | Identidad, personalidad, instrucciones, horario, handoff y typing | Implementada |
| GET/POST | /api/simulator/outbox, /api/simulator/messages | Pruebas sin WhatsApp | Implementada local |
| GET | /api/search | Buscar productos y conocimiento | Implementada/parcial |
| GET/POST | /api/woocommerce/status, /api/woocommerce/test | Diagnóstico de WooCommerce | Implementada; requiere credenciales para conexión |
| POST | /api/channels/:id | Test, enable y disable de adapter | Implementada; guarda en JSON |

## Matriz funcional

| Funcionalidad | Finalidad y evidencia | Estado | UI/backend | Dependencias | Pruebas y límites | Offline | Falta |
|---|---|---|---|---|---|---|---|
| Runtime/config | src/config.js carga process.env > .env.local > .env; server.js publica startup report y health | Implementada local | Sí | Variables de entorno | Tests indirectos; no todas las combinaciones | Sí | Evitar side effect de generar .env.local cuando falta Verify Token; formalizar por ambiente |
| Persistencia | src/store.js guarda tenants, settings, contactos, conversaciones, mensajes, productos, knowledge, leads, events, outbox, audit y evidence mediante JSON atómico | Implementada local/no productiva | Sí | Filesystem | Core/control-plane; sin concurrencia multi-proceso | Sí | PostgreSQL/store durable, locks, migraciones, backups, retención |
| Tenant isolation | tenantId en store, server, conversations y tool-policy | Implementada en rutas principales | Sí | Ninguna | Tests parciales | Sí | Matriz exhaustiva multi-tenant para todos los adapters |
| Mock AI | agent.js y simulator permiten QA sin API externa | Implementada | Sí | Ninguna | Quality/commercial/control-plane | Sí | Fixtures deterministas y más dataset |
| OpenAI real | agent.js usa Responses API y tools cuando AI_PROVIDER=openai | Parcial | Sí, si se configura | OPENAI_API_KEY, modelo y red | provider-recovery es local; no prueba cuenta real | Sí con fetch mock | Validar modelo real, costo, timeout, tools, fallback y latencia |
| Fallback proveedor | agent.js/reliability.js clasifican y recuperan fallos | Parcial | Indirecta | Proveedor externo | Recovery simulado | Sí | Medir cuándo el fallback es correcto y validar modelos |
| Scope guard | agent.js:isLikelyOutOfScope y composeOutOfScopeReply | Implementada | Sí | Ninguna | Quality/core | Sí | Reducir falsos positivos con evaluación mayor |
| Router comercial | commercial-intent.js identifica búsqueda, recomendación, comparación, talle, color, stock, precio, pedido y políticas | Implementada con límites | Sí | Woo/knowledge para resolver | Dialog/regressions/evaluations | Sí | Métricas por intención y casos ambiguos |
| Memoria/contexto | conversations.js y context-builder.js agrupan, guardan historial, foco de productos, TTL y cambio de tema | Implementada local | Sí | JSON local | Core/control-plane | Sí | Expiración, concurrencia, restart y cambio de tema exhaustivos |
| Tools/policy | tool-policy.js define 6 tools, schemas, riesgo, autorización y fail-closed | Implementada | Inspector de Playground y agent | Woo/knowledge para algunas tools | Core/quality | Sí | Schemas adversariales, argumentos extra y multi-tenant |
| Evidencia/output | evidence.js y output-gateway.js asocian facts, TTL y bloquean URLs, precios, stock, políticas y acciones sin respaldo | Implementada con límites heurísticos | Indirecta | Fuente de cada tool | Core/quality/regressions | Sí | Validación estructurada y más ataques adversariales |
| Catálogo | woocommerce.js busca padres/variaciones publicados y filtra categorías, disponibilidad y pendientes | Parcial | Sí: products/search/tools | Store API, WC_STORE_URL, manifest opcional | Commercial tests; no live | Sí con snapshot | Fixture versionado y sincronización real |
| Categorías/sinónimos | commercial-intent.js y correcciones de taxonomía normalizan calza/legging/malla/short/falda/top/conjunto | Implementada | Sí | Catálogo para confirmar | Regressions/evaluations | Sí | Taxonomía administrable y alerta de cambios |
| Recomendación/comparación | catalog-response.js, context-builder.js y agent.js aplican filtros y contexto | Parcial | Sí | Catálogo/evidencia | Dialog/regressions; no ranking explícito | Sí | Ranking definido, explicación y casos ambiguos |
| Variantes/talles/colores | Woo mapping, output gateway y product-size-links comprueban variantes y links por talle | Implementada en código | Sí | Store API/variations, public URL | product-size-links; no navegación real | Sí con fixtures | Validar datos y URLs del storefront actual |
| Stock/precio | Woo y evidence/output evitan afirmar datos sin respaldo | Parcial por fuente | Sí | Store API/cache | Grounding local; no live | Sí | Política de stale data y timestamp |
| URLs públicas | normalizePublicProductUrl/isVerifiedStorefrontProductUrl bloquean API/media | Implementada | Sí | PUBLIC_STORE_URL/PUBLIC_PRODUCT_PATH | Size links/quality | Sí | Smoke test de links y productos retirados |
| Pedidos/tracking | findWooCommerceOrders + order-policy consulta solo con order ID y email/teléfono | Parcial/read-only | Tool y agent; no vista específica | WC REST y consumer key/secret | Policy local; no pedido live | Sí con fixtures | Casos negativos, minimización y tracking/Transter |
| Mutaciones Woo | No hay crear/cancelar/cambiar pedido | Pendiente | No | Woo write credentials | Sin tests | Sí para contratos | Diseñar autorización/idempotencia/aprobación antes de implementar |
| Envíos/tarifas | Knowledge/policy informa checkout; no carrier rate engine propio | Parcial | Sí por knowledge | Políticas o fuente externa | Policy tests; no carrier live | Sí | Conectar tarifa si el producto lo requiere y distinguir cotización |
| Políticas | store.js seed/normalization y store-information contienen pagos, transferencias, cambios, devoluciones y presencia | Implementada local, susceptible a stale | Base de conocimiento y agent | Fuente aprobada del negocio | Quality/core | Sí | Fuente canónica/versionada y revisión |
| Knowledge | server.js /api/knowledge y agent searchKnowledge | Implementada local | Sí | JSON | Control-plane/quality | Sí | Edición/versionado, permisos y publicación |
| Leads | agent captura, store persiste, /api/leads lista y UI exporta CSV | Implementada local | Sí | Ninguna/CSV | Quality/control-plane | Sí | Consentimiento, merge formal, export seguro, CRM |
| Handoff | agent/conversations/tool-policy derivan por pedido explícito o falta de respaldo | Implementada | Sí | Ninguna | Quality/control-plane | Sí | SLA, notificación y cola de operadores |
| Operadores | Actions toggle, handoff, takeover, reactivate, assign, notes y tags | Parcial | Sí | Ninguna | Auth/control-plane | Sí | Usuarios/roles/presencia; hoy operador fijo |
| Respuesta manual | server crea mensaje/outbox y adapter lo entrega | Implementada local | Sí | Canal externo para entrega | Control-plane/recovery | Sí con simulator | Concurrencia con agente y permisos |
| WhatsApp recepción | channels/whatsapp, whatsapp.js, meta.js, identifiers y conversations implementan challenge, HMAC, payload, dedupe, statuses y phone/BSUID | Parcial: no validado real en esta auditoría | Endpoint y dashboard | App Secret, Verify Token, Phone ID, WABA, Graph token | HMAC/challenge/core; no Meta live | Sí con payload firmado | Contratos v27, mismatch IDs, phone/BSUID y prueba Meta controlada |
| WhatsApp envío/typing | meta.js envía text/template/typing, outbox reintenta y statuses actualizan | Parcial | Manual/agent/outbox | Access token, Phone ID, Graph y destinatario | Recovery/outbox; no real | Sí con fetch mock | Graph real, ventana, templates y errores |
| WhatsApp controlado | config/conversations respetan AUTOREPLY, CONTROLLED_MODE y allowlist; ops documenta gate | Implementada en código | Diagnóstico; no edición completa | Meta y allowlist | Control-plane/core | Sí | Matriz de flags y prueba no autorizado |
| Instagram | instagram.js: challenge, HMAC, normalización, ingest y envío textual | Preparada/parcial | Canales/inbox | Token/account/verify/permissions | Sin suite específica suficiente | Sí con mocks | Configurar y validar cuenta, webhook, permisos, media |
| Messenger | messenger.js equivalente para Page | Preparada/parcial | Canales/inbox | Page token/ID/verify/permissions | Sin suite específica suficiente | Sí con mocks | Configurar Page, webhook y permisos |
| Webchat | widget + webchat adapter: session, leadData, CORS, rate limit, ingest y respuesta | Implementada local | Sí | Origin allowlist | Debe ampliar browser tests | Sí | Smoke browser, errores y sesión |
| Dashboard overview | server overview calcula activos, recibidos, leads, pending human, errores, delivery, latencia y tools | Implementada local | Sí | JSON | Control-plane; no series históricas | Sí | Periodos, datos demo y métricas persistentes |
| Inbox | conversation API + public/app.js lista, busca, filtra, muestra mensajes/errores y acciones | Implementada local | Sí | Ninguna | Control-plane; no browser completo | Sí | Paginación, reconexión, estados vacíos y pruebas browser |
| Realtime | realtime.js + /api/events + EventSource | Implementada local | Sí | Conexión persistente | realtime test básico | Sí | Proxy/Vercel, reconexión, múltiples pestañas, eventos perdidos |
| Playground | /api/simulator/messages y UI ejecutan el agente sin salida real | Implementada local | Sí | Ninguna | Quality suite | Sí | Inspector más completo |
| Auth dashboard | auth.js: scrypt, cookie HMAC, TTL, login rate limit y legacy token | Parcial | Sí | ADMIN_*, AUTH_SESSION_SECRET | auth.test; no RBAC/CSRF | Sí | Desactivar legacy en producción, CSRF/origin, roles, auditoría |
| Seguridad webhook | parseBody limita 2 MB; HMAC raw body; challenge; logs redacted | Implementada local | No UI | App Secret/Verify Token | Core/control-plane | Sí | Replay policy, encoding, payload size/error tests |
| Outbox/idempotencia | outbox persistente, in-flight set, estados, retry máximo 3, safe retry y recuperación | Implementada local | Sí | Canal externo | provider-recovery/control-plane | Sí | Lock distribuido y multi-proceso |
| Métricas | Meta/Woo diagnostics, overview, typing metrics y scripts | Parcial | Sí | Meta/Woo para checks | Indirecta | Sí para cálculo | Export, alertas, retención y redacción central |
| Tests | Suite quality, auth, commercial, core, control-plane, recovery, realtime, evaluations | Implementada local | No | Node >=20 | Última ejecución observada 98/98 | Sí | HTTP/browser, media, canales reales, Woo real |
| Vercel/deploy | vercel.json sirve public y reenvía /api a https://whatsapp.horizonfit.com.ar | Preparada, no verificada | Frontend sí, backend no incluido | Vercel + backend externo | Sin deploy en auditoría | Sí con backend simulado | Confirmar proyecto, variables, SSE, webhook, logs y rollback |

## Dependencias y credenciales

| Área | Variables | Uso | Sustituto local |
|---|---|---|---|
| Dashboard | PORT, ADMIN_*, AUTH_SESSION_SECRET | Servidor y sesión | Sí |
| WhatsApp | META_APP_ID, META_APP_SECRET, WHATSAPP_ACCESS_TOKEN, Phone ID, WABA ID, Verify Token, Graph version | Challenge, HMAC, recepción y Graph | Sí para HMAC/payload; no entrega real |
| OpenAI | AI_PROVIDER, OPENAI_API_KEY, OPENAI_MODEL | Generación | Mock/fetch contract |
| Woo catálogo | WC_STORE_URL, PUBLIC_STORE_URL, PUBLIC_PRODUCT_PATH | Store API y links | Manifest/fixtures |
| Woo privado | WC_CONSUMER_KEY, WC_CONSUMER_SECRET | Pedido/tracking | Fixtures |
| Instagram | INSTAGRAM_ACCESS_TOKEN, ACCOUNT_ID, VERIFY_TOKEN, Graph version | API/webhook | Payload/fetch mock |
| Messenger | PAGE_ACCESS_TOKEN, PAGE_ID, VERIFY_TOKEN, Graph version | API/webhook | Payload/fetch mock |
| Webchat | WEBCHAT_ALLOWED_ORIGINS, rate limit | CORS/protección | Sí |
| Storage | data/horizon-fit.json | Estado | Sí, sin concurrencia de producción |

## Pruebas existentes y límites

Archivos de prueba encontrados: assistant-quality, auth, commercial-dialog, commercial-regressions, control-plane, core, product-size-links, provider-recovery, realtime y las dos evaluaciones en tests/evaluations.

La cobertura actual es mayormente unitaria e integración local con fixtures. No demuestra:

- POST real de Meta, firma real, suscripción o Graph exitoso;
- OpenAI real, costo, latencia y variación de respuestas;
- WooCommerce real, stock cambiante, permisos o pedidos reales;
- navegación browser completa;
- carga/concurrencia multi-proceso;
- PostgreSQL, Redis, PM2/systemd, Nginx, Vercel;
- Instagram/Messenger reales;
- media, audio, documentos, OCR o transcripción.

## Lo que puede terminarse completamente offline

1. E2E Simulator → agente → tools → evidencia → output → outbox → dashboard.
2. E2E Webchat → agente → respuesta y lead.
3. Payloads WhatsApp firmados: challenge, HMAC, dedupe, phone/BSUID, statuses e inválidos.
4. Matriz de AUTOREPLY_ENABLED, CONTROLLED_MODE y allowlist.
5. Regresiones de catálogo con snapshot fijo.
6. Consulta privada de pedidos con fixtures positivos/negativos.
7. Outbox: retry, error permanente, crash y no duplicación.
8. Dashboard: auth, inbox, operador, SSE y errores.
9. Calidad: contexto, cambio de tema, tono, handoff y límites.
10. Contratos Instagram/Messenger con payloads mock.
11. Secret scanning y logs redacted.
12. Pruebas browser del dashboard y widget.

## Conclusión

El núcleo conversacional tiene una base funcional amplia y evidencia local sólida. La brecha principal está en integraciones externas, persistencia productiva, operación 24/7 y cobertura browser/contractual. No hay evidencia suficiente en esta auditoría para afirmar que WhatsApp productivo, Vercel, OpenAI real o WooCommerce real estén funcionando ahora.

## Actualización posterior de Fase A

Después de esta auditoría se implementó localmente la primera fase solicitada:

- Playground V2 con sesiones, clientes simulados, selección de canal simulado, escenarios guardados, reproducción, evaluación local y comparación A/B.
- Vista previa de respuestas usando el mismo agente y configuración sin enviar mensajes externos.
- Perfil configurable de personalidad, tono, formalidad, extensión, emojis, vocabulario, ambigüedad, recomendaciones, fuera de contexto, handoff, errores y contexto de marca.
- La personalidad aprobada existente de Horizon Fit quedó registrada como baseline activo y no fue reemplazada.
- Versiones de configuración de prueba, activación y restauración.
- Feedback persistente sobre mensajes del asistente con nota y corrección sugerida.
- Alertas internas persistentes cuando el cliente pide atención humana, visibles en Overview y marcables como atendidas.
- La suite local pasó de 98 a 100 pruebas aprobadas.

El envío de correo no se activó porque no existe un proveedor SMTP/email configurado; la alerta interna es el comportamiento seguro disponible en esta etapa.

