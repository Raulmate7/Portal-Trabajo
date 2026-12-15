# Auditoría 03 — Monetización B2B, Stripe y Productos (`portalempleoit.com`)

- **Modo:** `AUDIT ONLY` (solo lectura de código; sin modificaciones sobre código fuente, migraciones ni configuración)
- **Entorno objetivo:** `ecosierraserver` (`cloudflared` → `nginx` → `PM2` Next.js 15 en `127.0.0.1:3000` ↔ MySQL 8 + Redis 7 + `portal-agents.service`)
- **Alcance auditado:** 41 archivos de checkout Stripe, webhooks, planes, libro contable (`payments_ledger`), sesiones de reclutador, informes PDF/CSV/JSON, páginas comerciales B2B/B2C, afiliados y componentes publicitarios.
- **Línea base anti-duplicados:** Verificada contra `B2B-001`..`B2B-036` en [TASKS_PROGRESO.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md#L38-L163). No se repiten hallazgos ya resueltos; únicamente se documentan brechas residuales demostradas con archivo y líneas exactas.

---

## Resumen Ejecutivo

La plataforma ya cuenta con la base de seguridad y contabilidad crítica (Stripe Checkout como pasarela principal, verificación de firmas de webhook, `payments_ledger` sin PII, `stripe_processed_events` atómico y portal de autocancelación B2C). Sin embargo, la auditoría integral detecta **50 oportunidades concretas de alto retorno**:

1. **Bugs activos post-remediación (`P0`):** desajuste `jobId` vs `job_id` en `/api/checkout/verify`; página `/publicidad?success=true` sin verificación real contra Stripe; webhook de Stripe incapaz de extender `featured_expires_at` en renovaciones de ofertas activas; ausencia de renovación en 1 clic por `job_id` desde `/empresa-dashboard`; y fugas de filas huérfanas en `sponsored_jobs` / `newsletter_sponsors`.
2. **Conversión y ARPU B2B/B2C:** habilitar Apple Pay / Google Pay / Link / SEPA, `allow_promotion_codes`, packs multi-vacante con créditos (`recruiter_credits`), suscripción autoservicio para banners de marca (79 €/mes), plan anual de Candidato Premium (39,90 €/año) y descarga visible de CSV/JSON en `/informe-mercado-it`.
3. **Autoservicio y Retención:** métricas diarias por vacante, pausa/cierre y clonado de ofertas, descarga de facturas Stripe PDF, vista previa en vivo, validación inline UE 2023/970 y panel de liquidación para afiliados B2B.
4. **Rendimiento, Datos y UX Publicitaria:** cachear los 19–27 cálculos SQL por descarga PDF de informes, corregir el desbordamiento de `728px` en `AdBanner` leaderboard, ocultar `StickyMobileAd` cuando AdSense está inactivo, unificar helpers de afiliados en `AffiliateCourseCard` y `AmazonBooksWidget`, y habilitar patrocinio display directo sin ad-blockers.

---

## Tabla Resumen del Módulo

| Métrica | Distribución verificada |
|---|---|
| **Total de mejoras** | **50** (`M03-001` .. `M03-050`) |
| **Por Prioridad** | `P0`: **4** · `P1`: **27** · `P2`: **15** · `P3`: **4** |
| **Por Esfuerzo** | `XS (<1h)`: **15** · `S (1-3h)`: **28** · `M (0.5-1d)`: **6** · `L (2-3d)`: **1** · `XL`: **0** |
| **Por Tipo** | `Nueva Feature`: **16** · `Bug/Regresión`: **11** · `Optimización`: **9** · `UX Polish`: **7** · `Hardening`: **4** · `Refactor`: **3** |

---

## Catálogo de Mejoras (`M03-001` .. `M03-050`)

### [M03-001] Corregir lectura de `metadata.jobId` vs `job_id` en `/api/checkout/verify` y enlazar a la oferta activa tras el pago
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/verify/route.ts#L25-L33), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L243-L251), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L88-L93)
- **Situación actual (Evidencia verificada):** En `/api/checkout/route.ts#L245`, la sesión Stripe guarda `metadata: { type: 'sponsored_job', jobId: String(jobId), ... }` (camelCase `jobId`). Sin embargo, `/api/checkout/verify/route.ts#L30` lee `session.metadata?.job_id || null` (snake_case), devolviendo siempre `jobId: null`. Adicionalmente, `PublishForm.tsx#L88-L93` solo lee `d?.paid` e ignora `jobId`/`plan`, impidiendo mostrar al reclutador un enlace directo a su vacante publicada en `/publicar-oferta?success=true` (`PublishForm.tsx#L267-L274`).
- **Propuesta de implementación:**
  1. En `frontend/app/api/checkout/verify/route.ts`, leer `session.metadata?.jobId || session.metadata?.job_id || null` y consultar en MySQL (`jobs`) el `slug` real (`getJobSlug`) únicamente cuando `paid === true` y `is_active === TRUE`.
  2. Devolver `{ paid, status, plan, jobId, jobSlug }` en la respuesta JSON con `Cache-Control: private, no-store`.
  3. En `PublishForm.tsx#L267-L274`, renderizar un botón primario `"Ver mi oferta publicada →"` apuntando a `/job/${jobSlug}` cuando exista.
  ```ts
  const resolvedJobId = session.metadata?.jobId || session.metadata?.job_id || null;
  ```
- **KPI / Resultado esperado:** 100% de respuestas consistentes en `/api/checkout/verify` y aumento de la tasa de visita inmediata a `/empresa-dashboard` y verificación visual de la oferta (+25% satisfacción post-compra B2B).

---

### [M03-002] Verificar el pago real en Stripe en `/publicidad?success=true` e incluir `session_id` en `/api/checkout/newsletter`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L114-L115), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L10-L14), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L190-L197)
- **Situación actual (Evidencia verificada):** Como brecha residual de `B2B-022`, `/api/checkout/newsletter/route.ts#L114` define `success_url: ${BASE_URL}/publicidad?success=true&sponsor_id=${sponsorId}` sin incluir `&session_id={CHECKOUT_SESSION_ID}`. Por su parte, `publicidad/page.tsx#L190-L197` muestra `"✓ Reserva de patrocinio confirmada"` basándose únicamente en `searchParams.get('success') === 'true'`, sin comprobar contra Stripe ni BD si el cobro se completó realmente.
- **Propuesta de implementación:**
  1. Añadir `&session_id={CHECKOUT_SESSION_ID}` en `frontend/app/api/checkout/newsletter/route.ts#L114`.
  2. Crear endpoint `GET /api/checkout/newsletter/verify?session_id=cs_...` (rate-limited con `checkoutLimiter` y `Cache-Control: private, no-store`) que verifique `session.payment_status === 'paid'` y `session.metadata?.type === 'newsletter_sponsor'`.
  3. Actualizar `publicidad/page.tsx#L190-L197` para mostrar estado `"Verificando..."`, `"Confirmado"` o `"Pago pendiente"` igual que `PublishForm.tsx#L80-L101`.
- **KPI / Resultado esperado:** Cero falsos positivos visuales en reservas de patrocinio de newsletter y trazabilidad 1:1 con Stripe.

---

### [M03-003] Soportar extensión y renovación de ofertas ya destacadas (`is_featured = TRUE`) en el webhook de Stripe
- **Prioridad:** `P0` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L388-L414), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L450-L454), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L557-L580)
- **Situación actual (Evidencia verificada):** En `webhooks/stripe/route.ts#L388-L396`, si la oferta ya tenía `is_featured = TRUE`, el webhook registra `"Omitiendo recálculo de días"` y no actualiza `featured_expires_at` ni `plan`. Esto bloquea cualquier renovación anticipada o upgrade de plan (p. ej. pasar de `destacado_basico` a `destacado_pro` o extender otros 15/30 días una vacante aún destacada): Stripe cobraría el importe pero la fecha de expiración permanecería intacta.
- **Propuesta de implementación:**
  1. Leer `const isRenewal = session.metadata?.renewal === 'true'` y comprobar en `jobs` / `sponsored_jobs` que `session.id` no se haya aplicado ya anteriormente (idempotencia por `stripe_session_id` distinto).
  2. Si `isRenewal` o la sesión es nueva sobre una vacante existente, ejecutar:
     ```sql
     UPDATE jobs
     SET is_active = TRUE,
         is_featured = TRUE,
         moderation_status = 'auto_paid',
         featured_expires_at = DATE_ADD(GREATEST(COALESCE(featured_expires_at, NOW()), NOW()), ${intervalClause}),
         plan = $2
     WHERE id = $1
     ```
  3. Invalidar cachés (`revalidateTag('jobs:list')`, `revalidatePath('/')`) también en renovaciones y registrar una nueva fila/historial en `sponsored_jobs`.
- **KPI / Resultado esperado:** Desbloquea ingresos recurrentes B2B por renovación anticipada y upgrades de plan sin duplicar URLs SEO.

---

### [M03-004] Limpiar `sponsored_jobs` ante fallo de Stripe en `/api/checkout` y validar fiscalidad antes del `INSERT` en `/api/checkout/newsletter`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L158-L176), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L253-L266), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L53-L86)
- **Situación actual (Evidencia verificada):** En `/api/checkout/route.ts#L253-L266`, cuando `stripe.checkout.sessions.create` lanza una excepción, el bloque `catch` solo elimina la fila de `jobs` (`L257`) pero deja intacta la fila recién insertada en `sponsored_jobs` (`status = 'pendiente'`, `L159-L176`). De forma análoga, `/api/checkout/newsletter/route.ts#L57-L86` inserta en `newsletter_sponsors` antes de validar la presencia de `STRIPE_B2B_TAX_RATE_ID` / `STRIPE_AUTOMATIC_TAX` (`L80-L85`), dejando registros fantasma si responde `503`.
- **Propuesta de implementación:**
  1. Mover la comprobación fiscal (`STRIPE_AUTOMATIC_TAX` / `STRIPE_B2B_TAX_RATE_ID`) antes de cualquier `INSERT` en ambos endpoints (`/api/checkout` y `/api/checkout/newsletter`).
  2. En el `catch (stripeErr)` de `/api/checkout/route.ts#L255-L264`, borrar también `DELETE FROM sponsored_jobs WHERE job_id = $1 AND status = 'pendiente'`.
  3. Verificar mediante test unitario simulando error de `stripe.checkout.sessions.create` que no quedan filas huérfanas en `sponsored_jobs`.
- **KPI / Resultado esperado:** Eliminación total de registros fantasma `'pendiente'` en `/empresa-dashboard` y `/admin`.

---

### [M03-005] Corregir clasificación contable y cancelación en Stripe ante reembolsos/disputas de renovaciones recurrentes y reembolsos parciales
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L760-L861)
- **Situación actual (Evidencia verificada):** En `webhooks/stripe/route.ts#L784-L792`, ante `charge.refunded` o `charge.dispute.created`, se consulta `stripe.checkout.sessions.list({ payment_intent })`. En renovaciones mensuales de Candidato Premium (cobradas vía `Invoice`/`Subscription`, sin `Checkout.Session`), `session` es `null`. Como resultado: (a) en `L853` `mapStripeMetadataToProductLine(undefined)` clasifica el reembolso/disputa como `'other'` en lugar de `'premium_candidate'`; (b) `L766` pone `shouldRevoke = false` para reembolsos parciales, omitiendo por completo el `recordPaymentLedgerEntry` (`L850`) y distorsionando los ingresos netos en `/admin/metricas`; y (c) una disputa de suscripción (`charge.dispute.created`) pone `is_premium = FALSE` en MySQL (`L831`) pero no cancela la suscripción activa en Stripe.
- **Propuesta de implementación:**
  1. Si `session` es `null` y existe `targetCharge.invoice`, recuperar la factura (`stripe.invoices.retrieve`) y su `subscription` metadata (`type: 'premium_candidate'`) para clasificar correctamente `productLine`.
  2. Separar la revocación de privilegios (`shouldRevoke` en disputa o reembolso total) del apunte contable (`recordPaymentLedgerEntry`), registrando siempre también los reembolsos parciales con importe negativo exacto `-targetCharge.amount_refunded`.
  3. En `charge.dispute.created` sobre una suscripción, invocar `stripe.subscriptions.cancel(subscriptionId)` de forma tolerante a fallos para frenar nuevos cargos.
- **KPI / Resultado esperado:** 100% de exactitud contable en `payments_ledger` por línea de producto y bloqueo de cargos recurrentes tras contracargo.

---

### [M03-006] Manejar `checkout.session.expired` en el webhook de Stripe para cerrar borradores `pendiente`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L107-L116), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L121-L139)
- **Situación actual (Evidencia verificada):** El webhook `webhooks/stripe/route.ts` no procesa el evento `checkout.session.expired` (que Stripe emite a las 24h si el cliente abandona el checkout). Actualmente, `checkout/route.ts#L124-L136` purga solo `jobs` antiguas, dejando `sponsored_jobs` y `newsletter_sponsors` indefinidamente en `status = 'pendiente'`, contaminando la tabla `"Historial de compras y planes patrocinados"` en `/empresa-dashboard` (`page.tsx#L380-L426`).
- **Propuesta de implementación:**
  1. Añadir rama `else if (event.type === 'checkout.session.expired')` en `webhooks/stripe/route.ts`.
  2. Marcar `UPDATE sponsored_jobs SET status = 'expirado' WHERE (stripe_session_id = $1 OR job_id = $2) AND status = 'pendiente'` y `UPDATE newsletter_sponsors SET status = 'expirado' WHERE stripe_session_id = $1 AND status = 'pendiente'`.
  3. En `jobs`, mantener únicamente limpieza si `is_active = FALSE AND moderation_status IS NULL`.
- **KPI / Resultado esperado:** Reducción del ruido de solicitudes abandonadas en `/empresa-dashboard` y trazabilidad completa de conversión del embudo Stripe.

---

### [M03-007] Registrar comisiones reales de Stripe (`balance_transaction.fee`) y propagar estado de escritura en `paymentsLedger.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [paymentsLedger.ts](file:///home/raul/proyecto_empleo/frontend/lib/paymentsLedger.ts#L44-L100), [paymentsLedgerPure.ts](file:///home/raul/proyecto_empleo/frontend/lib/paymentsLedgerPure.ts#L27-L33), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L597-L610)
- **Situación actual (Evidencia verificada):** `paymentsLedger.ts#L49-L50` estima la comisión con `estimateStripeFeeCents` (`1.5% + 0.25€`) en todos los pagos Stripe (`fee_estimated: true` en `webhooks/stripe/route.ts#L608`), lo cual diverge en tarjetas no-EEA (2.9% + 0.25€), conversión de divisa o Stripe Tax. Además, `recordPaymentLedgerEntry` devuelve `Promise<void>` (`L44`), ocultando al caller si falló el `INSERT` en MySQL.
- **Propuesta de implementación:**
  1. Cuando `session.payment_intent` exista en `checkout.session.completed` (o al procesar `charge.succeeded`), consultar `stripe.paymentIntents.retrieve(pi, { expand: ['latest_charge.balance_transaction'] })` con timeout corto para extraer `balance_transaction.fee` real (en céntimos EUR) y marcar `fee_estimated: false` en `metadata_json`.
  2. Cambiar el retorno de `recordPaymentLedgerEntry` a `Promise<boolean>` y notificar por `sendTelegramAdminMessage(..., { topic: 'security' })` sin PII si falla la escritura contable.
- **KPI / Resultado esperado:** Desviación `< 0,5%` entre `payments_ledger.amount_net_cents` y las liquidaciones reales bancarias de Stripe.

---

### [M03-008] Habilitar Apple Pay, Google Pay, Link y SEPA Débito en Stripe Checkout eliminando `payment_method_types: ['card']`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L218-L220), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L91-L93), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L64-L66), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/route.ts#L65-L67)
- **Situación actual (Evidencia verificada):** Los 4 controladores de Stripe Checkout fuerzan `payment_method_types: ['card']`, deshabilitando métodos de pago dinámicos gestionados desde el Dashboard de Stripe (Apple Pay, Google Pay, Stripe Link y SEPA Débito para clientes B2B europeos). En móvil (Candidato Premium / Informe 9,99 €) y en compras B2B recurrentes, introducir manualmente 16 dígitos de tarjeta introduce alta fricción.
- **Propuesta de implementación:**
  1. Eliminar `payment_method_types: ['card']` en las 4 rutas `/api/checkout*` para que Stripe active automáticamente los métodos compatibles habilitados en cuenta (`Link`, `Apple Pay`, `Google Pay`, `card`, `sepa_debit`).
  2. Mantener la comprobación `session.payment_status !== 'paid'` y el soporte `checkout.session.async_payment_succeeded` ya existente en `webhooks/stripe/route.ts#L108` para SEPA.
  3. Verificar en modo test Stripe que Apple Pay / Google Pay / Link aparecen en el Checkout Session.
- **KPI / Resultado esperado:** +8% a +15% en tasa de finalización de pago en Checkout (especialmente en móvil iOS/Android y B2B europeo).

---

### [M03-009] Activar códigos promocionales (`allow_promotion_codes: true`) en Stripe Checkout para campañas B2B y lanzamientos
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L218-L252), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L91-L121), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/route.ts#L65-L95), [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts#L71-L79)
- **Situación actual (Evidencia verificada):** Ninguna sesión de Stripe Checkout habilita `allow_promotion_codes: true`. Además, en `webhooks/stripe/route.ts#L131, #L196, #L292, #L357`, `isValidPaidAmount(session.amount_total, expectedAmount)` compara `amount_total` con el precio íntegro de lista: si en el futuro se aplicara un cupón Stripe del 20–50%, el webhook rechazaría la activación como `rejected_underpaid`!
- **Propuesta de implementación:**
  1. Añadir `allow_promotion_codes: true` en `/api/checkout`, `/api/checkout/newsletter`, `/api/checkout/report` y `/api/checkout/premium-candidate`.
  2. En `webhooks/stripe/route.ts`, validar `session.amount_subtotal` (importe previo a descuento) frente a `expectedAmount` cuando exista `session.total_details?.amount_discount > 0`, manteniendo `isValidPaidAmount(session.amount_total, 100)` (>= 1 €) o validando el `coupon` aplicado para evitar bypass a `0 €` no autorizado.
  3. Registrar `discount_cents` en `metadata_json` de `payments_ledger`.
- **KPI / Resultado esperado:** Capacidad inmediata de campañas de captación B2B (p. ej. `-30% primera vacante`) sin riesgo de rechazo por el guardrail anti-underpaid.

---

### [M03-010] Retirar librería muerta `paypal.ts` y deprecar la rama legacy PayPal PDT en `/api/checkout/report/verify`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [paypal.ts](file:///home/raul/proyecto_empleo/frontend/lib/paypal.ts#L1-L62), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/verify/route.ts#L27-L222), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L24-L49)
- **Situación actual (Evidencia verificada):** `frontend/lib/paypal.ts` (62 líneas) no es importado por ningún archivo del proyecto tras `B2B-001` y `B2B-008`. No obstante, `/api/checkout/report/verify/route.ts#L33-L222` mantiene 190 líneas de integración PayPal PDT (`_notify-synch`) con `feeCents: 0` (`L201`) y sin verificación de IVA en Enterprise (`L62` comprueba `gross >= 49` cuando Enterprise debe tributar `+21%`), además de código cliente en `informe-mercado-it/page.tsx#L24-L49`.
- **Propuesta de implementación:**
  1. Verificar en BD si existen registros históricos `pp_%` recientes en `report_downloads` (< 48h).
  2. Eliminar `frontend/lib/paypal.ts` y retirar la rama `paypalSuccess` de `informe-mercado-it/page.tsx#L24-L49`.
  3. Sustituir la rama `paypal_order=true` de `/api/checkout/report/verify/route.ts#L33-L222` por respuesta `410 Gone` tras vencer las últimas 48h de transición (manteniendo `'paypal'` en el ENUM de `payments_ledger` solo para histórico).
- **KPI / Resultado esperado:** Reducción de ~280 líneas de código legado de pago y cierre definitivo de superficie de ataque en pasarelas obsoletas.

---

### [M03-011] Recoger y persistir NIF/CIF y domicilio fiscal (RD 1619/2012) en `/publicidad` y `/api/checkout/newsletter`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L205-L265), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L30-L121), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L275-L287)
- **Situación actual (Evidencia verificada):** Mientras `/publicar-oferta` y `/api/checkout/route.ts#L44-L48` exigen NIF/CIF y domicilio fiscal y los guardan en `sponsored_jobs`, `/publicidad/page.tsx#L205-L265` y `/api/checkout/newsletter/route.ts#L30-L46` solo piden `company_name` y `company_email`, y la tabla `newsletter_sponsors` (`consolidate_production_schema.py#L277-L286`) carece de columnas fiscales.
- **Propuesta de implementación:**
  1. Añadir de forma aditiva e idempotente en `backend/consolidate_production_schema.py` via `ensure_column`: `newsletter_sponsors.company_nif VARCHAR(64) NULL` y `newsletter_sponsors.company_fiscal_address VARCHAR(300) NULL`.
  2. Añadir campos obligatorios `company_nif` y `company_fiscal_address` en `publicidad/page.tsx` y validarlos en `/api/checkout/newsletter/route.ts` antes de crear la sesión Stripe.
  3. Enviar `company_nif` y `company_fiscal_address` en `metadata` de la sesión Stripe de newsletter para conciliación fiscal B2B.
- **KPI / Resultado esperado:** Paridad fiscal RD 1619/2012 en todas las líneas B2B (ofertas patrocinadas y patrocinio de newsletter).

---

### [M03-012] Validar `turnstileToken` en cliente antes de iniciar checkout y mostrar estado del reto anti-bot
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L109-L189), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L15-L46), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L24-L62), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L132-L166)
- **Situación actual (Evidencia verificada):** En `PublishForm.tsx#L162`, `precios/page.tsx#L28`, `publicidad/page.tsx#L37` e `informe-mercado-it/page.tsx#L145`, el submit dispara la petición `POST /api/checkout*` incluso si `turnstileToken` aún está vacío (porque el script de Cloudflare sigue resolviendo el reto o expiró). El servidor responde `400` `"Verificación anti-bot fallida"` consumiendo cuota de `checkoutLimiter` (rate limit por IP) y frustrando al comprador legítimo.
- **Propuesta de implementación:**
  1. En los 4 formularios de checkout, comprobar `if (!turnstileToken)` antes del `fetch` cuando el sitio tenga Turnstile activo, mostrando un mensaje claro `"Completando verificación de seguridad anti-bot, espera un segundo..."`.
  2. Resetear `turnstileResetKey` también en `precios/page.tsx` e `informe-mercado-it/page.tsx` tras cualquier error HTTP (actualmente solo `PublishForm.tsx` y `publicidad/page.tsx` lo resetean).
- **KPI / Resultado esperado:** Reducción de errores `400` evitables en checkout y menor tasa de bloqueo falso por `checkoutLimiter`.

---

### [M03-013] Implementar renovación y upgrade en 1 clic por `job_id` desde `/empresa-dashboard` sin duplicar ofertas
- **Prioridad:** `P0` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L316-L321), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L118-L156), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1198-L1211)
- **Situación actual (Evidencia verificada):** `B2B-032` añadió en `empresa-dashboard/page.tsx#L316-L321` el enlace `"Renovar / Destacar →"` hacia `/publicar-oferta?plan=destacado_pro`. Sin embargo, ese enlace abre el formulario vacío desde cero, obligando a reescribir título, salario, NIF, descripción y URL, y creando una segunda fila duplicada en `jobs` con URL nueva y perdiendo las métricas acumuladas (`impressions_count`, `clicks_count`) y el posicionamiento SEO de la oferta original.
- **Propuesta de implementación:**
  1. Crear endpoint autenticado por `getRecruiterSessionEmail()` (p. ej. `POST /api/checkout/renew`) que reciba `{ jobId, plan }`, verifique propiedad en `sponsored_jobs`/`jobs` por email de sesión, reutilice NIF/domicilio fiscal almacenado y cree una Stripe Checkout Session con `metadata: { type: 'sponsored_job', jobId, plan, renewal: 'true', company_email }`.
  2. En `empresa-dashboard/page.tsx#L316-L321`, sustituir el enlace plano por un botón/selector rápido de plan (`9€ 15d` / `19€ 30d` / `49€ 30d`) que redirija directo a Stripe en 1 clic.
  3. Combinar con `M03-003` en el webhook para extender `featured_expires_at` y reactivar la misma URL `/job/<slug>`.
- **KPI / Resultado esperado:** +35%–50% en tasa de renovación B2B al reducir la fricción de 11 campos a 1 clic.

---

### [M03-014] Añadir persistencia de borrador en `sessionStorage` y clonado de vacantes (`?clone=<jobId>`) en `/publicar-oferta`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L38-L106), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L382-L386)
- **Situación actual (Evidencia verificada):** Si un reclutador rellena todo el formulario en `/publicar-oferta`, pulsa pagar en Stripe y vuelve atrás (`?canceled=true`, `PublishForm.tsx#L382-L386`), React Hook Form reinicia todos los campos en blanco. Tampoco existe forma de duplicar una vacante anterior desde `/empresa-dashboard` para contratar un puesto similar (solo cambiando título/ubicación).
- **Propuesta de implementación:**
  1. Guardar automáticamente los campos del formulario (excluyendo PII sensible tras completar éxito, o solo mientras dura la sesión en `sessionStorage`) bajo una clave `portal_publish_draft_v1` y restaurarlos si vuelve con `?canceled=true`.
  2. Limpiar el borrador en `sessionStorage` cuando `success === true && paymentVerified === 'paid'` o `free === true`.
  3. Añadir acción `"Duplicar oferta"` en `/empresa-dashboard` hacia `/publicar-oferta?clone=<jobId>` que precargue los datos vía Server Action autenticada `getRecruiterJobDraft(jobId)`.
- **KPI / Resultado esperado:** Recuperación de abandonos tras `?canceled=true` (+15% recuperación de checkouts) y ahorro de tiempo en empresas multi-vacante.

---

### [M03-015] Mejorar el selector de planes de `PublishForm.tsx` con desglose de IVA en vivo, matriz de canales y recomendación activa
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L50-L65), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L325-L380), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/page.tsx#L41-L46)
- **Situación actual (Evidencia verificada):** `PublishForm.tsx#L50` inicializa `selectedPlan` siempre en `"basico"` (0 €), y `publicar-oferta/page.tsx#L45` tiene como único CTA del hero `"Publicar oferta gratis ↓"`, canibalizando los planes de pago. Además, el botón de pago muestra `"19€ + IVA"` sin desglosar el total con 21% IVA (`22,99 €`) hasta llegar a Stripe.
- **Propuesta de implementación:**
  1. Añadir badge `"Más elegido"` en la tarjeta `destacado_pro` dentro del grid de `PublishForm.tsx#L329-L356` y mostrar claramente los canales incluidos (`Web` / `Newsletter` / `Telegram`) bajo cada opción.
  2. En el banner resumen (`L360-L380`) y en el botón de envío (`L664`), calcular y mostrar `Base imponible + 21% IVA estimado = Total` (p. ej. `19,00 € + 3,99 € IVA = 22,99 €`) manteniendo la nota de ajuste automático según NIF intracomunitario en Stripe.
  3. En `publicar-oferta/page.tsx#L41-L46`, ofrecer CTA primario `"Publicar oferta →"` y enlace secundario a planes destacados.
- **KPI / Resultado esperado:** Incremento del mix hacia `destacado_pro` (19 €) y `destacado_enterprise` (49 €) y menor abandono en Stripe por sorpresa fiscal de IVA.

---

### [M03-016] Unificar validación Zod condicional de NIF y domicilio fiscal en `PublishForm.tsx` con errores accesibles inline
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L15-L32), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L154-L158), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L458-L489)
- **Situación actual (Evidencia verificada):** En `PublishForm.tsx#L17-L18`, `company_nif` y `company_fiscal_address` son `.optional()` en `jobSchema`. Al seleccionar un plan de pago, los inputs en `L468, L482` confían en HTML5 `required` sin validación Zod de longitud mínima (>= 5 chars como exige `/api/checkout/route.ts#L46`), ni `aria-invalid`, ni mensajes `.field__error` debajo de cada campo; además `L155` muestra un único error genérico arriba del formulario sin enfocar el campo erróneo.
- **Propuesta de implementación:**
  1. Validar `company_nif` y `company_fiscal_address` con `superRefine` o `setError` de `react-hook-form` cuando `selectedPlan !== 'basico'` exigiendo `>= 5` caracteres y formato básico NIF/CIF/VAT.
  2. Añadir `aria-invalid` y mensajes `<p className="field__error">` bajo `company_nif` y `company_fiscal_address` en `PublishForm.tsx#L458-L489`.
  3. Hacer scroll suave al primer campo inválido al fallar validación.
- **KPI / Resultado esperado:** Cero rechazos `400` desde `/api/checkout` por NIF/dirección cortos y cumplimiento WCAG 2.2 AA en formularios B2B.

---

### [M03-017] Permitir pausar, cerrar vacantes cubiertas y descargar facturas Stripe PDF desde `/empresa-dashboard`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L283-L350), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L380-L426), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1188-L1231)
- **Situación actual (Evidencia verificada):** `/empresa-dashboard` es completamente de solo lectura: una empresa que ya cubrió su vacante antes de 30 días no puede marcarla como cerrada (`is_active = FALSE, archived_reason = 'filled_by_recruiter'`) para dejar de recibir CVs, ni puede re-descargar la factura fiscal Stripe (`invoice_pdf`) de sus compras en `sponsored_jobs` (`page.tsx#L380-L426`), dependiendo de soporte manual por email.
- **Propuesta de implementación:**
  1. Añadir columna `stripe_invoice_id VARCHAR(128) NULL` (vía `ensure_column` en `consolidate_production_schema.py`) o resolver `session.invoice` desde `sponsored_jobs.stripe_session_id` bajo demanda en un endpoint `GET /api/recruiter/invoice?session_id=...` autenticado por `getRecruiterSessionEmail()`.
  2. Añadir Server Action `toggleRecruiterJobStatus(jobId, active)` autenticada por `getRecruiterSessionEmail()` que valide propiedad en `sponsored_jobs` y actualice `jobs.is_active` (sin reactivar ofertas expiradas > 45d ni `flagged_ai`/`manual_rejected`), revalidando caché.
  3. Mostrar botones `"Pausar / Vacante cubierta"` y `"Factura PDF"` en `/empresa-dashboard`.
- **KPI / Resultado esperado:** -60% tickets de soporte B2B por facturas y mejora de calidad del catálogo (menos vacantes zombi ya cubiertas).

---

### [M03-018] Incorporar serie temporal diaria (14/30 días) de impresiones, clics y CTR con benchmark sectorial en `/empresa-dashboard`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L240-L266), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L283-L350), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1199-L1211)
- **Situación actual (Evidencia verificada):** `/empresa-dashboard` muestra únicamente totales acumulados históricos (`impressions_count`, `clicks_count`, `ctr`), sin desglose temporal ni comparativa frente al CTR medio de ofertas destacadas frente a ofertas gratuitas. El reclutador no puede comprobar el impacto incremental de pagar un plan destacado ni saber en qué días recibió el pico tras el envío de newsletter/Telegram.
- **Propuesta de implementación:**
  1. Consultar `analytics_daily_pages` / `analytics_events_raw` (o una agregación diaria por `entity_slug` de la oferta para los últimos 30 días) dentro de `getRecruiterJobs`.
  2. Renderizar un gráfico ligero en SVG/CSS (sin librerías pesadas externas) con evolución diaria de impresiones y clics, más una comparativa `"Tu CTR vs media del portal"` y el multiplicador de visibilidad de ofertas destacadas.
  3. Añadir selector de rango (`7d` / `30d` / `Total`).
- **KPI / Resultado esperado:** Mayor percepción de ROI en empresas pagadoras y +20% en tasa de recompra B2B.

---

### [M03-019] Lanzar Packs Multi-Vacante B2B (3x Pro, 5x Pro, 10x Enterprise) con bolsa de créditos (`recruiter_credits`)
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `L (2-3d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts#L15-L45), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L73-L247), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L428-L443)
- **Situación actual (Evidencia verificada):** `pricingPlans.ts` y `/precios` solo venden publicaciones unitarias (9 €, 19 €, 49 €). Consultoras IT, agencias de selección y empresas en crecimiento que contratan varios perfiles al trimestre deben pasar por Stripe Checkout individualmente en cada vacante sin descuento por volumen.
- **Propuesta de implementación:**
  1. Definir en `pricingPlans.ts` packs B2B (p. ej. `pack_3_pro` 49 € [ahorro 14%], `pack_5_pro` 75 € [ahorro 21%], `pack_10_enterprise` 390 € [ahorro 20%]) con validez de 12 meses.
  2. Añadir tabla aditiva idempotente `recruiter_credits` (`id`, `company_email`, `plan`, `credits_total`, `credits_remaining`, `stripe_session_id`, `expires_at`, `created_at`) en `backend/consolidate_production_schema.py`.
  3. Añadir endpoint `/api/checkout/pack`, abono atómico en `webhooks/stripe/route.ts` y opción `"Publicar usando 1 crédito disponible"` en `/publicar-oferta` (validada con `getRecruiterSessionEmail()`) y saldo visible en `/empresa-dashboard`.
- **KPI / Resultado esperado:** Aumento del ticket medio B2B (ACV) de ~19 € a 49–390 € y fidelización trimestral de consultoras IT.

---

### [M03-020] Mostrar vacantes gratuitas (`basico` / `pending_ai` / `flagged_ai`) en `/empresa-dashboard` con upsell directo a Destacado (9€)
- **Prioridad:** `P2` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L277-L281), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1188-L1224)
- **Situación actual (Evidencia verificada):** En `actions.ts#L1196-L1224`, `getRecruiterJobs` exige `INNER JOIN sponsored_jobs ... WHERE s.status = 'aprobado'`. Las empresas que publicaron una oferta gratuita (`basico`) ven `jobs.length === 0` en `/empresa-dashboard` (`L278-L281`: `"No se encontraron ofertas activas"`) aunque su oferta gratuita esté publicada en `jobs` con `company_email` coincidente, o pendiente en `sponsored_jobs` (`status = 'pendiente'`).
- **Propuesta de implementación:**
  1. Ampliar la consulta en `getRecruiterJobs` para incluir ofertas en `jobs` cuyo `company_email = $1` (incluyendo gratuitas aprobadas `basico`), mostrando el `moderation_status` real (`En revisión IA`, `Activa`, `Requiere revisión`).
  2. Para ofertas gratuitas activas con bajo tráfico, mostrar en `/empresa-dashboard` un botón contextual `"Impulsar esta oferta ahora (9€ / 15 días) →"` conectado al checkout de upgrade sobre ese `jobId`.
- **KPI / Resultado esperado:** Conversión de cuentas freemium (`basico`) a pago (`destacado_basico`/`pro`) dentro del panel propio.

---

### [M03-021] Añadir exportación CSV/JSON de métricas de campaña en `/empresa-dashboard` reutilizando `escapeCsvCell`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L268-L275), [paymentsLedgerPure.ts](file:///home/raul/proyecto_empleo/frontend/lib/paymentsLedgerPure.ts#L38-L45)
- **Situación actual (Evidencia verificada):** El panel de empresa muestra totales y tabla por vacante, pero no ofrece descarga de reporte para que los reclutadores compartan métricas de impresiones/clics/CTR con dirección o clientes finales (en consultoras IT). El helper seguro anti Formula Injection `escapeCsvCell` ya existe en `paymentsLedgerPure.ts#L38-L45`.
- **Propuesta de implementación:**
  1. Añadir botón `"Exportar CSV"` en la cabecera de la tabla de ofertas (`empresa-dashboard/page.tsx#L269-L275`).
  2. Generar en cliente el CSV con BOM UTF-8 (`\uFEFF`) usando `escapeCsvCell` (título, fecha, estado, plan, fecha expiración, impresiones, clics, CTR%).
  3. Mantener el cálculo puramente en cliente sobre los datos ya autenticados en memoria, sin exponer endpoints adicionales.
- **KPI / Resultado esperado:** Mejor experiencia B2B para agencias/consultoras y reporte directo de ROI a clientes contratantes.

---

### [M03-022] Añadir tarjeta de vista previa en vivo ("Así verán tu vacante") comparando Básico vs Destacado en `PublishForm.tsx`
- **Prioridad:** `P3` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L313-L380), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L493-L601)
- **Situación actual (Evidencia verificada):** Al elegir entre `basico` (0 €) y `destacado_*` (9–49 €) en `PublishForm.tsx#L329-L356`, el reclutador lee descripciones textuales (`"Fijada arriba con diseño premium dorado"`), pero no visualiza cómo luce la tarjeta en el listado ni la diferencia visual real del borde dorado/badge destacado frente a una oferta estándar.
- **Propuesta de implementación:**
  1. Usar `watch()` de `react-hook-form` (`company_name`, `job_title`, `job_location`, `job_salary`, `category`) en `PublishForm.tsx`.
  2. Renderizar un bloque compacto de vista previa en vivo encima del botón de envío que aplique la estética destacada (`border-[var(--border-featured)]`, badge del plan) cuando `selectedPlan !== 'basico'`.
  3. Añadir un toggle rápido `"Comparar con Básica"` para evidenciar visualmente el valor del destaque.
- **KPI / Resultado esperado:** Mayor ratio de upgrade de plan Básico a Destacado Básico/Pro durante la creación de la vacante (+10–15%).

---

### [M03-023] Asistente en tiempo real de Directiva UE 2023/970 (validador de rango salarial y longitud) en `PublishForm.tsx`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L23-L29), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L528-L585)
- **Situación actual (Evidencia verificada):** En `PublishForm.tsx#L23-L29` y `#L528-L543`, `job_salary` solo valida `min(3)` y no empezar por `-`, por lo que acepta textos ambiguos como `"A convenir"`, `"Competitivo"` o `"N/A"` que luego disparan `flagged_ai` en `quality_gate` o degradan la calculadora salarial. Asimismo, `job_description` (`L575-L585`) no muestra contador de caracteres ni guía para alcanzar los 50 mínimos.
- **Propuesta de implementación:**
  1. Validar en `jobSchema` que `job_salary` contenga al menos un dígito numérico y rechazar explícitamente fórmulas evasivas (`"según valía"`, `"a convenir"`, `"competitivo"`, `"consultar"`).
  2. Añadir presets rápidos clickables bajo `job_salary` (`30k–40k €`, `40k–55k €`, `55k–75k €`) y un contador en vivo `X / 50 mín.` para `job_description`.
  3. Mantener la regla idéntica en `/api/checkout/route.ts#L64-L67`.
- **KPI / Resultado esperado:** Menor tasa de rechazo en moderación (`flagged_ai`), mayor calidad de datos para `/salarios` y cumplimiento efectivo UE 2023/970.

---

### [M03-024] Mejorar recuperación ante magic-link expirado en `/empresa-dashboard` con botón de reenvío directo
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L90-L100), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L185-L213), [recruiterSessionPure.ts](file:///home/raul/proyecto_empleo/frontend/lib/recruiterSessionPure.ts#L5-L55)
- **Situación actual (Evidencia verificada):** Cuando el reclutador abre un enlace mágico antiguo o de un solo uso ya consumido, `empresa-dashboard/page.tsx#L90-L98` limpia `?email=` y `?token=` de la URL y muestra `"Acceso denegado."` en `errorMsg`, pero deja `emailInput` vacío (`L42`), obligando a teclear de nuevo el correo corporativo. Tampoco indica la duración de la sesión (`12 horas` en `recruiterSessionPure.ts#L5`).
- **Propuesta de implementación:**
  1. Si `emailParam` venía en la URL y el token falló/expiró, pre-rellenar `setEmailInput(emailParam)` antes de limpiar la query string.
  2. Mostrar un aviso claro `"El enlace mágico caduca tras 1 uso o 15 minutos. Pulsa abajo para enviarte uno nuevo a <email>"`.
  3. Mostrar en el header autenticado de `/empresa-dashboard` la vigencia de sesión (`12h`).
- **KPI / Resultado esperado:** Reducción de abandono en acceso recurrente al panel B2B de reclutadores.

---

### [M03-025] Mostrar feedback cuando `/precios?checkout_canceled=true` retorna cancelado y corregir `htmlFor` en Candidato Premium
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L8-L46), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L285-L294), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L94-L96)
- **Situación actual (Evidencia verificada):** `/api/checkout/premium-candidate/route.ts#L95` redirige en cancelación a `${BASE_URL}/precios?checkout_canceled=true`, pero `precios/page.tsx` no lee `useSearchParams()` ni muestra ningún aviso de pago cancelado. Además, el `<input type="email">` de `precios/page.tsx#L286-L293` carece de `<label htmlFor="premium-candidate-email">` accesible (solo usa `placeholder`).
- **Propuesta de implementación:**
  1. Envolver el contenido de `precios/page.tsx` en `<Suspense>` (o leer `searchParams` desde un Server Component wrapper) para detectar `checkout_canceled=true` y mostrar un banner `role="status"` en la tarjeta de Candidato Premium invitando a retomar o probar alertas gratuitas.
  2. Añadir `<label htmlFor="premium-candidate-email">` visible (o `sr-only` coherente con el diseño) asociado al input `id="premium-candidate-email"`.
  3. Añadir `setTurnstileResetKey` al catch/error de `handleCandidateSubscribe` (`L38-L43`).
- **KPI / Resultado esperado:** Recuperación de abandonos B2C en `/precios` y cumplimiento WCAG 2.2 AA en el formulario de suscripción.

---

### [M03-026] Ampliar `/api/auth/billing-portal` y `/mi-perfil` para mostrar estado, próxima renovación e incidencias `past_due`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/billing-portal/route.ts#L26-L46), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L71-L87), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L731-L737)
- **Situación actual (Evidencia verificada):** `/api/auth/billing-portal/route.ts#L28-L45` solo permite abrir la sesión genérica del Stripe Customer Portal sin informar al endpoint GET/perfil si la suscripción está en `cancel_at_period_end`, en periodo de gracia `past_due` (`webhooks/stripe/route.ts#L731-L737`) o la fecha exacta del próximo cobro. El usuario en `past_due` no ve aviso preventivo para actualizar tarjeta antes de perder `is_premium`.
- **Propuesta de implementación:**
  1. Añadir endpoint `GET /api/auth/billing-portal` (o ampliar datos de sesión) que consulte `stripe.subscriptions.retrieve(stripe_subscription_id)` cacheado en Redis 5 min para devolver `{ status, currentPeriodEnd, cancelAtPeriodEnd }`.
  2. Si `status === 'past_due'`, mostrar banner prioritario con botón directo al `POST /api/auth/billing-portal` para actualizar método de pago antes de que falle el 3er intento.
- **KPI / Resultado esperado:** Reducción de churn involuntario (fallos de tarjeta) en suscripciones Candidato Premium.

---

### [M03-027] Incorporar plan anual de Candidato Premium (39,90 €/año, ahorro 33%) con selector mensual/anual en `/precios`
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts#L48), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L30-L100), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L279-L325), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L194-L204)
- **Situación actual (Evidencia verificada):** En `pricingPlans.ts#L48` y `premium-candidate/route.ts#L79-L82`, Candidato Premium solo existe en modalidad mensual de 4,99 €/mes (`PREMIUM_CANDIDATE_AMOUNT_CENTS = 499`), donde las comisiones Stripe (~0,32 € por cobro mensual, ~6,5% efectivo) erosionan margen y la rotación tras encontrar empleo ocurre en 1–2 meses.
- **Propuesta de implementación:**
  1. Definir en `pricingPlans.ts` `PREMIUM_CANDIDATE_PLANS = { monthly: { cents: 499, interval: 'month' }, yearly: { cents: 3990, interval: 'year' } }`.
  2. Aceptar `interval: 'monthly' | 'yearly'` en `/api/checkout/premium-candidate/route.ts` pasando `metadata.plan_interval` y configurando `recurring: { interval }`.
  3. Validar en `webhooks/stripe/route.ts#L196` el importe esperado según `session.metadata?.plan_interval` para no rechazar ni infravalorar el cobro anual.
  4. Añadir toggle `Mensual (4,99€/mes)` vs `Anual (39,90€/año · Ahorra 33%)` en `precios/page.tsx`.
- **KPI / Resultado esperado:** Incremento del LTV por candidato pagador y reducción de comisiones porcentuales de Stripe del ~6,5% al ~2,1%.

---

### [M03-028] Limpiar código huérfano en `/talento-premium` (`PremiumForm.tsx`, `BENEFITS`, `STACK_TAGS`) o reactivar waitlist real
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/talento-premium/page.tsx#L17-L85), [PremiumForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/talento-premium/PremiumForm.tsx#L1-L189)
- **Situación actual (Evidencia verificada):** Tras `B2B-026`, `/talento-premium/page.tsx` muestra un aviso de `"Programa en pausa temporal"`, pero mantiene declaradas dos constantes sin uso (`BENEFITS` en `L17-L38` y `STACK_TAGS` en `L40-L43`), y el archivo completo `frontend/app/talento-premium/PremiumForm.tsx` (189 líneas, con clases heredadas oscuras `bg-gradient-to-br from-gray-900` fuera del design system y sin `onTokenChange` en `<TurnstileWidget />` en `L177`) ha quedado huérfano sin importarse.
- **Propuesta de implementación:**
  1. Decidir estrategia de producto: si el programa sigue pausado, eliminar `PremiumForm.tsx`, `BENEFITS`, `STACK_TAGS` y el `submitPremiumLead` asociado (coordinando con M09), y ofrecer un CTA directo a Candidato Premium en `/precios` o alertas diarias gratuitas.
  2. Si se reactiva como "Talento Confidencial B2B", migrar `PremiumForm.tsx` a tokens CSS `ledger-card` y pasar `onTokenChange` a `TurnstileWidget`.
- **KPI / Resultado esperado:** Código libre de componentes muertos/inconsistentes y redirección limpia del tráfico procedente de newsletters históricas.

---

### [M03-029] Sustituir cifras estáticas en `/reclutadores` y métricas genéricas en `/publicidad` por KPIs reales agregados desde MySQL
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/reclutadores/page.tsx#L82-L101), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L90-L106)
- **Situación actual (Evidencia verificada):** En `reclutadores/page.tsx#L84-L98`, se muestran cifras fijas hardcoded (`15.000+` visitas mensuales, `2.000+` suscritos Telegram, `5.000+` boletín semanal) independientemente de la realidad operativa, mientras que `publicidad/page.tsx#L92-L105` usa tarjetas vagas sin números (`'SEO Tech'`, `'Semanal'`, `'Directo'`, `'100% IT'`) que restan credibilidad comercial a patrocinadores B2B.
- **Propuesta de implementación:**
  1. Consultar de forma agregada (sin PII) en un Server Component con `revalidate = 3600` (`unstable_cache` / ISR): ofertas activas totales, suscriptores activos (`COUNT(*) FROM subscribers WHERE is_active = TRUE AND status = 'active'`), páginas vistas 30d de `analytics_daily_pages` y empresas indexadas.
  2. Convertir `publicidad/page.tsx` en Server Component wrapper que pase las métricas reales al Client Component `PublicidadClient`.
  3. Mostrar fecha de última actualización (`"Datos verificados últimos 30 días"`) para máxima transparencia E-E-A-T B2B.
- **KPI / Resultado esperado:** Mayor confianza de anunciantes y reclutadores B2B al evaluar el Media Kit con datos auditables reales.

---

### [M03-030] Convertir "Banners de Marca (79€/mes)" de `mailto:` manual en `/publicidad` a suscripción Stripe autoservicio
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L158-L178), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L275-L287)
- **Situación actual (Evidencia verificada):** Mientras `"Newsletter Patrocinada (49€)"` cuenta con checkout Stripe directo en `publicidad/page.tsx#L182-L268`, la tarjeta `"Banners de Marca (79€/mes)"` (`L158-L178`) sigue siendo un enlace `mailto:publicidad@portalempleoit.com`, introduciendo fricción manual de ida y vuelta por correo, sin registro en BD ni cobro recurrente automatizado.
- **Propuesta de implementación:**
  1. Definir `DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS = 7900` en `pricingPlans.ts` y añadir tabla aditiva `display_sponsors` (`id`, `company_name`, `company_email`, `company_nif`, `headline`, `description`, `cta_text`, `target_url`, `slot_type`, `status`, `stripe_subscription_id`, `stripe_customer_id`, `expires_at`, `created_at`) en `backend/consolidate_production_schema.py`.
  2. Crear endpoint `POST /api/checkout/display-sponsor` (con validación `isSafePublicUrlWithDns` sobre `target_url`, NIF/CIF, Turnstile y `+21% IVA` B2B) en modo `subscription` mensual en Stripe.
  3. Activar el sponsor tras aprobación rápida o verificación en `webhooks/stripe/route.ts` e integrarlo con `AdBanner.tsx` (ver `M03-047`).
- **KPI / Resultado esperado:** Conversión autoservicio de patrocinadores display recurrentes (79 €/mes MRR) sin gestión manual por email.

---

### [M03-031] Mostrar próximas fechas disponibles y capturar titular/URL/UTM del patrocinio en `/publicidad` antes de pagar
- **Prioridad:** `P2` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L181-L268), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L30-L121), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L275-L287)
- **Situación actual (Evidencia verificada):** Al contratar un patrocinio de newsletter en `/publicidad`, la empresa paga 49 € + IVA pero no sabe en qué fecha concreta saldrá su anuncio ni puede introducir el titular, texto (máx. 240 chars) y URL de destino en el momento de la compra; el webhook (`webhooks/stripe/route.ts#L175`) le pide responder a un email con su creatividad, retrasando la producción de la edición.
- **Propuesta de implementación:**
  1. Añadir columnas opcionales aditivas en `newsletter_sponsors` (`headline VARCHAR(120) NULL`, `ad_copy VARCHAR(280) NULL`, `target_url VARCHAR(500) NULL`, `scheduled_edition_date DATE NULL`).
  2. En `publicidad/page.tsx`, mostrar las próximas 3 fechas de envío semanal disponibles (calculadas excluyendo ediciones ya reservadas en `newsletter_sponsors WHERE status = 'aprobado'`) y campos para titular, copy y URL con previsualización del bloque email.
  3. Validar `target_url` con `isSafePublicUrlWithDns` en `/api/checkout/newsletter`.
- **KPI / Resultado esperado:** Reducción a cero de retrasos editoriales y aumento de conversión al mostrar escasez real ("1 hueco por edición").

---

### [M03-032] Personalizar `/gracias` por contexto de alta (`?source=`) con paso siguiente a Candidato Premium o Calculadora Salarial
- **Prioridad:** `P3` | **Impacto:** `Conversión` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/gracias/page.tsx#L10-L57)
- **Situación actual (Evidencia verificada):** `/gracias/page.tsx` es estático e idéntico para todos los flujos de confirmación DOI: no adapta su mensaje si el usuario se suscribió desde `/informe-mercado-it`, desde alertas de empleo o desde una tecnología concreta, y no presenta el salto natural hacia `Acceso Candidato Premium (4,99 €/mes)` en el momento de máximo engagement tras confirmar email.
- **Propuesta de implementación:**
  1. Leer `searchParams` (`source`, `tech`) en `/gracias/page.tsx` (manteniendo `noindex, nofollow`).
  2. Mostrar bloque secundario discreto `"¿Buscas ventaja en tus postulaciones? Activa alertas diarias prioritarias con Candidato Premium →"` enlazando a `/precios#candidato-premium`, y adaptar el botón de ofertas a `/trabajos/${slugify(tech)}` cuando venga `tech`.
- **KPI / Resultado esperado:** Captación orgánica B2C en el punto de mayor intención post-confirmación DOI.

---

### [M03-033] Añadir marcado estructurado JSON-LD `Product` / `Offer` en `/precios` e `/informe-mercado-it`
- **Prioridad:** `P3` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/layout.tsx#L1-L14), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/layout.tsx#L1-L14), [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts#L15-L53)
- **Situación actual (Evidencia verificada):** `/reclutadores/page.tsx#L19-L55` incluye JSON-LD `FAQPage`, pero `/precios/layout.tsx`, `/informe-mercado-it/layout.tsx` y `/publicidad/layout.tsx` no emiten datos estructurados `Product` / `Offer` / `BreadcrumbList` ni `FAQPage` usando `safeJsonLdString`.
- **Propuesta de implementación:**
  1. Añadir en `precios/layout.tsx` un `<script type="application/ld+json">` seguro (`safeJsonLdString`) derivado directamente de `JOB_PRICING_PLANS` y `PREMIUM_CANDIDATE_AMOUNT_CENTS` (garantizando coherencia exacta de precios en EUR).
  2. Añadir en `informe-mercado-it/layout.tsx` esquema `Report` / `Product` con las ofertas `0€` (Resumido), `9,99€` (Completo) y `49€` (Enterprise).
- **KPI / Resultado esperado:** Elegibilidad para rich snippets comerciales en Google Search en búsquedas B2B de "publicar oferta empleo IT".

---

### [M03-034] Mejorar maquetación de `pdfGenerator.ts` con cabecera corporativa, tablas alineadas, pie numerado y gráficos vectoriales A4
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [pdfGenerator.ts](file:///home/raul/proyecto_empleo/frontend/lib/pdfGenerator.ts#L4-L125)
- **Situación actual (Evidencia verificada):** Aunque `B2B-031` resolvió guiones Unicode y wrapping de títulos, `buildSimplePdfBuffer` (`pdfGenerator.ts#L49-L125`) sigue generando un PDF de texto plano monocolor con una única fuente `Helvetica` (`/F1`), sin negritas (`Helvetica-Bold`), sin caja de cabecera de marca, sin tablas de columnas tabuladas (desalineación al mostrar `Ciudad | Mediana | Media | Muestra`), sin numeración `"Página X de Y"`, y reemplaza `€` por la cadena `'EUR'` (`L6`) en vez del código WinAnsi `\200` (`0x80`).
- **Propuesta de implementación:**
  1. Declarar una segunda fuente `/F2` (`/BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding`) en el objeto de recursos PDF para jerarquizar encabezados de sección y totales.
  2. Usar el código octal WinAnsi `\200` para el símbolo `€` (en `WinAnsiEncoding`, `0x80` es el glifo oficial de Euro) y dibujar reglas vectoriales PDF (`q 0.93 0.94 0.96 rg ... re f Q`) para bandas de cabecera, filas alternas de tablas y barras horizontales comparativas de salarios.
  3. Añadir función dedicada `buildStructuredReportPdfBuffer(sections)` que pinte pie de página con `Portal Trabajo IT · Página X de Y` y referencia de licencia.
- **KPI / Resultado esperado:** Producto PDF percibido con calidad editorial profesional para clientes que pagan 9,99 € y 49 € (+IVA), reduciendo solicitudes de reembolso.

---

### [M03-035] Mostrar los botones de descarga CSV (12 meses) y JSON en la vista de éxito de `/informe-mercado-it`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L348-L366), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L147-L236)
- **Situación actual (Evidencia verificada):** Aunque `B2B-024` implementó `&format=csv` (para `enterprise`) y `&format=json` en `/api/checkout/report/download/route.ts#L150-L236`, la vista de verificación exitosa en `informe-mercado-it/page.tsx#L358-L365` solo renderiza un único botón `<a href={downloadUrl}>Descargar Informe Completo (Dataset Verificado) →</a>` (que descarga el PDF). El comprador en web nunca ve el botón para descargar el CSV histórico de 12 meses ni el JSON (solo llegan si abre el email de confirmación).
- **Propuesta de implementación:**
  1. En `informe-mercado-it/page.tsx#L358-L365`, mostrar junto al botón principal de PDF:
     - Si `checkoutPlan === 'enterprise'`: botón `"📊 Descargar Dataset CSV (12 meses)"` hacia `${downloadUrl}&format=csv`.
     - Para `full` y `enterprise`: enlace secundario `"{ } Descargar JSON estructurado"` hacia `${downloadUrl}&format=json`.
  2. Informar en pantalla que cada descarga consume 1 de las 5 descargas disponibles de la licencia.
- **KPI / Resultado esperado:** Entrega inmediata en pantalla del dataset CSV prometido en `page.tsx#L338`, eliminando fricción y tickets de soporte Enterprise.

---

### [M03-036] Mostrar cuota de descargas restante (`X/5`), expiración (48h) y muestra previa real en `/informe-mercado-it`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L214-L366), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/verify/route.ts#L265-L296)
- **Situación actual (Evidencia verificada):** `/api/checkout/report/verify/route.ts#L267-L296` ya consulta `download_count` y `max_downloads` en `report_downloads` y calcula `maxAllowedTimestamp` (48h), pero no devuelve esos campos en el JSON de respuesta (`L290-L296`), por lo que `/informe-mercado-it` no muestra al comprador cuántas descargas le quedan ni hasta qué hora caduca el enlace. Además, antes de comprar (`page.tsx#L299-L412`), no hay una vista previa de ejemplo (3 filas truncadas de tabla salarial) que demuestre el contenido real frente al resumen gratuito.
- **Propuesta de implementación:**
  1. Devolver en `/api/checkout/report/verify` los campos `downloadsUsed`, `maxDownloads`, `expiresAtIso`.
  2. Mostrarlos en la tarjeta de éxito de `informe-mercado-it/page.tsx` y refrescar el contador tras pulsar descarga.
  3. Añadir una caja colapsable `"Ver muestra previa del dossier (3 filas reales)"` en la tarjeta de pago para reducir la incertidumbre de compra.
- **KPI / Resultado esperado:** +10%–15% en conversión de visitante a comprador del informe de 9,99 € / 49 € y menos incidencias por caducidad de 48h.

---

### [M03-037] Cachear desgloses por ciudad y tecnología en `/api/checkout/report/download` (evitar 19–27 queries SQL por descarga)
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L20-L28), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L240-L269)
- **Situación actual (Evidencia verificada):** En `/api/checkout/report/download/route.ts#L20-L28`, `getOrComputeSalaryStats()` cachea durante 15 minutos únicamente `calculateSalaryStats('', '', '')`. Sin embargo, al compilar el PDF (`L240-L269`), ejecuta `Promise.all` con 7 consultas por ciudad (`DISPLAY_CITIES`) más 12–20 consultas por tecnología (`TECH_DETAILS`), lanzando **19 a 27 queries SQL pesadas sin caché en cada descarga PDF** (con impacto directo en CPU 2C/4T de `ecosierraserver` y latencia del endpoint). Asimismo, el dataset CSV (`L154-L162`) se consulta en crudo en cada descarga.
- **Propuesta de implementación:**
  1. Unificar en `getOrComputeReportBundle()` una caché con TTL de 15 minutos (o respaldada por Redis `cache:report:bundle:v1`) que precalcule e incluya `baseStats`, `cityStats` (7 ciudades) y `techStats` (top 20 tecnologías) ejecutando bloques acotados en lotes de 4 para no saturar el pool MySQL.
  2. Cachear el payload CSV generado (o su snapshot pre-firmado sin PII) durante 15 minutos en memoria/Redis antes de añadir la cabecera/licencia del comprador.
- **KPI / Resultado esperado:** Reducción de latencia p95 de descarga PDF de ~1.5–3s a `< 120ms` y caída del ~95% en carga SQL durante descargas concurrentes.

---

### [M03-038] Validar `?token=` en servidor desde `/informe-mercado-it` y añadir streaming/paginación en CSV
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L71-L74), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L150-L216)
- **Situación actual (Evidencia verificada):** En `informe-mercado-it/page.tsx#L71-L74`, si el usuario llega con cualquier `?token=loquesea`, el cliente marca incondicionalmente `setCheckoutVerified(true)` y muestra `"Pago verificado con éxito"` sin validar la firma HMAC ni la cuota contra el servidor hasta que el usuario hace clic en descargar (donde recibe un JSON 403 en crudo). Por otro lado, `download/route.ts#L154-L199` carga hasta `5000` filas con `SELECT ...` y construye un único string `csvContent` en RAM (`Promise` de Node.js).
- **Propuesta de implementación:**
  1. Añadir soporte `GET /api/checkout/report/verify?token=...` (solo verifica firma, expiración y cuota restante sin consumir descarga y enmascarando el email) y llamarlo en `informe-mercado-it/page.tsx#L71-L74` en lugar de confiar ciegamente en la presencia de `tokenParam`.
  2. Incluir en la primera línea de comentario/licencia del CSV (`# Licencia: <hash_o_email_comprador> | ID: ...`) trazabilidad de descarga y usar un stream/buffer acotado para evitar picos de heap en Node.js.
- **KPI / Resultado esperado:** Prevención de falsos positivos visuales en UI ante tokens caducados/forjados y consumo acotado de memoria en PM2.

---

### [M03-039] Retirar parser legacy con delimitador `:` en `reportToken.ts` y soportar revocación granular por `jti` en Redis
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [reportToken.ts](file:///home/raul/proyecto_empleo/frontend/lib/reportToken.ts#L3-L14), [reportToken.ts](file:///home/raul/proyecto_empleo/frontend/lib/reportToken.ts#L28-L108)
- **Situación actual (Evidencia verificada):** `reportToken.ts#L79-L97` conserva una rama retrocompatible para tokens legacy separados por `:` (`parts = payload.split(':')`), cuya validez máxima era de 24–48h, por lo que ya no puede existir ningún token legacy válido emitido anteriormente. Además, los tokens de descarga no llevan un `jti` único que permita revocar un enlace filtrado sin bloquear el resto de descargas legítimas de la misma `sessionId`.
- **Propuesta de implementación:**
  1. Eliminar el bloque `else` de deserialización por `:` (`L90-L97`), exigiendo estrictamente JSON base64url validado.
  2. Incluir `jti: crypto.randomBytes(12).toString('hex')` en `payloadObj` (`L29-L34`) para habilitar revocación individual de enlaces en Redis si el comprador reporta reenvío accidental.
- **KPI / Resultado esperado:** Código criptográfico más simple, sin deuda legacy y con revocación granular de enlaces firmados.

---

### [M03-040] Manejar `?checkout_canceled=true` y preselección `?plan=enterprise` en `/informe-mercado-it`
- **Prioridad:** `P2` | **Impacto:** `Conversión` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/route.ts#L89), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L11-L21), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L87-L92)
- **Situación actual (Evidencia verificada):** `/api/checkout/report/route.ts#L89` configura `cancel_url: ${BASE_URL}/informe-mercado-it?checkout_canceled=true`, pero `informe-mercado-it/page.tsx` ignora por completo `checkout_canceled` (no muestra aviso de cancelación). Tampoco lee `?plan=enterprise` o `?type=enterprise` para preseleccionar el plan de 49 € desde campañas o enlaces internos B2B (`L88` siempre arranca en `'full'`).
- **Propuesta de implementación:**
  1. Leer `searchParams.get('checkout_canceled') === 'true'` en `informe-mercado-it/page.tsx` y mostrar un banner `role="status"` en la tarjeta Premium permitiendo reintentar o descargar el resumen gratuito.
  2. Sincronizar `reportType` inicial con `searchParams.get('plan') === 'enterprise'` o `searchParams.get('type') === 'enterprise'`.
- **KPI / Resultado esperado:** Recuperación de abandonos con alternativa gratuita (lead magnet) y deep-linking directo al plan Enterprise.

---

### [M03-041] Unificar `AffiliateCourseCard.tsx` y `AmazonBooksWidget.tsx` con los helpers canónicos de `affiliates.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [AffiliateCourseCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/AffiliateCourseCard.tsx#L6-L7), [AmazonBooksWidget.tsx](file:///home/raul/proyecto_empleo/frontend/components/AmazonBooksWidget.tsx#L80-L97), [affiliates.ts](file:///home/raul/proyecto_empleo/frontend/lib/affiliates.ts#L18-L32), [affiliates.ts](file:///home/raul/proyecto_empleo/frontend/lib/affiliates.ts#L78-L83)
- **Situación actual (Evidencia verificada):** Brecha parcial no cerrada tras `B2B-036`: aunque se refactorizó `CourseAffiliate.tsx`, `AffiliateCourseCard.tsx#L6-L7` sigue duplicando `const UDEMY_BASE_URL = ...; const udemyLink = (targetUrl) => '${UDEMY_BASE_URL}?ulp=...'` sin usar `getUdemyUrl()` de `affiliates.ts` (por lo que omite `subId1` y falla si `UDEMY_BASE_URL` ya trae query string). Igualmente, `AmazonBooksWidget.tsx#L80, L97` construye manualmente la URL de Amazon y omite la validación `isValidAffiliateId` contra placeholders `'TU_*'` que sí protege `getAmazonBookUrl()` en `affiliates.ts#L78-L83`.
- **Propuesta de implementación:**
  1. Reemplazar `udemyLink` en `AffiliateCourseCard.tsx#L6-L56` por `getUdemyUrl(..., 'course_card_' + techLower)`.
  2. Reemplazar `amazonTag` + string template en `AmazonBooksWidget.tsx#L80-L97` por `getAmazonBookUrl(book.asin)`.
- **KPI / Resultado esperado:** Atribución `subId1` homogénea en Udemy y protección frente a tags placeholder `'TU_*'` en Amazon en todo el portal.

---

### [M03-042] Unificar atribución `trackPortalMetric` (clics/impresiones de afiliados) en todos los widgets comerciales
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L586-L592), [CourseAffiliate.tsx](file:///home/raul/proyecto_empleo/frontend/components/CourseAffiliate.tsx#L72-L101), [AffiliateCourseCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/AffiliateCourseCard.tsx#L74-L80), [AmazonBooksWidget.tsx](file:///home/raul/proyecto_empleo/frontend/components/AmazonBooksWidget.tsx#L99-L118)
- **Situación actual (Evidencia verificada):** `CourseAffiliate.tsx` y `AmazonBooksWidget.tsx` son Server Components con enlaces `<a>` planos sin ningún evento `onClick` de medición (imposible saber qué tecnologías o libros generan clics). Por su parte, `AdBanner.tsx` y `AffiliateCourseCard.tsx` solo llaman a `sendSafeGAEvent` (que queda bloqueado si el usuario rechaza cookies de Google Analytics), pero no registran `trackPortalMetric` (el colector propio sin cookies ni PII que alimenta `/admin/metricas`). Además, `getUtmUrl` en `AdBanner.tsx#L144-L156` añade `utm_*` sobre la URL del tracker `trk.udemy.com`, donde se pierden tras la redirección en lugar de ir dentro del parámetro `ulp=`.
- **Propuesta de implementación:**
  1. Extraer un micro-componente cliente `TrackedAffiliateLink` reutilizable que envuelva `<a>` y llame a `trackPortalMetric({ eventType: 'affiliate_click', entitySlug: provider + ':' + id })` (siempre permitido sin cookies al no tener PII) + `sendSafeGAEvent`.
  2. Aplicarlo en `AdBanner.tsx`, `CourseAffiliate.tsx`, `AffiliateCourseCard.tsx` y `AmazonBooksWidget.tsx`.
  3. En `affiliates.ts#L18-L32`, inyectar los parámetros `utm_*` dentro de `courseOrSearchUrl` (antes de `ulp=`) en lugar de en el dominio wrapper de tracking.
- **KPI / Resultado esperado:** Visibilidad 100% real de clics por proveedor/tecnología en `/admin/metricas` incluso con usuarios sin consentimiento GA4.

---

### [M03-043] Limpiar código muerto en `AdBanner.tsx` (`linkedin-premium`, `BOOKS`) y ampliar `TECH_COURSE_MAP` a stacks clave
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L50-L66), [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L473-L562), [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L661-L663)
- **Situación actual (Evidencia verificada):** En `AdBanner.tsx`: (a) el array `BOOKS` (`L50-L66`) y la comprobación `ad.id.includes('books')` (`L579`) y `bookIndex` (`L241`) nunca se usan en el renderizado; (b) `L662` evalúa `ad.id === 'linkedin-premium'`, pero ningún elemento de `ADS` (`L68-L141`) tiene ese `id` (existe `'linkedin-learning'`); y (c) `TECH_COURSE_MAP` (`L473-L554`) solo cubre 10 claves y deja fuera tecnologías con mucho tráfico del portal (`kubernetes`, `nextjs`, `angular`, `vue`, `sql`, `azure`, `gcp`, `c#`, `terraform`, `ai`).
- **Propuesta de implementación:**
  1. Eliminar las variables muertas `BOOKS`, `bookIndex`, `ad.id.includes('books')` y corregir `ad.id === 'linkedin-premium'` por `ad.id === 'linkedin-learning'`.
  2. Ampliar `TECH_COURSE_MAP` con matching por límite de palabra (`\b`) para `kubernetes`, `nextjs`, `angular`, `vue`, `sql`, `azure`, `gcp`, `terraform` y `ia/ai` (evitando falsos positivos de subcadena como `'go'` dentro de `'django'` o `'mongodb'`!).
- **KPI / Resultado esperado:** Eliminación de fallos contextuales (como mostrar curso de Go en ofertas de Django/MongoDB) y mayor relevancia CTR en afiliados.

---

### [M03-044] Sincronizar `StickyDesktopAd.tsx` con `cookie_banner_visibility` y persistir cierre del usuario en `sessionStorage`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [StickyMobileAd.tsx](file:///home/raul/proyecto_empleo/frontend/components/StickyMobileAd.tsx#L54-L99), [StickyDesktopAd.tsx](file:///home/raul/proyecto_empleo/frontend/components/StickyDesktopAd.tsx#L13-L75)
- **Situación actual (Evidencia verificada):** `StickyMobileAd.tsx#L54-L69` escucha el evento `cookie_banner_visibility` y comprueba `dataset.cookieBannerOpen === '1'` para no solapar con el banner RGPD, pero `StickyDesktopAd.tsx#L13-L57` NO lo hace (pudiendo solaparse si se reabre el configurador de cookies). Además, en ambos componentes, cuando el usuario pulsa el botón `✕` (`StickyMobileAd#L95`, `StickyDesktopAd#L70`), el cierre dura solo hasta que navega a otra página (`useEffect` en `pathname` vuelve a programar el `setTimeout` de 2–3s y reabre el anuncio intrusivo en cada clic!).
- **Propuesta de implementación:**
  1. Persistir el cierre manual en `sessionStorage` (`sticky_mobile_ad_dismissed`, `sticky_desktop_ad_dismissed`) al pulsar `✕`, respetándolo durante toda la sesión de navegación.
  2. Añadir en `StickyDesktopAd.tsx` el mismo guard `cookie_banner_visibility` y `dataset.cookieBannerOpen === '1'` de `StickyMobileAd.tsx`.
  3. Añadir también `/empresa-dashboard`, `/afiliados-empresa`, `/informe-mercado-it`, `/gracias` y `/mi-perfil` a `EXCLUDED_PREFIXES` para no distraer flujos transaccionales o privados.
- **KPI / Resultado esperado:** Cero solapamientos con diálogos de privacidad, reducción de rebote por anuncios repetitivos tras cierre explícito y mejor UX en embudos de pago.

---

### [M03-045] Corregir desbordamiento horizontal `width: '728px'` en `AdBanner` `leaderboard` y evitar observers sin consentimiento
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L285-L414), [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L828-L861)
- **Situación actual (Evidencia verificada):** En `AdBanner.tsx#L847-L856`, la variante `leaderboard` de AdSense fija `style={{ display: 'inline-block', width: '728px', height: '90px' }}` con `data-full-width-responsive="false"`. En pantallas `< 768px` (móvil/tablet estrecho), ese `<ins>` de `728px` provoca recorte o desbordamiento de layout. Además, si el componente se renderiza con `shouldTryAdsense = true` y el usuario hace scroll rápido dentro de `rootMargin: '200px'` entrando y saliendo varias veces antes de que `adError` pase a `true`, `initializeAd()` se invoca en cada entrada de `IntersectionObserver` (`L342`) registrando múltiples `MutationObserver` y `setTimeout` de 3.5s sin limpiar los anteriores (`timer` y `observer` son variables locales reescritas en `L305, L322`).
- **Propuesta de implementación:**
  1. En `leaderboard` (`L847-L856`), usar contenedor responsivo (`w-full max-w-[728px]`, `min-h-[90px]` con `data-full-width-responsive="true"` en `< 768px` o ocultar `728x90` debajo de `md:`).
  2. Guardar `observerRef`, `timeoutRef` y desconectar cualquier `observer`/`timer` previo antes de crear nuevos dentro de `initializeAd()`, asegurando ejecución única por ciclo de `refreshKey`.
- **KPI / Resultado esperado:** Cero desbordamientos horizontales en móvil (`CLS = 0`), menor consumo de memoria en scroll largo y conteo limpio de impresiones AdSense.

---

### [M03-046] Eliminar parpadeo de hidratación en test A/B de `AffiliateCourseCard.tsx` sin cookies cuando no hay consentimiento
- **Prioridad:** `P3` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [AffiliateCourseCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/AffiliateCourseCard.tsx#L48), [AffiliateCourseCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/AffiliateCourseCard.tsx#L58-L72), [AffiliateCourseCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/AffiliateCourseCard.tsx#L83-L85)
- **Situación actual (Evidencia verificada):** `AffiliateCourseCard.tsx#L48` inicializa `ctaVariant` en `'A'` en SSR y en el primer render, pero en `useEffect` (`L69-L71`) cuando NO hay consentimiento analítico ejecuta `Math.random() < 0.5 ? 'A' : 'B'`, provocando un cambio repentino del texto del botón (`"Ver curso recomendado →"` -> `"Certificar mi stack (Udemy) →"`) tras la hidratación y cambiando de variante aleatoriamente en cada recarga sin consistencia. Tampoco reacciona a `cookie_consent_updated`.
- **Propuesta de implementación:**
  1. Cuando `!hasAnalyticsConsent()`, usar una asignación determinista derivada de `technology` (hash simple de longitud/código) o mantener `'A'` fija sin `Math.random()` en cliente, evitando flash tras hidratación y respetando ePrivacy/LSSI.
  2. Suscribir a `cookie_consent_updated` para habilitar persistencia en `localStorage` solo cuando el usuario acepte analítica.
- **KPI / Resultado esperado:** Cero flash de texto tras hidratación (`CLS` visual nulo) y datos A/B estadísticamente limpios.

---

### [M03-047] Soportar patrocinadores display directos (`79€/mes`) en `AdBanner.tsx` con prioridad sobre AdSense y sin ad-blockers
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L565-L756), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L158-L178)
- **Situación actual (Evidencia verificada):** Actualmente `AdBanner.tsx` solo alterna entre Google AdSense (cuando hay consentimiento publicitario + `NEXT_PUBLIC_ADSENSE_CLIENT_ID` configurado) y tarjetas estáticas de afiliados (`ADS` en `L68-L141`). No existe soporte para inyectar patrocinadores directos contratados a tarifa plana (`79€/mes` ofertados en `/publicidad`), que son inmunes a ad-blockers (al servirse como HTML nativo propio) y no dependen de cookies de terceros.
- **Propuesta de implementación:**
  1. Crear helper server/API cacheado en Redis (`GET /api/ads/active-sponsors` con TTL 5 min o prop desde Server Components) que lea de `display_sponsors WHERE status = 'activo' AND (expires_at IS NULL OR expires_at > NOW())` (ver `M03-030`).
  2. En `AdBanner.tsx`, dar prioridad 1 a patrocinadores directos activos (etiquetados `"Patrocinado · Marca"`, `rel="noopener noreferrer sponsored"`), prioridad 2 a AdSense (con consentimiento) y prioridad 3 a afiliados contextuales.
  3. Contabilizar impresiones y clics diarios del patrocinador en `trackPortalMetric` para entregar un mini-reporte de ROI al anunciante.
- **KPI / Resultado esperado:** Monetización directa de inventario 100% resistente a ad-blockers y al rechazo de cookies publicitarias (~2x–4x RPM frente a AdSense en tráfico tech).

---

### [M03-048] Ampliar `/afiliados-empresa` con totales, cierre de sesión, solicitud de liquidación (`>= 20€`) y badge visible de atribución en `/publicar-oferta`
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/afiliados-empresa/page.tsx#L223-L290), [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L66-L77), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L289-L330)
- **Situación actual (Evidencia verificada):** En `afiliados-empresa/page.tsx#L223-L290`, el afiliado autenticado ve su código y una tabla de referidos, pero: (a) no tiene botón de `"Cerrar sesión"` (a diferencia de `/empresa-dashboard`), (b) no ve tarjetas resumen con **Total ganado**, **Pendiente de cobro** y **Liquidado**, (c) no tiene cómo indicar su método de cobro o solicitar liquidación cuando acumula comisiones, y (d) en `PublishForm.tsx#L66-L77`, aunque `?ref=RECR-...` se guarda en `sessionStorage`, no se muestra al comprador ningún indicador visual de código aplicado ni caja opcional para introducirlo manualmente.
- **Propuesta de implementación:**
  1. Añadir en `afiliados-empresa/page.tsx` tarjetas de resumen financiero, botón de cierre de sesión (`logoutRecruiterSession`) y formulario/botón `"Solicitar liquidación"` cuando `pendingCents >= 2000` (enviando aviso seguro a admin + registrando estado en BD).
  2. Añadir columna opcional aditiva `payout_requested_at TIMESTAMP NULL` en `recruiter_affiliates` (`consolidate_production_schema.py`).
  3. En `PublishForm.tsx`, mostrar una píldora discreta `"Código partner aplicado: RECR-XXXX"` cuando `affiliateCode` esté activo (y campo colapsable opcional si no llegó por URL).
- **KPI / Resultado esperado:** Mayor activación y retención de reclutadores/partners B2B recomendando empresas y transparencia total para el referido.

---

### [M03-049] Centralizar URL de Platzi en `affiliates.ts` y auditar enlaces de afiliado rotos (404 silenciosos) vía agente
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L134-L140), [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L473-L554), [affiliates.ts](file:///home/raul/proyecto_empleo/frontend/lib/affiliates.ts#L1-L83)
- **Situación actual (Evidencia verificada):** En `AdBanner.tsx#L139`, la URL `'https://platzi.com/r/portalit/'` está hardcodeada directamente en el componente sin pasar por `affiliates.ts` ni variable de entorno. Además, varias URLs específicas de cursos en `AdBanner.tsx#L75-L91` y `L474-L553` (ej. `/course/rust-programming/`, `/course/php-with-laravel-for-beginners/`) son slugs estáticos de Udemy que pueden cambiar, ser retirados por el instructor o devolver 404 sin que nadie lo detecte durante meses, perdiendo comisiones.
- **Propuesta de implementación:**
  1. Añadir `getPlatziUrl(subid?)` en `frontend/lib/affiliates.ts` leyendo `NEXT_PUBLIC_PLATZI_AFFILIATE_URL` con fallback oficial seguro.
  2. Exportar el catálogo maestro de cursos afiliados desde `affiliates.ts` (fuente única compartida por `AdBanner`, `CourseAffiliate` y `AffiliateCourseCard`).
  3. Añadir chequeo periódico (1 vez/semana en el agente `watchdog` o script `backend/`, respetando `ssrf.py` y sin consumo LLM) de los destinos `ulp=` / URLs base para alertar por Telegram si alguno devuelve 404/410.
- **KPI / Resultado esperado:** Cero enlaces de afiliado rotos enviando tráfico pagado/orgánico a páginas 404.

---

### [M03-050] Alinear `StickyMobileAd.tsx` con `StickyDesktopAd.tsx` ocultando el faldón móvil cuando AdSense está inactivo
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [StickyMobileAd.tsx](file:///home/raul/proyecto_empleo/frontend/components/StickyMobileAd.tsx#L85-L113), [StickyDesktopAd.tsx](file:///home/raul/proyecto_empleo/frontend/components/StickyDesktopAd.tsx#L64)
- **Situación actual (Evidencia verificada):** En `StickyDesktopAd.tsx#L64`, el banner flotante comprueba `if (!isVisible || !adsenseClientId) return null;` para no molestar cuando AdSense no está activo. En cambio, `StickyMobileAd.tsx#L85` solo evalúa `if (!isVisible) return null;` sin comprobar `NEXT_PUBLIC_ADSENSE_CLIENT_ID` ni `isDummySlot` (`slotId` por defecto es `'3344556677'`). Como resultado, incluso sin AdSense configurado, tras 3 segundos aparece en móvil un faldón fijo de `104px` de alto tapando la parte inferior de la pantalla (`--bottom-sticky-offset: 104px`) para mostrar un enlace genérico de afiliado Udemy.
- **Propuesta de implementación:**
  1. Replicar la guarda de `StickyDesktopAd.tsx#L64` en `StickyMobileAd.tsx`: comprobar `const adsenseClientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;` y `slotId !== '3344556677'` (salvo que exista un patrocinador directo activo de `M03-047`), devolviendo `null` cuando no haya inventario display real.
  2. Garantizar que `--bottom-sticky-offset` permanece en `'0px'` cuando no se renderiza el componente.
- **KPI / Resultado esperado:** Recuperación de ~104px de viewport móvil útil y eliminación de fricción intrusiva en dispositivos pequeños cuando AdSense no está activo.
