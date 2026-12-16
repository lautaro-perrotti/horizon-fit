# Horizon Assistant — Production readiness

Fecha: 15 de diciembre de 2026  
Estado: revisión local; no se hizo deploy ni se llamó a servicios de producción.

## Resultado ejecutivo

**RELEASE READY: NO para producción general.**  
**LOCAL REVIEW READY: YES.**  
**REAL WHATSAPP VERIFIED IN THIS REVIEW: NO.**

El núcleo y el dashboard pueden continuar desarrollándose en local. La aplicación no debe declararse lista para tráfico real únicamente por tener la suite en verde: la persistencia actual es un archivo JSON local y la revisión de esta etapa utilizó `AI_PROVIDER=mock`.

## Evidencia local

- `npm test`: **140/140** pruebas aprobadas.
- Playwright: **42/42** capturas generadas.
- 14 vistas comprobadas en desktop, tablet y mobile.
- Consola del navegador: **0 errores**.
- Solicitudes fallidas durante el recorrido: **0**.
- Overflow horizontal a 390 px: **0/14** después de corregir Tareas.
- Dashboard local: `http://localhost:3358/`.
- Webhook local aislado: `http://127.0.0.1:3359/webhooks/whatsapp`.
- Galería de evidencia: `output/design-review/index.html`.

## Arquitectura verificada

| Área | Estado local | Evidencia / limitación |
| --- | --- | --- |
| Dashboard autenticado | Operativo | Credentials auth en la instancia de revisión; no se expusieron secretos |
| Bandeja omnicanal | Operativa | Conversaciones filtrables por canal, estado, operador y etiquetas |
| SSE/realtime | Implementado | `src/realtime.js` y reconexión en `public/app.js`; falta probar detrás del proxy productivo |
| Motor conversacional | Operativo local | Memoria, router, herramientas, validación, personalidad y fallback cubiertos por tests |
| WooCommerce | Fixture/local | Sync e integridad local; no se llamó al WooCommerce productivo |
| Envíos | Fixture/local | Reglas y cotización local; la tarifa final sigue siendo responsabilidad de WooCommerce |
| Transter | Aislado | E2E fail-closed previo; no se generaron operaciones reales |
| WhatsApp Cloud API | Preparado | Requiere token, Phone Number ID, WABA, HMAC y suscripción válidos en el entorno de despliegue |
| Instagram/Messenger/Webchat | Adapters preparados | No se consideran canales operativos en esta fase |
| Persistencia | Archivo JSON | `src/store.js` escribe `data/horizon-fit.json`; no es una base multiinstancia de producción |
| Outbox/idempotencia | Implementado | Cubierto por pruebas de reintento, entrega e idempotencia |
| Seguridad del dashboard | Implementada | Sesiones firmadas y credentials auth cubiertos por pruebas; falta verificar proxy, cookies y rate limits productivos |

## Bloqueos concretos para producción

1. Migrar la persistencia operativa desde `data/horizon-fit.json` a PostgreSQL o un almacenamiento transaccional administrado.
2. Ejecutar el backend como servicio persistente, con reinicio automático, logs rotados y health checks.
3. Configurar una URL HTTPS estable para el webhook y confirmar que el proxy preserve el body crudo para HMAC.
4. Cargar secretos mediante el proveedor de hosting/secret manager, nunca en Git ni en la galería.
5. Validar en el entorno desplegado Graph API, WABA, Phone Number ID, suscripción, HMAC, recepción, envío y estados delivered/read.
6. Probar SSE o su alternativa detrás del reverse proxy, incluyendo timeouts y reconexión.
7. Configurar backups y restauración de conversaciones, CRM, outbox y auditoría.
8. Definir monitoreo de errores de IA, WooCommerce, Graph API, outbox y autenticación.
9. Ejecutar una prueba controlada con el número autorizado antes de abrir respuestas a clientes generales.

## Configuración local de revisión

La instancia utilizada para esta revisión se levantó de forma aislada con:

```text
PORT=3358
WHATSAPP_WEBHOOK_PORT=3359
AI_PROVIDER=mock
ADMIN_USERNAME=visual-review
ADMIN_PASSWORD=local-review-only
ALLOW_LEGACY_ADMIN_TOKEN=false
```

Estos valores son exclusivamente locales y no deben reutilizarse en producción. El webhook local no fue expuesto públicamente.

## Criterio de activación futura

Antes de habilitar tráfico real, el despliegue debe demostrar, en el mismo entorno que recibirá clientes:

- challenge HTTP 200 con el Verify Token correcto;
- rechazo HMAC de un body alterado;
- recepción de un mensaje real y una única conversación persistida;
- respuesta entregada mediante Graph API al destinatario correcto;
- evento `delivered` y, cuando corresponda, `read`;
- conversación visible en la bandeja sin depender de refresco manual;
- reintento idempotente ante una falla transitoria;
- dashboard protegido sin exponer el puerto del webhook como panel administrativo;
- backup/restauración comprobados.

Hasta completar esa lista, la conclusión correcta es mantener el modo controlado y las respuestas automáticas generales desactivadas.
