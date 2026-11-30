# Surface Brief: Contenido Editorial, Guías, Glosario y Entrevistas (`blog/**`, `noticias/**`, `glosario/**`, `entrevistas/**`, `convertirse-en/**`, `orientacion-profesional`, `informe-mercado-it`, `certificaciones/**`, `recursos/**`)

- **Mode:** Read
- **Audience & Job:** Desarrollador o estudiante técnico leyendo guías de carrera, entrevistas, glosario o informes de mercado IT con máxima legibilidad y cero fatiga visual.
- **Primary Action:** Leer el documento técnico de principio a fin, navegar por la tabla de contenidos (`TOC`) y acceder a vacantes o calculadoras salariales relacionadas.

## Direction contract
- **THESIS:** Elimina cabeceras oscuras moradas, tarjetas flotantes con sombras pesadas y anchos de lectura desbocados; convierte cada artículo en una hoja documental limpia de `65ch` sobre fondo `--bg-canvas` con rail TOC sticky.
- **OWN-WORLD:** Hoja `--bg-surface` (`#ffffff`) con borde `1px solid var(--border-subtle)`, barra de progreso de `2px` en `--accent-primary` (`transform: scaleX()`), código/preguntas técnicas en `--bg-subtle` con `Geist Mono` `14px` y publicidad integrada como `Native Technical Ledger Card` con barra lateral `--status-amber`.
- **STORY:** Breadcrumbs -> Etiqueta `Geist Mono` `13px/500` -> `h1` `40px–48px/500` -> `AuthorBox` con fecha ISO y RSS -> Columna `.measure` (`65ch`, `17px/1.7`) -> Artículos relacionados y `Native Ledger Ad`.
- **FIRST VIEWPORT:** Barra de progreso superior, rail izquierdo TOC sticky (`top: 96px`), masthead editorial completo y primer párrafo de lectura visibles sin scroll.
- **FORM:** Grid `3/9` o `4/8` sobre `.wrap` con `.measure` estricto de `65ch`, contraste `>14:1` (`--text-primary` sobre `--bg-surface`) y texto mínimo `13px`. `seed: applied`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
