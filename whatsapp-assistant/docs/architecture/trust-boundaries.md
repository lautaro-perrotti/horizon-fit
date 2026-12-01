# Fronteras de confianza

## Responsabilidad y contrato

La red entrega bytes no confiables. El webhook de WhatsApp comprueba HMAC sobre el cuerpo original; el gateway interpreta texto e ID después. El simulador tiene origen interno y no se declara webhook autenticado. Productos, páginas, historial y argumentos del modelo son datos no confiables como instrucciones. El dashboard exige token administrativo y su puerto no se publica por el servidor webhook.

## Invariantes y fronteras

El tenant se fija desde configuración y adaptador. Las credenciales no se incluyen en el prompt ni en la evidencia. Las herramientas se autorizan en backend. El destino de WhatsApp se resuelve con la asociación verificada, separada del BSUID observado. La configuración de personalidad no modifica estas reglas.

## Dependencias, errores y limitaciones

El panel administrativo escucha solo en `127.0.0.1:3030`. Su token actual todavía es el valor de demostración y se almacena en `localStorage`; esto no equivale a sesiones y roles de producción. No exponer ni reenviar 3030 hasta reemplazar esa autenticación. El widget web permanece deshabilitado salvo activación explícita y exige Origin permitido; Origin por sí solo no autentica a una persona. Pruebas: `tests/core.test.js` y `tests/control-plane.test.js`; comprobar el bind con `netstat`.
