# Cloudflare Named Tunnel permanente

El Quick Tunnel actual es temporal y su hostname cambia al reiniciarse. Para producción usar un Named Tunnel con un hostname DNS estable que exponga únicamente `localhost:3031`.

## Preparación manual, sin tocar el Quick Tunnel actual

1. En Cloudflare Zero Trust, agregar la zona DNS que controla el cliente y crear un **Named Tunnel**.
2. Ejecutar `cloudflared tunnel login` en la máquina que alojará el backend.
3. Crear el túnel y guardar su UUID:

```powershell
cloudflared tunnel create horizon-fit-webhook
cloudflared tunnel route dns horizon-fit-webhook webhook.example.com
```

4. Copiar `config.yml.example` como `config.yml`, reemplazar el UUID, usuario de Windows y hostname estable.
5. Validar la configuración:

```powershell
cloudflared tunnel ingress validate
cloudflared tunnel run horizon-fit-webhook
```

6. Mantener el dashboard en `3030` sin ninguna regla de ingress. Solo el webhook `3031` debe ser público.
7. Confirmar que `https://webhook.example.com/health` no expone el dashboard y configurar en Meta:

```text
https://webhook.example.com/webhooks/whatsapp
```

8. Cuando el Named Tunnel esté probado, reemplazar la Callback URL en Meta una sola vez. No revocar el Quick Tunnel hasta confirmar el primer evento real.

## Servicio de Windows

Después de validar manualmente el túnel, instalarlo como servicio con la cuenta que posee el archivo de credenciales:

```powershell
cloudflared service install
```

Configurar el reinicio automático del servicio desde Windows Services. El archivo de credenciales del túnel no debe entrar en Git ni en el dashboard.

## Criterio de aceptación

- DNS estable resuelve al túnel.
- `/webhooks/whatsapp` responde challenge y POST HMAC.
- `/` no entrega el dashboard.
- El backend puede reiniciarse sin cambiar la Callback URL.
- Meta entrega un evento `messages` y el dashboard registra la conversación.
