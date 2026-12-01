# Recuperación ante fallos

## Responsabilidad y contrato

`conversations.js` conserva inbound y recupera turnos pendientes al reiniciar. `outbox.js` persiste respuestas, reintenta errores clasificados como seguros y deja fallos ambiguos para revisión. El dashboard permite reintento manual limitado a la conversación y tenant. Una falla técnica no activa por sí sola atención humana.

## Invariantes y fronteras

No reintentar automáticamente un envío que podría haber sido aceptado por Graph. No enviar una respuesta automática pendiente después de toma humana. El destino autorizado de prueba de WhatsApp permanece separado de la identidad entrante. No se cambia Meta, Cloudflare ni credenciales mediante recuperación.

## Dependencias, errores y limitaciones

La persistencia en archivo JSON permite recuperar un único escritor, no garantiza transacciones multiinstancia. Un reintento manual exige comprobar antes el estado remoto cuando el resultado fue ambiguo. Rollback del código: restaurar los módulos de esta revisión y reiniciar solamente Node; conservar `data/`, `.env.local`, Meta y cloudflared. Pruebas: outbox y BSUID en `tests/core.test.js`; alcance de reintento en `tests/control-plane.test.js`.

## Estado observado el 30/11/2026

Los puertos 3030 y 3031 respondieron 200 después de reiniciar Node. El challenge público respondió 200 y un POST firmado sin mensajes fue aceptado. WooCommerce informó `catalog_connected`. La comprobación de Graph devolvió 401/código 190 porque el Access Token de prueba venció; recepción y HMAC funcionan, pero el envío de WhatsApp requiere un token vigente. Esta revisión no cambió credenciales ni envió mensajes a clientes.

## Estado observado el 01/12/2026

Al iniciar esta revisión no había listener en 3030/3031 ni proceso cloudflared. Se inició únicamente Node como proceso independiente de la terminal de Codex; ambos puertos volvieron a responder. El challenge local, HMAC firmado y aislamiento del dashboard pasaron las comprobaciones. El backend fuera del sandbox obtuvo de Graph HTTP 401/código 190 por Access Token vencido. El hostname del Quick Tunnel anterior ya no resolvió. No reintentar envíos de outbox con un token vencido. Después de disponer de un token vigente y una URL pública activa, volver a verificar Graph, challenge público, webhook, recepción y estados delivered/read antes de declarar WhatsApp operativo.

Tras la auditoría del control plane se reinició sólo Node con el código actualizado (PID observado 29384). Se repitieron challenge local 200, HMAC firmado 200, sin firma 401, API en 3031 404, WooCommerce conectado y Graph 401/código 190. Una prueba aislada confirmó que un envío interrumpido permanece ambiguo y no se reenvía automáticamente al recuperar el proceso. La URL anterior del Quick Tunnel devolvió `ENOTFOUND`; no se inició cloudflared ni se cambió Meta. Los pasos y límites completos están en `../quality/control-plane-v1-audit-2026-12-01.md`.

El último reinicio de Node fue tras eliminar cifras fijas del resumen administrativo: PID observado 30048, puertos 3030/3031 con HTTP 200 y `src/server.js` modificado antes del inicio del proceso. Cloudflared siguió detenido.
