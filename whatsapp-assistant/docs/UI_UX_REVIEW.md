# Horizon Assistant — Revisión visual y UX/UI local

Fecha de revisión: 15 de diciembre de 2026  
Entorno: local, `http://localhost:3358/`  
Alcance: dashboard del Assistant OS. No se tocó producción, Meta, WooCommerce real ni ningún webhook externo.

## Evidencia ejecutada

- 14 vistas recorridas mediante Playwright.
- 3 tamaños por vista: desktop `1440×900`, tablet `1024×900`, mobile `390×844`.
- 42 capturas generadas en `output/design-review/`.
- Galería navegable: `output/design-review/index.html`.
- Reporte técnico: `output/design-review/report.json`.
- Errores de consola: `0`.
- Solicitudes HTTP fallidas durante el recorrido: `0`.
- Overflow horizontal a 390 px: `0/14` vistas después de la corrección responsive.
- Suite funcional existente: `140/140` aprobadas.

## Vistas revisadas

| Vista | Qué se verificó | Estado |
| --- | --- | --- |
| Overview | KPIs, alertas, operación comercial, actividad reciente y gráfico | Operativa; los KPIs y la actividad usan datos persistidos, sin porcentajes ficticios |
| Conversaciones | Filtros, lista, detalle, mensajes, herramientas, composer y acciones humanas | Operativa; en mobile lista y detalle se apilan verticalmente |
| Clientes | Búsqueda, ficha, identidades por canal, timeline y conversaciones | Operativa |
| Base de conocimiento | Entradas, publicación y estado de la fuente | Operativa local |
| Catálogo semántico | Búsqueda, filtros, revisión de atributos, sinónimos y exportación | Operativa local |
| Operación comercial | Sync Woo local, integridad, envíos y workflows A–G | Operativa con fixtures; no prueba Woo real |
| Leads | Lista, filtros y actualización de estado/asignación | Operativa |
| Oportunidades | Pipeline, filtros, detalle y acciones comerciales | Operativa |
| Tareas | Pendientes, filtro y completar/reabrir | Operativa; tabla con scroll horizontal contenido en mobile |
| Automatizaciones | Reglas, plantillas, ejecuciones y jobs | Operativa local |
| Playground | Sesiones simuladas, escenarios, evaluación e inspector | Operativa sin envíos externos |
| Canal WhatsApp | Diagnóstico y estado del adapter | Depende de credenciales/Graph reales; no se llamó a producción |
| Canales | Estado y capacidades por adapter | Operativa como control plane; Instagram/Messenger siguen preparados |
| Configuración | Perfil, personalidad, preview, A/B y restauración | Operativa local; credenciales fuera del panel |

## Correcciones aplicadas en Fase H

1. El login legado ya no depende de `window.prompt()`: usa un formulario accesible dentro de la interfaz, compatible con teclado y automatización.
2. El Overview dejó de mostrar variaciones inventadas (`+12,4%`, etc.). Las etiquetas ahora describen el origen real de cada métrica.
3. La actividad reciente del Overview se construye desde conversaciones persistidas, no desde nombres y eventos hardcodeados.
4. El gráfico del Overview usa `activityByDay` calculado por backend. Si no existen mensajes en los últimos siete días, muestra un estado vacío honesto.
5. Se agregó enlace de salto al contenido, `aria-live` para toasts y estados `:focus-visible` para controles principales.
6. Las tablas amplias se contienen dentro de un scroll horizontal local en mobile, sin ampliar el viewport ni romper el layout.
7. Las métricas compactas dejan de posicionar su leyenda en absoluto en mobile, evitando superposición de textos.

## Sistema visual observado

La base actual es coherente y no requiere un rediseño masivo para continuar: superficies claras, sidebar oscura, verde lima como acción primaria, tipografía compacta y estados suaves para operación. La recomendación es consolidar los patrones existentes antes de sumar más módulos:

- Mantener una sola jerarquía de `surface`, `surface-header`, `metric`, `tag`, `button` y `empty-state`.
- Mantener mensajes de interfaz breves y operativos.
- Usar `lime` solo para acciones primarias o estados positivos; reservar `orange` para atención y errores.
- Evitar sumar mosaicos de KPIs a nuevas vistas si una tabla o un resumen textual comunica mejor.

## Accesibilidad y estados

Hay estados vacíos explícitos en Overview, actividad, tareas y fuentes. La navegación usa botones reales y la autenticación muestra errores en un elemento con `role="alert"`. Se incorporaron foco visible y salto al contenido.

Pendientes de una pasada posterior, no bloqueantes para esta revisión:

- Añadir textos accesibles específicos a iconos puramente decorativos.
- Incorporar estados de carga visibles para las consultas largas del dashboard, en lugar de depender solo del refresco posterior.
- Revisar navegación por teclado de la bandeja cuando se agreguen más acciones contextuales.
- Añadir un estado visual específico para desconexión/reconexión de SSE, aunque el cliente ya reintenta.

## Conclusión UX/UI

La interfaz es navegable y responsive en local, con evidencia automatizada y sin errores del recorrido. No recomiendo otra reingeniería visual ahora. El siguiente paso de producto debería ser validar con usuarios reales las decisiones de la bandeja, sobre todo la densidad de Conversaciones, la ficha de Cliente y la operación comercial, antes de agregar más módulos.
