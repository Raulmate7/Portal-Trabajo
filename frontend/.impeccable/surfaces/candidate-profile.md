# Surface Brief: Mi Perfil de Candidato (`app/mi-perfil/page.tsx`)

- **Mode:** Operate (Panel autenticado de preferencias, candidaturas guardadas y seguridad)
- **Audience & Job:** Desarrolladores e ingenieros IT en España gestionando alertas técnicas (`AND`/`OR`), historial de vacantes guardadas, sesiones activas y suscripción Candidato Premium.
- **Primary Action:** Guardar preferencias (`.btn-primary` en `ProfileAlertFilters.tsx`) y gestionar facturación Stripe.

## Direction contract
- **THESIS:** El área privada debe reflejar control inmediato sin fricción ni pérdida accidental de cambios de stack/frecuencia.
- **OWN-WORLD:** Tarjetas `.ui-card` con bordes `1px` `--border-subtle`, chips de stack `min-h-[44px]` en `Geist Mono`, insignias tabulares `--status-emerald` y avisos de estado accesibles (`role="status"` / `role="alert"`).
- **STORY:** Resumen de cuenta y verificación -> Banner de guía inicial o facturación `past_due` -> Preferencias de correo y nombre con guardado por `Enter` -> Selector booleano (`OR`/`AND`) con previsualización en vivo de vacantes y aviso de cambios sin guardar.
- **CONSTRAINTS:** Máximo 2 niveles de borde; controles `>= 44px` de alto; `aria-busy` en envíos asíncronos; cero colores fuera de la paleta cobalto/esmeralda/ámbar.
