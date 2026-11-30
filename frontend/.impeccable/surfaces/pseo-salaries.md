# Surface Brief: Inteligencia Salarial, Comparativas y Mapa (`salarios/**`, `comparar/**`, `mapa-empleo`)

- **Mode:** Operate
- **Audience & Job:** Ingeniero de software investigando bandas retributivas (`P25/P50/P75`) por tecnología y ciudad o comparando dos stacks para negociar sueldo u orientar su carrera.
- **Primary Action:** Filtrar / Abrir Calculadora Salarial o ver vacantes del stack analizado.

## Direction contract
- **THESIS:** Elimina los banners infográficos morados con emojis (`📊`, `🏆`) y convierte cada ruta pSEO en una ficha estadística de alta precisión con cifras `tabular-nums` comparables al instante.
- **OWN-WORLD:** `--bg-surface` `#ffffff` con bordes `1px`, escala coroplética Cobalt Blueprint (`#1f2de6` -> `#dce0fa` -> `#ffffff` -> `#e2e5ea`), barras comparativas duales (`#1f2de6` vs `#383e4a`) y `SalaryPercentileLedger`.
- **STORY:** Muestra primero el sueldo medio y mediana (`38px` mono tabular), la distribución intercuartílica `P25–P75`, la tabla de datos completa, el análisis de mercado y las vacantes activas enlazadas.
- **FIRST VIEWPORT:** `Breadcrumbs` `13px`, ficha estadística blanca con titular `36px/500`, cifra salarial principal en `Geist Mono` y barra `P25–P75` visibles sin scroll junto a la columna derecha de acceso a calculadora.
- **FORM:** Ficha de datos 8/4 con tabla `border-collapse` y etiqueta `data-assumed` cuando la muestra en BD sea `< 3`. `seed: applied`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
