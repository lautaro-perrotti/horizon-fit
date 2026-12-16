# Auditoría de privacidad para Meta App Review

Fecha de verificación: 16 de diciembre de 2026.

## Resultado

Se actualizó la fuente de las páginas legales en:

- `backend/wordpress/wp-content/plugins/horizon-fit-commerce/includes/info-pages-settings.php`
- Página pública: https://horizonfit.com.ar/privacidad/
- Instrucciones de eliminación: https://horizonfit.com.ar/eliminacion-de-datos/

La política identifica a Leandro Diego Abud como persona humana que opera comercialmente bajo la marca Horizon Fit, sin inventar sociedad, CUIT o domicilio. Describe compras, WooCommerce, atención omnicanal, OpenAI, Meta, conservación, seguridad, cookies, transferencias, derechos y el procedimiento manual de eliminación.

## Estado efectivo observado

- WhatsApp Business: configurado en el backend de producción.
- Instagram Direct: configurado en el backend de producción.
- Facebook Messenger: no configurado en el backend de producción; la política lo condiciona a una habilitación futura.
- Webchat: adaptador disponible y con origen permitido en producción.
- IA: proveedor OpenAI configurado.
- Persistencia: las conversaciones y eventos se conservan en el almacenamiento operativo del asistente para contexto, atención, deduplicación, auditoría y métricas.
- Eliminación: no existe borrado automático desde el chat; la página pública documenta una solicitud manual con verificación de identidad y excepciones legales/operativas.

## Evidencia de publicación

- `https://horizonfit.com.ar/privacidad/` respondió HTTP 200 y mostró el texto nuevo después de recargar la página.
- `https://horizonfit.com.ar/eliminacion-de-datos/` respondió HTTP 200 y mostró el procedimiento nuevo.
- El endpoint público de datos de WordPress contiene la política actualizada con responsable, canales, IA y retención.
- No se observaron errores de consola al renderizar las dos páginas en producción.
- Se respaldaron el archivo remoto, el cache de páginas y la opción `hf_info_pages` antes de publicar, en `/root/horizon-fit/backups/privacy-20261216-193322`.

## Pendientes de revisión humana

- Confirmar que la identificación del responsable y el correo publicados sean los definitivos para la presentación legal.
- Confirmar que los proveedores mencionados sigan coincidiendo con la operación comercial activa.
- Revisar en Meta App Dashboard que la política y la URL de eliminación guardadas sean exactamente las URLs públicas anteriores. No se solicitó revisión ni se modificaron permisos.

La publicación no implica aprobación de Meta ni reemplaza la revisión legal profesional.
