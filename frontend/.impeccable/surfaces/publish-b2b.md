# Surface Brief: Publicar Oferta B2B (`app/publicar-oferta/page.tsx`)

- **Mode:** Persuade (Selector de planes 0€–49€ y vista previa en vivo) -> Operate (Formulario técnico Stripe B2B)
- **Audience & Job:** Equipos de People & Talent, CTOs y consultoras IT en España publicando vacantes verificadas con transparencia salarial (Directiva UE 2023/970).
- **Primary Action:** Publicar vacante gratuita para revisión o Pagar y Destacar con Stripe (`.btn-primary`).

## Direction contract
- **THESIS:** Publicar una vacante técnica debe ofrecer transparencia inmediata sobre coste, IVA B2B, cumplimiento RGPD/EU AI Act y aspecto final real en el tablón.
- **OWN-WORLD:** Papel técnico `#eef0f3` (`--bg-canvas`), tarjetas planas `.ledger-card` en `--bg-surface`, borde `--border-featured` (`#9a5b13`) exclusivamente en planes destacados y campos `48px` con etiquetas `14px/500`.
- **STORY:** Elección del plan -> Presets rápidos salariales (`30k–40k €`, `40k–55k €`, `55k–75k €`) -> Vista previa en vivo ("Así verán tu vacante") con comparativa frente al plan básico -> Validación Turnstile + Checkout Stripe / revisión.
- **CONSTRAINTS:** Máximo 2 cajas anidadas en tarjetas de plan y vista previa; texto mínimo `13px`; cero `indigo`/`violet`/`purple`; `16px` en inputs para evitar auto-zoom iOS.
