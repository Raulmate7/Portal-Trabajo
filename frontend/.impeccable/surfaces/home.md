# Surface Brief: Home (`app/page.tsx` y `app/en/page.tsx`)

- **Mode:** Persuade (Estado Portada sin query) -> Operate (Estado Filtrado con `?q=` / `?location=`)
- **Audience & Job:** Desarrolladores IT en España buscando vacantes verificadas con visibilidad salarial y empleadores evaluando dónde publicar ofertas técnicas.
- **Primary Action:** Explorar vacantes (ancla al explorador en pantalla 2) / Publicar oferta (secundario en hero).

## Direction contract
- **THESIS:** Portal Trabajo IT no es un tablón genérico envuelto en un hero oscuro morado; demuestra en el primer pantallazo cómo cruza ofertas reales activas en España con su banda salarial y percentil retributivo.
- **OWN-WORLD:** Papel técnico frío `#eef0f3`, paneles blancos `#ffffff` con bordes `1px` en `rgba(11,12,14,0.12)`, tipografía `Geist` peso `500` y `Geist Mono` tabular, acento único `#1f2de6` y barra ocre `#9a5b13` para vacantes patrocinadas.
- **STORY:** El visitante ve el conteo real de vacantes activas y un `app-frame` vivo con 3 ofertas reales y la Oferta del Día; baja a filtrar en `0ms` por stack o ciudad; consulta percentiles P25–P75; y lee guías E-E-A-T y FAQ abiertas antes del cierre inverso `#0b0c0e`.
- **FIRST VIEWPORT:** Hero Split `100svh` sobre `--bg-canvas` con texto cols 1–5 (badge tabular, `h1` 72px/500 en 3 líneas, lead 20px, 2 botones de 44px — 68 palabras) y `app-frame` HTML vivo cols 7–12 (`628×716px`, barra `/` simulada + 3 `LedgerCard` reales + 1 tarjeta flotante plana `Oferta del Día`).
- **FORM:** `hero-split` (posición 1) con `nav-split`, `footer-dark`, `close-type`, `dark-band`, `buttons: solid`, `mark: stack`. `seed: applied`.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
