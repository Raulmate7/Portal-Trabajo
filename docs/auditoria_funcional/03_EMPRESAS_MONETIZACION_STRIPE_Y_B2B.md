# Módulo 03 — Empresas, Monetización, Checkout Stripe y Productos de Pago

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Flujo de publicación (`/publicar-oferta`), checkout Stripe (`/api/checkout/*`), webhooks (`/api/webhooks/stripe`), `/panel-empresa`, `/patrocinar-newsletter`, `/talento-premium`, informes PDF (`/informe-mercado-it`), `/afiliados-empresa` y `/precios`.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **36** | **8** | **20** | **8** | **0** |

---

## Hallazgos Verificados

### `B2B-001` — [Severidad: P0] Checkout de ofertas destacadas desvía a PayPal sin verificación ni activación y deja muerto /api/checkout
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L103-L189)
- **Diagnóstico verificado:** Para planes de pago (`destacado_basico`, `destacado_pro`, `destacado_enterprise`), `PublishForm.tsx` llama a `submitSponsoredJob(formData)` (que inserta en `sponsored_jobs` con `status='pendiente'` y no crea fila en `jobs` porque `actions.ts:572,618` solo lo hace para `plan === 'basico'`) y luego redirige a `buildPayPalCheckoutUrl` con `returnUrl` hacia `/publicar-oferta?success=true&plan=...`. Al volver de PayPal, `PublishForm.tsx:171-189` muestra directamente "Pago completado con éxito — Tu oferta ha sido publicada y destacada" sin ninguna verificación de pago en servidor ni IPN/PDT, dejando la oferta sin publicar en `jobs` y `sponsored_jobs` en `'pendiente'`. Mientras tanto, `POST /api/checkout` (Stripe) queda completamente desconectado y sin uso.
- **Solución recomendada:** Conectar el envío de planes de pago en `PublishForm.tsx` directamente a `POST /api/checkout` (Stripe Checkout), validando la URL devuelta con `isSafeStripeRedirectUrl`, pasando `waiver_accepted`, `company_nif`, `company_fiscal_address` y `affiliate_code`, y verificando el parámetro `{CHECKOUT_SESSION_ID}` en el retorno antes de mostrar el estado de confirmación.

### `B2B-002` — [Severidad: P0] Atribución de afiliados B2B (?ref=RECR-...) rota de extremo a extremo en /publicar-oferta
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L36-L94)
- **Diagnóstico verificado:** `afiliados-empresa/page.tsx:98` genera enlaces de referido con formato `/publicar-oferta?ref=RECR-...`, pero `PublishForm.tsx` solo lee de `useSearchParams()` los parámetros `success`, `canceled`, `free`, `pending` y `plan`. Nunca lee `ref`, no lo persiste en estado/cookie ni lo envía a `POST /api/checkout` o `submitSponsoredJob`, imposibilitando que el webhook de Stripe (`webhooks/stripe/route.ts:452-512`) atribuya comisiones B2B.
- **Solución recomendada:** Leer `searchParams.get('ref')` en `PublishForm.tsx` (y opcionalmente guardarlo en una cookie HttpOnly vía Route Handler o `sessionStorage` con validación `/^RECR-[A-Z0-9]{4,12}$/i`) para enviarlo como `affiliate_code` en el payload a `POST /api/checkout`.

### `B2B-003` — [Severidad: P0] Patrocinios de newsletter pagados (newsletter_sponsors) nunca se envían en mailer.py ni notifican al admin
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L189-L200)
- **Diagnóstico verificado:** Cuando una empresa contrata el patrocinio de newsletter (49 € + IVA) vía `/api/checkout/newsletter`, `webhooks/stripe/route.ts:154-158` actualiza `newsletter_sponsors.status = 'aprobado'`, pero no envía email de confirmación al patrocinador, no notifica por Telegram al administrador, `/admin` no consulta `newsletter_sponsors` y `backend/mailer.py` jamás consulta `newsletter_sponsors` (solo lee ofertas destacadas de `jobs`). El patrocinador paga 49 € sin que su bloque editorial se envíe ni aparezca en ninguna cola operativa.
- **Solución recomendada:** Añadir en `webhooks/stripe/route.ts` notificación a Telegram Admin (sin PII innecesaria, solo ID/plan) y email transaccional al patrocinador solicitando su creatividad; exponer `newsletter_sponsors` en `/admin` y consultar en `backend/mailer.py` las campañas aprobadas pendientes de emisión marcándolas como enviadas en una nueva columna `sent_at` añadida de forma idempotente en `backend/consolidate_production_schema.py`.

### `B2B-004` — [Severidad: P0] Altas nuevas de Candidato Premium en webhook quedan sin confirmed_at ni marketing_accepted y no reciben alertas
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L203-L242)
- **Diagnóstico verificado:** En `checkout.session.completed` para `premium_candidate`, si el comprador no existía en `subscribers`, el `INSERT` de `webhooks/stripe/route.ts:222-235` omite las columnas `is_active`, `status`, `confirmed_at`, `consent_timestamp` y `marketing_accepted`. Según `backend/consolidate_production_schema.py:190-199`, `confirmed_at` queda `NULL` y `marketing_accepted` queda `FALSE`, por lo que la consulta de `backend/mailer.py:292-294` (`confirmed_at IS NOT NULL AND COALESCE(marketing_accepted, FALSE) = TRUE`) excluye de por vida al suscriptor de pago. Además, `/api/checkout/premium-candidate` no configura `subscription_data.metadata.email`, dejando `subscription.metadata?.email` vacío en `customer.subscription.deleted`.
- **Solución recomendada:** Actualizar el `INSERT` y `UPDATE` de `subscribers` en `webhooks/stripe/route.ts` para fijar `is_active = TRUE, status = 'active', confirmed_at = COALESCE(confirmed_at, NOW()), consent_timestamp = COALESCE(consent_timestamp, NOW()), marketing_accepted = TRUE` tras el pago verificado, y añadir `subscription_data: { metadata: { email: cleanEmail, type: 'premium_candidate' } }` en `frontend/app/api/checkout/premium-candidate/route.ts`.

### `B2B-005` — [Severidad: P0] Suscripción Candidato Premium (4,99 €/mes) carece de beneficios funcionales y de portal de autocancelación
- **Categoría:** Funcional
- **Esfuerzo:** L
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L250-L284)
- **Diagnóstico verificado:** `/precios` comercializa `Acceso Candidato Premium` (4,99 €/mes) prometiendo acceso 24h antes a ofertas, alertas push & email ilimitadas, calculadora de sueldos avanzada y soporte prioritario de CV, y `/aviso-legal` afirma que el usuario puede cancelar la suscripción directamente desde la plataforma. Sin embargo, ninguna consulta en `frontend/lib/jobs.ts`, `frontend/app/salarios/`, `frontend/app/mi-perfil/page.tsx` ni `backend/mailer.py` implementa prioridad o desbloqueo por `is_premium = TRUE`, ni existe botón/endpoint de Stripe Customer Portal para autocancelación.
- **Solución recomendada:** Implementar verificación real de `is_premium` en `mi-perfil` (estado de suscripción + endpoint autenticado hacia `stripe.billingPortal.sessions.create` para autocancelación conforme al Art. 108 bis TRLGDCU) y habilitar las ventajas reales prometidas (o alinear la oferta comercial en `/precios` con las capacidades realmente activas antes de aceptar cobros recurrentes).

### `B2B-006` — [Severidad: P0] Idempotencia de stripe_processed_events bloquea reintentos de Stripe tras errores 500 en cancelaciones, impagos y reembolsos
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L78-L104)
- **Diagnóstico verificado:** `webhooks/stripe/route.ts:81-84` inserta `event.id` en `stripe_processed_events` al principio de la petición y solo lo elimina en el `catch` de los casos A (`163`), B (`245`) y D (`544`). Si ocurre un error de BD y se devuelve HTTP 500 en `checkout.session.async_payment_failed` (`595`), `customer.subscription.deleted` (`639`), `invoice.payment_succeeded` (`666`), `invoice.payment_failed` (`706`) o `charge.refunded`/`charge.dispute.created` (`775`), el `event_id` permanece registrado y los reintentos posteriores de Stripe devuelven `200 { deduplicated: true }` (`line 98`) sin ejecutar nunca la revocación o desactivación.
- **Solución recomendada:** Extraer un helper transaccional o limpiar `DELETE FROM stripe_processed_events WHERE event_id = $1` en todos los bloques `catch` de errores recuperables (500) en `webhooks/stripe/route.ts`, o mover el registro de `stripe_processed_events` dentro de la misma transacción SQL que muta el estado del negocio.

### `B2B-007` — [Severidad: P0] Informe gratuito de /informe-mercado-it no envía el PDF prometido y falla por falta de TurnstileWidget
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L91-L121)
- **Diagnóstico verificado:** La tarjeta gratuita "Informe Resumido 2026" en `/informe-mercado-it` promete "Recibirás el PDF al instante en tu bandeja de entrada" y tras enviar el formulario muestra "Revisa tu bandeja de entrada para descargar el informe básico". Sin embargo, `handleFreeSubmit` solo llama a `subscribeUser` con `tech_keywords='reporte_mercado_2026'`, acción que no genera ni adjunta ningún PDF (solo envía un DOI genérico si `DOUBLE_OPT_IN_REQUIRED=true`). Además, la tarjeta no renderiza `<TurnstileWidget />`, por lo que `actions.ts:233-239` rechaza toda petición en producción con "Verificación anti-bot inválida o ausente".
- **Solución recomendada:** Añadir `<TurnstileWidget />` en el formulario gratuito de `informe-mercado-it/page.tsx`, enviar el `turnstileToken` a `subscribeUser` y generar/enviar realmente el resumen PDF (vía token firmado de descarga gratuita o adjunto tras confirmación DOI) cuando el alta provenga de `/informe-mercado-it`.

### `B2B-008` — [Severidad: P0] Checkout de informes de pago desvía a PayPal ignorando /api/checkout/report y omite Turnstile y payments_ledger
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L123-L157)
- **Diagnóstico verificado:** El checkout de pago en `informe-mercado-it/page.tsx:123-157` omite `POST /api/checkout/report` (Stripe) y redirige a PayPal (`buildPayPalCheckoutUrl`) sin token `tx` garantizado en retorno y con importe desajustado (`applyVat21: true` cobra 59,29 € en Enterprise pero `/api/checkout/report/verify` compara `gross < 49`, falla con 503 si falta `PAYPAL_IDENTITY_TOKEN`, no aplica la caducidad máxima de 48h al token PayPal en `verify/route.ts:189` y no registra el pago en `payments_ledger`). Tampoco incluye `<TurnstileWidget />`.
- **Solución recomendada:** Conectar `handlePaidCheckout` en `informe-mercado-it/page.tsx` a `POST /api/checkout/report` (Stripe Checkout) con `<TurnstileWidget />`, `waiver_accepted` y validación `isSafeStripeRedirectUrl`, unificando la caducidad de 48h y el registro en `payments_ledger` si se conserva PayPal como método secundario.

### `B2B-009` — [Severidad: P1] Reembolso de market_report no revoca descargas si no había descarga previa y /verify sigue emitiendo tokens
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L764-L766)
- **Diagnóstico verificado:** Ante `charge.refunded` o `charge.dispute.created` de un `market_report`, `webhooks/stripe/route.ts:764-766` ejecuta `UPDATE report_downloads SET download_count = COALESCE(max_downloads, 5) WHERE session_id = $1`. Como la fila en `report_downloads` solo se inserta de forma perezosa en la primera descarga (`download/route.ts:59-62`), si el cliente solicita reembolso antes de descargar el informe el `UPDATE` afecta a 0 filas; además `verify/route.ts:209` solo comprueba `session.payment_status !== 'paid'` (que en Stripe sigue siendo `'paid'` tras reembolsar) y no consulta `report_downloads`, permitiendo al usuario reembolsado verificar y descargar 5 veces gratis.
- **Solución recomendada:** Ejecutar un `INSERT INTO report_downloads (session_id, email, plan, download_count, max_downloads, last_downloaded_at) VALUES ($1, $2, $3, 5, 5, NOW()) ON DUPLICATE KEY UPDATE download_count = COALESCE(max_downloads, 5), max_downloads = 0` en el webhook de reembolso/disputa, y verificar en `/api/checkout/report/verify` que la sesión no haya sido reembolsada (`payment_intent` / `report_downloads`) antes de emitir tokens.

### `B2B-010` — [Severidad: P1] Reembolso/disputa en webhook desactiva is_premium en compras B2B y no revierte sponsored_jobs ni comisiones
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L758-L774)
- **Diagnóstico verificado:** En `charge.refunded` y `charge.dispute.created`, `webhooks/stripe/route.ts:768-773` ejecuta incondicionalmente `UPDATE subscribers SET is_premium = FALSE WHERE stripe_customer_id = $1` (o por `targetEmail`) sin comprobar que el reembolso pertenezca a `premium_candidate` (revocando la suscripción premium de un candidato si reembolsa una compra B2B con el mismo `customerId`). Adicionalmente, en reembolsos/disputas de `sponsored_job` (`760-761`), solo desactiva `jobs` pero deja `sponsored_jobs.status = 'aprobado'` y mantiene intacta la comisión pendiente en `recruiter_affiliates`.
- **Solución recomendada:** Limitar la revocación de `subscribers.is_premium = FALSE` únicamente cuando `session?.metadata?.type === 'premium_candidate'` o cuando el cargo provenga de una factura de suscripción (`Boolean((targetCharge as any).invoice)`), actualizar `sponsored_jobs.status = statusLabel` (`'reembolsado'`/`'disputa'`) y anular/marcar la comisión asociada en `recruiter_affiliates`.

### `B2B-011` — [Severidad: P1] getRecruiterJobs lee views_count en lugar de impressions_count dejando en 0 las métricas de /empresa-dashboard
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1055-L1066)
- **Diagnóstico verificado:** `POST /api/metrics/collect` (`route.ts:189`) incrementa la columna `jobs.impressions_count` en cada visualización de oferta, pero `getRecruiterJobs` en `frontend/app/actions.ts:1058` consulta `COALESCE(j.views_count, 0) AS impressions_count`. Ningún endpoint ni script incrementa `jobs.views_count` (solo `blog_posts.views_count`), por lo que `/empresa-dashboard` muestra permanentemente `0` impresiones y `0,00%` CTR a todos los reclutadores.
- **Solución recomendada:** Cambiar `COALESCE(j.views_count, 0) AS impressions_count` por `COALESCE(j.impressions_count, 0) AS impressions_count` en `getRecruiterJobs` (`frontend/app/actions.ts:1058`).

### `B2B-012` — [Severidad: P1] generateRecruiterLoginLink bloquea el login de empresas con ofertas pendientes/gratuitas y de afiliados B2B
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L983-L998)
- **Diagnóstico verificado:** `generateRecruiterLoginLink` (`actions.ts:985-997`) exige `SELECT COUNT(*) FROM sponsored_jobs WHERE company_email = $1 AND status = 'aprobado'`. Esto bloquea el acceso a `/empresa-dashboard` a empresas que enviaron ofertas gratuitas o en revisión (`status = 'pendiente'`, pese a que `getRecruiterJobs` tiene una tabla específica para mostrar solicitudes pendientes y aprobadas) y también bloquea a afiliados B2B sin ofertas patrocinadas aprobadas a los que `/afiliados-empresa:241` redirige expresamente a `/empresa-dashboard` para consultar sus comisiones.
- **Solución recomendada:** Permitir emitir el magic link en `generateRecruiterLoginLink` cuando exista al menos un registro para `company_email` en `sponsored_jobs` (cualquier estado) o `recruiter_email` en `recruiter_affiliates`, manteniendo el mensaje anti-enumeración uniforme.

### `B2B-013` — [Severidad: P1] Condición de carrera en login mágico de /empresa-dashboard y /afiliados-empresa por replaceState prematuro
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L52-L65)
- **Diagnóstico verificado:** En `empresa-dashboard/page.tsx:52-64` y `afiliados-empresa/page.tsx:26-62`, al entrar con `?email=...&token=...`, el `useEffect` ejecuta `window.history.replaceState` eliminando `email` y `token` de la URL antes de que termine la llamada asíncrona al Server Action (`getRecruiterJobs` o `registerRecruiterAffiliate`). En Next.js App Router, `replaceState` actualiza reactivamente `useSearchParams()`, disparando una segunda ejecución del `useEffect` por la rama `else` sin token antes de que se haya fijado la cookie `recruiter_session`, provocando una condición de carrera que puede dejar la vista como no autenticada.
- **Solución recomendada:** Mover `window.history.replaceState` al callback posterior a la resolución exitosa de `getRecruiterJobs(emailParam, tokenParam)` (y en `afiliados-empresa/page.tsx` tras `registerRecruiterAffiliate`), o proteger con un `useRef` para evitar la invocación redundante mientras la autenticación por token está en curso.

### `B2B-014` — [Severidad: P1] Comisiones de afiliados B2B bloquean la 2ª compra de una empresa y no registran plan ni importe del 20%
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L488-L511)
- **Diagnóstico verificado:** En `webhooks/stripe/route.ts:491-505`, la deduplicación de comisiones busca `WHERE affiliate_code = $1 AND referred_company_name = $2`. Esto impide registrar la comisión del 20% si la misma empresa referida publica una segunda o tercera oferta de pago (contradiciendo `/afiliados-empresa:128`: "el 20% de cada publicación realizada bajo tu recomendación"). Además, la tabla `recruiter_affiliates` no almacena `job_id`, `stripe_session_id`, `plan` ni `commission_cents`, imposibilitando calcular si la comisión pendiente corresponde al 20% de 9 €, 19 € o 49 €.
- **Solución recomendada:** Añadir columnas aditivas e idempotentes en `backend/consolidate_production_schema.py` a `recruiter_affiliates` (`job_id VARCHAR(255) NULL`, `stripe_session_id VARCHAR(255) NULL`, `plan VARCHAR(50) NULL`, `commission_cents INT NOT NULL DEFAULT 0`, índice único sobre `stripe_session_id`) y calcular el 20% de `session.amount_subtotal || session.amount_total` deduplicando por `job_id`/`stripe_session_id` en lugar de `referred_company_name`.

### `B2B-015` — [Severidad: P1] Falta restricción UNIQUE en recruiter_affiliates provocando códigos duplicados por concurrencia
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L275-L286)
- **Diagnóstico verificado:** `recruiter_affiliates` en `backend/consolidate_production_schema.py:276-286` no tiene índice único sobre `affiliate_code` (para el registro base) ni restricción única por reclutador. Ante dos peticiones concurrentes a `registerRecruiterAffiliate` (`actions.ts:1187-1216`) para el mismo correo nuevo, ambas superan el `SELECT ... LIMIT 1` e insertan dos códigos `RECR-XXXX` distintos para el mismo `recruiter_email`, fragmentando las futuras atribuciones.
- **Solución recomendada:** Separar en `backend/consolidate_production_schema.py` (o añadir columna/índice único idempotente sobre `(recruiter_email, referred_company_name)` / tabla maestra `recruiter_affiliate_accounts` con `UNIQUE(recruiter_email)` y `UNIQUE(affiliate_code)`) y envolver el alta en `registerRecruiterAffiliate` con `START TRANSACTION` + `FOR UPDATE` o `INSERT IGNORE` + `SELECT`.

### `B2B-016` — [Severidad: P1] Contradicción comercial y falta de selector de planes en /publicar-oferta (banner 0€ junto a planes de pago)
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L224-L243)
- **Diagnóstico verificado:** `/publicar-oferta` anuncia en su cabecera y bloque de planes "Fase de Lanzamiento · 100% Gratuito — Actualmente todas las publicaciones de empleo son totalmente gratuitas" y `PublishForm.tsx` carece de selector de planes en UI, fijando `selectedPlan = 'basico'`. Sin embargo, si el usuario llega desde `/precios` con `?plan=destacado_pro`, `PublishForm.tsx` sigue mostrando el banner verde "Publicación Gratuita · 0€" (`lines 234-242`) inmediatamente encima del formulario de pago, creando una contradicción grave que frena la conversión y confunde sobre el coste real.
- **Solución recomendada:** Sincronizar el copy de `publicar-oferta/page.tsx` y `PublishForm.tsx` con `JOB_PRICING_PLANS`, añadiendo un selector interactivo de los 4 planes (`basico` y los 3 destacados) y mostrando el banner/resumen dinámico acorde al `selectedPlan` activo.

### `B2B-017` — [Severidad: P1] Divergencia de tarifas, canales prometidos y planes fantasma entre /reclutadores, /precios, pricingPlans.ts y mailer.py
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/reclutadores/page.tsx#L19-L48)
- **Diagnóstico verificado:** Existen múltiples discrepancias entre páginas B2B y la configuración real: `reclutadores/page.tsx:28` (incluido en el FAQPage JSON-LD indexable) afirma "planes destacados desde 19€ y 39€" cuando `pricingPlans.ts` define 9 € (`destacado_basico`), 19 € (`destacado_pro`) y 49 € (`destacado_enterprise`); `precios/page.tsx:233` y `reclutadores/page.tsx:44` prometen difusión en LinkedIn, Threads, Mastodon y Twitter aunque las integraciones sociales están deshabilitadas; `precios/page.tsx:194` promete "Alerta push inmediata" en `Destacado Pro` no reflejada en `pricingPlans.ts:31`; y `backend/mailer.py:195` filtra por un plan inexistente `'destacado_premium'`.
- **Solución recomendada:** Alinear los textos y JSON-LD de `reclutadores/page.tsx` y `precios/page.tsx` con `JOB_PRICING_PLANS` de `frontend/lib/pricingPlans.ts` (9 €/15d, 19 €/30d, 49 €/30d) y con los canales realmente activos (web, Telegram y newsletter semanal), y limpiar `'destacado_premium'` en `backend/mailer.py:195`.

### `B2B-018` — [Severidad: P1] Inconsistencias de validación Zod y falta de verificación server-side de privacidad/desistimiento en /api/checkout
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L33-L120)
- **Diagnóstico verificado:** Las validaciones difieren entre capas: `PublishForm.tsx` exige `job_title >= 5`, `job_description >= 50` y `job_salary <= 80`; `submitSponsoredJob` (`actions.ts:468-482`) exige `>= 3` y `>= 20` y fija `category = 'Otros'` (`630`); mientras `POST /api/checkout` (`checkout/route.ts:35-48,114-119`) acepta `description_snippet` vacío, trunca silenciosamente la descripción a 2000 caracteres y el salario a 60 caracteres, y no exige `privacy_accepted` ni `waiver_accepted` (renuncia al desistimiento Art. 103.m TRLGDCU) en el servidor.
- **Solución recomendada:** Compartir un esquema Zod único para ofertas en `frontend/lib/` (o unificar umbrales, exigir `privacy_accepted === true` y `waiver_accepted === true` en `POST /api/checkout`, alinear `salary` a 80 chars y validar longitudes en lugar de truncar silenciosamente), y permitir seleccionar `category` válida en el formulario.

### `B2B-019` — [Severidad: P1] Datos fiscales obligatorios (NIF y domicilio fiscal) en PublishForm se descartan sin guardarse en BD
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L574-L591)
- **Diagnóstico verificado:** `PublishForm.tsx:110-114` exige obligatoriamente `company_nif` y `company_fiscal_address` (>=5 caracteres) para planes de pago alegando facturación legal (RD 1619/2012) y los añade a `formData`, pero `sponsoredJobSchema` (`actions.ts:468-482`) y la tabla `sponsored_jobs` (`consolidate_production_schema.py:212-228`) no contemplan ni guardan ambos campos, perdiendo los datos fiscales introducidos por el cliente.
- **Solución recomendada:** Añadir columnas aditivas `company_nif VARCHAR(50) NULL` y `company_fiscal_address VARCHAR(300) NULL` a `sponsored_jobs` en `backend/consolidate_production_schema.py` y persistirlas/validarlas en `submitSponsoredJob` y en el flujo de checkout.

### `B2B-020` — [Severidad: P1] company_email opcional en /api/checkout rompe la vinculación de sponsored_jobs y el acceso a /empresa-dashboard
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L33-L163)
- **Diagnóstico verificado:** En `POST /api/checkout` (`route.ts:35,88-90`), `company_email` es opcional; si falta o falla `EMAIL_REGEX`, `customer_email` queda `undefined` y `metadata.company_email` vacío. Posteriormente en `webhooks/stripe/route.ts:379-388`, si el pago se realiza con otra tarjeta/email de administración financiera distinto al correo del reclutador o `payerEmail` llega vacío, la fila en `sponsored_jobs` se omite o queda vinculada a otro correo, impidiendo al reclutador autenticarse en `/empresa-dashboard`. Además `company_phone` se desestructura en `route.ts:33` pero nunca se guarda.
- **Solución recomendada:** Exigir `company_email` válido como campo obligatorio en `POST /api/checkout`, guardar la solicitud inicial en `sponsored_jobs` con `company_email` y `company_phone` antes de crear la sesión Stripe (vinculada por `jobId` y `stripe_session_id`), y priorizar `session.metadata?.company_email` al actualizar/vincular `sponsored_jobs` en el webhook.

### `B2B-021` — [Severidad: P1] Ofertas pagadas no marcan moderation_status='auto_paid' y success_url de Stripe omite session_id
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L361-L371)
- **Diagnóstico verificado:** `POST /api/checkout` inserta la oferta en `jobs` sin especificar `moderation_status`, tomando el valor por defecto `'auto_scraper'` (`consolidate_production_schema.py:945`), y el webhook (`webhooks/stripe/route.ts:362-370`) la activa sin establecer `moderation_status = 'auto_paid'` (contrario al contrato de `monetizacion_y_moderacion.md`). Asimismo, `success_url` (`checkout/route.ts:155`) no incluye `session_id={CHECKOUT_SESSION_ID}`, impidiendo a `/publicar-oferta` verificar el estado real del pago en Stripe o enlazar al `/empresa-dashboard`.
- **Solución recomendada:** Establecer `moderation_status = 'auto_paid'` al activar la oferta pagada en `webhooks/stripe/route.ts:362-370`, e incluir `session_id={CHECKOUT_SESSION_ID}` en `success_url` de `POST /api/checkout` junto con un endpoint de verificación ligero o enlace directo a `/empresa-dashboard` en la pantalla de éxito.

### `B2B-022` — [Severidad: P1] /publicidad ignora los parámetros ?success=true y ?canceled=true tras regresar de Stripe Checkout
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx#L8-L54)
- **Diagnóstico verificado:** `POST /api/checkout/newsletter` configura `success_url` a `/publicidad?success=true&sponsor_id=${sponsorId}` y `cancel_url` a `/publicidad?canceled=true` (`newsletter/route.ts:104-105`), pero `frontend/app/publicidad/page.tsx` no lee `useSearchParams()` ni muestra ningún banner de confirmación de compra ni aviso de pago cancelado. El anunciante vuelve de Stripe viendo exactamente el mismo formulario vacío de compra.
- **Solución recomendada:** Leer `success` y `canceled` mediante `useSearchParams()` (envuelto en `<Suspense>`) en `frontend/app/publicidad/page.tsx` para mostrar un estado de confirmación con próximos pasos tras el pago y un aviso claro si el checkout fue cancelado.

### `B2B-023` — [Severidad: P1] Inconsistencia fiscal de IVA (+21%) en STRIPE_AUTOMATIC_TAX y texto legal contradictorio en /informe-mercado-it
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L364-L378)
- **Diagnóstico verificado:** En `checkout/route.ts:139`, `checkout/newsletter/route.ts:89` y `checkout/report/route.ts:63`, el cobro de IVA mediante `automatic_tax: { enabled: true }` depende de `STRIPE_AUTOMATIC_TAX === 'true'`, enviando `unit_amount` neto (900, 1900, 4900 céntimos); si la variable falta en entorno, Stripe cobra 0 % de IVA pese a anunciar `+21% IVA` en `/precios` y `/publicidad`. En paralelo, `informe-mercado-it/page.tsx:375` declara "Precios finales con IVA incluido" en el checkbox legal incluso cuando está seleccionado el plan Enterprise ("49€ + IVA").
- **Solución recomendada:** Hacer dinámico el texto legal de IVA en `informe-mercado-it/page.tsx:375` según `reportType` (`'full'` IVA incluido vs `'enterprise'` +21% IVA) y garantizar en Stripe Checkout mediante `tax_rates` explícitos o fallo controlado (`fail-closed`/healthcheck) cuando `STRIPE_AUTOMATIC_TAX` no esté habilitado en producción para productos B2B sujetos a IVA.

### `B2B-024` — [Severidad: P1] /api/checkout/report/download incumple el CSV histórico de 12 meses y el desglose por ciudades prometidos
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L126-L172)
- **Diagnóstico verificado:** `/informe-mercado-it:318-320` promete para la edición Enterprise (49 € + IVA) "dataset completo en CSV con el histórico de salarios brutos... de los últimos 12 meses" y para la edición Completa (9,99 €) "segmentación por 7 ciudades, tablas de negociación laboral y consejos de contratación". Sin embargo, `GET /api/checkout/report/download` solo soporta `format=json` o PDF (`buildSimplePdfBuffer`), sin ningún exportador CSV; el PDF Completo solo muestra 6 agregados globales y listas de claves (`TECH_DETAILS`/`DISPLAY_CITIES`) sin desglose por ciudad ni negociación, y la versión Enterprise solo consulta las 20 tecnologías actuales sobre ofertas activas (`LIMIT 5000`), nunca 12 meses históricos. Además, `webhooks/stripe/route.ts:295` etiqueta el enlace PDF como "(JSON Oficial)".
- **Solución recomendada:** Implementar el exportador `?format=csv` (con `escapeCsvCell`) para el plan `enterprise` incluyendo datos históricos de los últimos 12 meses (`is_active = TRUE OR expired_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)`), añadir desglose real por ciudad y tecnología en el plan `full`, y corregir el texto del botón en `webhooks/stripe/route.ts:295` para indicar descarga PDF/JSON según corresponda.

### `B2B-025` — [Severidad: P1] La cuota de 5 descargas de report_downloads se consume antes de generar el PDF/JSON y se pierde ante errores 500
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/download/route.ts#L54-L100)
- **Diagnóstico verificado:** `GET /api/checkout/report/download` (`lines 55-96`) inserta o incrementa `report_downloads.download_count` en la base de datos ANTES de invocar `getOrComputeSalaryStats()`, las 20 consultas paralelas `calculateSalaryStats()` de Enterprise (`lines 145-150`) y `buildSimplePdfBuffer()`. Si cualquier consulta o la compilación del informe falla devolviendo HTTP 500 (`line 183`), el cliente pierde irreversiblemente uno de sus 5 intentos permitidos sin haber descargado el archivo.
- **Solución recomendada:** Mover la comprobación de cuota (`SELECT download_count, max_downloads`) al inicio sin incrementar aún el contador, generar el buffer PDF/JSON/CSV completo primero y ejecutar el incremento atómico (`UPDATE ... WHERE download_count < COALESCE(max_downloads, 5)`) justo antes de devolver la respuesta 200 (o revertirlo en caso de excepción).

### `B2B-026` — [Severidad: P1] /talento-premium redirige incondicionalmente a / mientras mailer.py lo sigue enviando en cada newsletter
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/talento-premium/page.tsx#L52-L56)
- **Diagnóstico verificado:** `TalentoPremiumPage` (`frontend/app/talento-premium/page.tsx:54`) ejecuta `redirect('/')` de forma incondicional desactivando el acceso a `PremiumForm` y `submitPremiumLead`, pero `backend/mailer.py:427` sigue enviando enlaces con UTM hacia `/talento-premium` en todas las newsletters semanales, provocando que los candidatos interesados aterricen silenciosamente en la portada sin contexto ni formulario.
- **Solución recomendada:** Retirar o sustituir el enlace `/talento-premium` en `backend/mailer.py:427` (y en cualquier CTA activo) mientras el programa esté pausado, o sustituir `redirect('/')` por una página informativa de lista de espera/estado cerrado con enlace a `/precios` o `/alertas-mercado`.

### `B2B-027` — [Severidad: P1] Pagos asíncronos fallidos (status='failed') suman como ingresos positivos por producto en /api/admin/metricas
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L315-L325)
- **Diagnóstico verificado:** Ante `checkout.session.async_payment_failed`, `webhooks/stripe/route.ts:575-585` registra un apunte en `payments_ledger` con `status = 'failed'` y `amountGrossCents = Number(session.amount_total || 0)` (importe positivo, p. ej. 1900 o 4900 céntimos). Sin embargo, en `frontend/app/api/admin/metricas/route.ts:316-324` la consulta `ledgerByProductRes` suma `SUM(amount_gross_cents)` y `SUM(amount_net_cents)` agrupando por `provider, product_line` SIN excluir `status = 'failed'`, inflando los ingresos por producto en `/admin/metricas` con pagos fallidos.
- **Solución recomendada:** Filtrar `AND status != 'failed'` (o usar `CASE WHEN status IN ('succeeded', 'refunded', 'disputed') THEN ... ELSE 0 END`) en `ledgerByProductRes` de `frontend/app/api/admin/metricas/route.ts:316-325` y en la vista `v_ai_revenue_monthly` de `backend/consolidate_production_schema.py:920-934`.

### `B2B-028` — [Severidad: P1] Purga de borradores en checkout y freshness.py borra ofertas de pago expiradas o reembolsadas rompiendo /empresa-dashboard
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L97-L102)
- **Diagnóstico verificado:** Tanto `POST /api/checkout` (`route.ts:98-101`, >24h) como `backend/agents/freshness.py:226-235` (>48h) ejecutan `DELETE FROM jobs` sobre cualquier oferta con `is_active = FALSE`, `is_featured = FALSE` y `plan != 'basico'` (`plan LIKE 'destacado_%'`). Esto elimina físicamente de `jobs` las ofertas de pago que ya expiraron (45d + fin de destacado) o fueron reembolsadas/disputadas, rompiendo el `INNER JOIN` por `s.job_id = j.id` de `/empresa-dashboard` (`actions.ts:1061-1062`), borrando sus métricas de impresiones/clics y destruyendo sus tombstones SEO (`410`/`301`).
- **Solución recomendada:** Restringir el borrado de borradores abandonados en `checkout/route.ts:99` y `freshness.py:226-235` únicamente a registros que nunca llegaron a activarse o pagarse (p. ej. `AND expired_at IS NULL AND archived_reason IS NULL AND stripe_session_id IS NULL` y sin coincidencia en `sponsored_jobs` con `status != 'pendiente'`).

### `B2B-029` — [Severidad: P2] /api/checkout no valida longitud máxima de company_email frente al límite de 500 chars de metadata Stripe
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L87-L91)
- **Diagnóstico verificado:** A diferencia de `newsletter/route.ts`, `premium-candidate/route.ts` y `report/route.ts` (que acotan `email` a 120 chars), `POST /api/checkout` (`route.ts:40-48,88-90`) no valida la longitud máxima de `company_email` ni trunca el valor enviado a `customer_email` y `metadata.company_email` (límite estricto de 500 caracteres por valor en metadata de Stripe). Un email largo válido según `EMAIL_REGEX` provoca un error 400 de Stripe API tras haber insertado ya la fila en `jobs`.
- **Solución recomendada:** Añadir validación explícita `company_email.trim().length <= 150` antes de insertar en `jobs` en `frontend/app/api/checkout/route.ts`, alineada con el límite de `sponsoredJobSchema`.

### `B2B-030` — [Severidad: P2] Webhook de Stripe y aprobación admin envían URLs 404 (/empleos/...) a IndexNow en lugar de /trabajos/
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L525-L533)
- **Diagnóstico verificado:** Tras confirmar el pago en Stripe (`webhooks/stripe/route.ts:527`) o aprobar una oferta manual (`api/admin/jobs/route.ts:200`), ambos endpoints envían a IndexNow la URL `${BASE_URL}/empleos/${slugify(category)}`. Sin embargo, no existe ninguna ruta `/empleos/*` en `frontend/app/` ni redirección en `frontend/next.config.ts` (la ruta real de categorías es `/trabajos/[sector]`), enviando URLs 404 a los motores de búsqueda.
- **Solución recomendada:** Corregir la ruta enviada a IndexNow en `webhooks/stripe/route.ts:527` y `api/admin/jobs/route.ts:200` a `${BASE_URL}/trabajos/${slugify(category)}`.

### `B2B-031` — [Severidad: P2] pdfGenerator.ts convierte guiones Unicode en espacios y desborda títulos a 13pt fuera del margen A4
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [pdfGenerator.ts](file:///home/raul/proyecto_empleo/frontend/lib/pdfGenerator.ts#L4-L78)
- **Diagnóstico verificado:** `encodeWinAnsiPdfText` en `frontend/lib/pdfGenerator.ts:11-21` convierte a espacio en blanco cualquier carácter Unicode fuera de ASCII / `0xA0-0xFF` (salvo `€`), destruyendo el guion largo `—` (`U+2014`) usado en el título de `download/route.ts:103` y caracteres tipográficos de salarios o descripciones. Además, `wrapLines` corta a 88 caracteres fijos aunque la línea 0 usa fuente `13 Tf` (`line 69`), provocando desbordamiento horizontal fuera de la página A4 (`595pt` de ancho) en títulos largos.
- **Solución recomendada:** Normalizar en `encodeWinAnsiPdfText` caracteres habituales (`—`/`–` -> `-`, comillas tipográficas -> `'`/`"`, viñetas `•` -> `*`) y mapear los puntos WinAnsi `0x80-0x9F`, además de reducir `maxChars` de la línea de título a ~64 caracteres cuando se renderiza a `13 Tf`.

### `B2B-032` — [Severidad: P2] /empresa-dashboard genera redirecciones 308 por usar UUID, oculta featured_expires_at y carece de renovación
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L261-L303)
- **Diagnóstico verificado:** En `empresa-dashboard/page.tsx:281`, los enlaces a las ofertas usan `/job/${job.id}` (UUID en crudo) en lugar del slug SEO canónico, obligando a `job/[id]/page.tsx:543-546` a ejecutar una redirección `308 Permanent Redirect` en cada clic. Asimismo, `getRecruiterJobs` no recupera `plan`, `is_featured` ni `featured_expires_at`, por lo que el panel no informa a la empresa cuántos días restan de su promoción destacada ni ofrece botón de renovación/destaque o edición/cierre de vacante.
- **Solución recomendada:** Devolver `title_es`, `location`, `plan`, `is_featured` y `featured_expires_at` en `getRecruiterJobs`, construir enlaces con `getJobSlug(job)` en `empresa-dashboard/page.tsx`, mostrar el estado de promoción/fecha de caducidad y añadir un CTA directo hacia `/publicar-oferta?plan=destacado_pro` (o renovación directa).

### `B2B-033` — [Severidad: P2] Falta de metadata/noindex en /empresa-dashboard y carencias de htmlFor y role='alert' en formularios B2B
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L163-L192)
- **Diagnóstico verificado:** `/empresa-dashboard` es un Client Component sin `layout.tsx` propio (a diferencia de `/precios`, `/publicidad`, `/afiliados-empresa` e `/informe-mercado-it`), heredando metadatos genéricos y careciendo de `robots: { index: false, follow: false }`. Además, los inputs de `empresa-dashboard/page.tsx:180-190` y `publicidad/page.tsx:183-203` no asocian `<label htmlFor>` con `id` en los campos, y los mensajes de error en `empresa-dashboard:164`, `precios:328`, `publicidad:241` y `afiliados-empresa:210` carecen de `role="alert"`.
- **Solución recomendada:** Añadir `frontend/app/empresa-dashboard/layout.tsx` con `title`, `canonical` y `robots: { index: false, follow: false }`, asociar `htmlFor`/`id` en todas las etiquetas de formulario de `/empresa-dashboard` y `/publicidad`, y añadir `role="alert"` en los contenedores de error de los formularios B2B.

### `B2B-034` — [Severidad: P2] /alertas-mercado muestra alertas estáticas ficticias bajo esquema Dataset 'en tiempo real'
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/alertas-mercado/page.tsx#L25-L76)
- **Diagnóstico verificado:** `/alertas-mercado` se presenta como "Monitor de Tendencias en Tiempo Real" con marcado JSON-LD `Dataset`, pero las tres tarjetas principales proceden de `STATIC_ALERTS` (`lines 47-75`) con cifras inventadas ("+45% este mes", "62.000€", "Hace 2 días/4 días/6 días") que nunca cambian. Además, `getMarketAlertsData()` (`lines 28-32`) cuenta ofertas `WHERE is_active = TRUE` sin excluir `pending_ai`/`flagged_ai` ni considerar `work_mode = 'remote'`.
- **Solución recomendada:** Calcular dinámicamente las tendencias en `getMarketAlertsData()` comparando la ventana de los últimos 7 días frente a los 7 días previos sobre `jobs` moderadas (`moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected')`) y `work_mode = 'remote'`, o retirar las fechas relativas ficticias de `STATIC_ALERTS`.

### `B2B-035` — [Severidad: P2] paymentsLedger mapea tipos vacíos como sponsored_job y silencia fallos de escritura contable
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [paymentsLedger.ts](file:///home/raul/proyecto_empleo/frontend/lib/paymentsLedger.ts#L43-L91)
- **Diagnóstico verificado:** `mapStripeMetadataToProductLine` (`paymentsLedgerPure.ts:23`) asigna `'sponsored_job'` por defecto cuando `rawType` está vacío o es `undefined`, contaminando la contabilidad de ofertas patrocinadas si llega una sesión Stripe sin `metadata.type`. Asimismo, `recordPaymentLedgerEntry` (`paymentsLedger.ts:69-91`) sobrescribe importes en `ON DUPLICATE KEY UPDATE` sin actualizar `metadata_json`/`product_line` y silencia cualquier fallo SQL con `console.error`, creando divergencias silenciosas frente a `stripe_processed_events`.
- **Solución recomendada:** Devolver `'other'` en `mapStripeMetadataToProductLine` cuando `rawType` falte (`return 'other'`), actualizar `metadata_json` y `product_line` en `ON DUPLICATE KEY UPDATE` (o evitar colisiones), y emitir `logSecurityEvent('SECURITY_WARNING', 'ledger_write_failed', ...)` si falla la escritura en `payments_ledger`.

### `B2B-036` — [Severidad: P2] affiliates.ts comparte el mismo ID Impact entre Coursera y LinkedIn Learning y CourseAffiliate duplica lógica Udemy sin ulp=
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [affiliates.ts](file:///home/raul/proyecto_empleo/frontend/lib/affiliates.ts#L34-L52)
- **Diagnóstico verificado:** En `frontend/lib/affiliates.ts:34-52`, `getCourseraUrl` y `getLinkedinLearningUrl` utilizan exactamente los mismos IDs numéricos de campaña/programa Impact (`1164968/14726`), por lo que al menos uno de los dos constructores apunta a una campaña ajena/errónea al activar `NEXT_PUBLIC_*_AFFILIATE_ID`. Adicionalmente, `CourseAffiliate.tsx:1-22,94` duplica la lógica de enlaces Udemy en lugar de reutilizar `getUdemyUrl` de `affiliates.ts` y deja el enlace secundario (`CV_BUILDER_LINK`) sin parámetro `ulp=` ni `subId1`.
- **Solución recomendada:** Parametrizar los IDs de campaña/programa de Impact por proveedor (variables específicas para Coursera y LinkedIn Learning con validación antes de construir la URL `pxf.io`) y refactorizar `CourseAffiliate.tsx` para delegar en `getUdemyUrl(..., 'course_affiliate_cta')` con URL de destino explícita.
