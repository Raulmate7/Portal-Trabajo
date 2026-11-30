# Surface Brief: Expediente de Oferta (`app/job/[id]/page.tsx`)

- **Mode:** Operate
- **Audience & Job:** Candidato técnico evaluando si una vacante específica encaja con su stack, modalidad y rango salarial antes de inscribirse.
- **Primary Action:** Solicitar empleo (`ApplyButton`, `48px` sticky en desktop y `nav.actionbar` fija en móvil).

## Direction contract
- **THESIS:** Sustituye la ficha sobrecargada de tarjetas anidadas por un expediente técnico escaneable que sitúa el sueldo de la oferta frente al mercado español antes de la descripción.
- **OWN-WORLD:** Libro mayor en `--bg-surface` sobre `--bg-canvas` `#eef0f3`, cabecera tipográfica sin truncar el `h1`, barra `SalaryPercentileLedger` (`P25 · P50 · P75`) y columna de lectura a `65ch`.
- **STORY:** El desarrollador verifica de un vistazo empresa, ubicación, estado (activa o aviso claro de expirada con alternativas), contexto salarial y requisitos auto-enlazados a stacks pSEO, y aplica desde el panel sticky o la barra inferior móvil.
- **FIRST VIEWPORT:** `Breadcrumbs` `13px` mono, cabecera con logo `56×56px` + `h1` `28–32px/500`, `Salary Context Bar` y arranque inmediato de la descripción en cols 1–8 junto al rail sticky cols 9–12 (`ApplyButton` 48px visible sobre el pliegue).
- **FORM:** Layout operativo 8/4 con rail sticky y barra inferior móvil `nav.actionbar` sin solapamiento (`[action-repeat]`). `seed: applied`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
