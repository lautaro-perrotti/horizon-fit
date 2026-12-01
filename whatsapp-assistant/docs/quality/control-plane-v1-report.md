# Control plane V1: implementación y verificación

La auditoría de continuación del 01/12/2026, con 51/51 pruebas y métricas actuales, está en [control-plane-v1-audit-2026-12-01.md](control-plane-v1-audit-2026-12-01.md). Los 45/45 de este documento son el corte anterior.

Fecha: 30/11/2026, America/Buenos_Aires.

## Estado inicial

30/30 pruebas. WhatsApp, BSUID, HMAC, outbox, reintentos y WooCommerce ya estaban implementados. Hallazgos: reintento manual sin alcance de conversación; herramientas con esquemas estrictos para el modelo pero sin validación posterior suficiente; respuestas automáticas con comprobación limitada de URLs; consultas de pedidos sin límite persistente; estados `read` podían retroceder ante eventos tardíos; dashboard escuchaba en todas las interfaces con token de demostración.

## Implementación

- Gateway de entrada canónico y validación de tamaño, texto, canal e ID.
- Registro y política de seis herramientas con validación de argumentos y tenant confiable.
- Evidencia por tenant, entidad, campo, fuente y vigencia; persiste hasta su vencimiento.
- Gateway de salida para secretos, URL exacta, precio de producto o variante, stock de variante, afirmaciones reconocidas de política y promesas sin acción.
- Recuperación con catálogo verificado cuando un borrador comercial no supera el control.
- Límite persistente de intentos de pedido y autorización temporal ligada a conversación.
- Reintento del dashboard limitado a conversación y tenant; configuración editable con campos permitidos.
- Orden monotónico de estados de entrega y panel limitado a `127.0.0.1:3030`.
- `traceId` y `turnId` persistidos junto al mensaje y outbox; última pregunta comunicada y colecciones referenciables de productos.

## Pruebas y observaciones

`npm test`: 45/45. Una prueba de proceso aislado recorrió entrada, coordinación, mock, salida, persistencia y duplicado sin enviar al exterior. Un POST público firmado y vacío fue aceptado; una firma inválida devolvió 401. Challenge público 200; `/api/overview` público 404. Backend 3030/3031 respondió 200; WooCommerce informó `catalog_connected`.

En el simulador local, OpenAI y WooCommerce produjeron una respuesta aprobada con dos calzas, precios y enlaces de la tienda (7831 ms), una de pagos sustentada por la página publicada (7170 ms) y una solicitud de dato faltante para un pedido sintético (5949 ms). Una respuesta comercial inválida fue bloqueada y recuperada con tres productos verificados. En seguimiento multitur­no, el primer intento sugirió una variante blanca tras una consulta por negras; se corrigió limitando una respuesta breve a las opciones mostradas. Una nueva prueba devolvió la Calza Heaven black en talle M (8191 ms). No se envió ningún mensaje a un cliente real. La instrumentación granular nueva aún requiere una muestra posterior al reinicio final.

Línea base histórica de 37 respuestas: p50 5350 ms, p95 11511 ms de procesamiento del agente; mezcla versiones y no incluye entrega. Las tres pruebas sintéticas anteriores son una muestra insuficiente para estimar un nuevo p95.

## Bloqueos y límites

Graph API respondió 401/código 190: el Access Token de prueba expiró el 30/11/2026. La recepción pública funciona, pero esta revisión no pudo verificar un envío real nuevo. No se modificaron credenciales, Meta, Cloudflare ni DNS. El dashboard mantiene un token de demostración; 3030 debe seguir en loopback hasta implementar autenticación real. La persistencia JSON permite un solo escritor. La validación semántica de afirmaciones comerciales sigue parcial; faltan conjunto reservado, evaluación humana, métricas por etapa y prueba de WhatsApp con token vigente.

## Fuentes y rollback

Contratos externos verificados contra [OpenAI Function Calling](https://developers.openai.com/api/docs/guides/function-calling), [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [WooCommerce REST API](https://developer.woocommerce.com/docs/apis/rest-api/) y [OWASP API Security](https://owasp.org/API-Security/).

Rollback: revertir únicamente `src/core/*` nuevos y las conexiones en `agent.js`, `server.js`, `outbox.js`, `meta.js`, `store.js`, `whatsapp.js`, `channels/webchat.js`; restaurar la versión previa de Node y reiniciarla. Conservar `data/`, `.env`, `.env.local`, cloudflared y la Callback URL. Al revertir, también se pierden los controles de autorización y salida de esta revisión.

## Revalidación operativa: 01/12/2026

- Suite automatizada: 45/45 aprobadas. Son pruebas de regresión y seguridad puntuales; no constituyen una medición de calidad humana ni cubren todas las categorías adversariales del encargo.
- Node se inició como proceso independiente de Windows. `127.0.0.1:3030/health` y `127.0.0.1:3031/health` respondieron 200. El dashboard sigue limitado a loopback; 3031 sólo ofrece el webhook.
- Challenge local con el Verify Token existente: HTTP 200 y texto exacto. POST vacío firmado con el App Secret existente: HTTP 200. POST sin firma: HTTP 401. `/api/overview` en 3031: HTTP 404. No se envió un mensaje de prueba a ningún cliente.
- WooCommerce: `catalog_connected`, con consultas de pedidos configuradas. Esta prueba comprueba conexión, no autoriza ni ejecuta una consulta de pedido real.
- Graph API, desde el proceso real de Node fuera del sandbox: HTTP 401, código 190. Meta informa que el Access Token de prueba expiró el 30/11/2026 a las 12:00 PST. Un intento anterior dentro del sandbox dio `EACCES`; ese resultado no se usó para diagnosticar la conexión real.
- El Quick Tunnel previo no está activo: no se observó proceso `cloudflared` y su hostname anterior devolvió `ENOTFOUND`. No se creó otra URL, ni se modificaron Cloudflare, Meta o credenciales. Por eso hoy no hay recepción pública ni envío de WhatsApp verificados.
- Limitaciones todavía abiertas: token vigente y endpoint público estable para prueba real; muestra reservada de generalización; evaluación humana de naturalidad y precisión; cobertura adversarial más amplia; métrica de latencia posterior a la instrumentación. La persistencia JSON requiere un solo escritor y el token administrativo sigue siendo de demostración.
