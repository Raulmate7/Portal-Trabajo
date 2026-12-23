---
title: Post-Mortem — Permisos .next (EACCES), /newsletter SQL, IndexNow, RGPD y CI bloqueado
tags: [post-mortem, produccion, permisos, seo, rgpd, ci]
date: 2026-12-23
status: resuelto
---

# Post-Mortem: Incidencias abiertas en producción (2026-12-23)

## Resumen
Revisión completa y remediación de las alertas activas en `ecosierraserver` (`server_doctor`, `agent_events`, `portal-web.log`, `portal-agents.log` y exports de Google Search Console del 20-12).

## Causas raíz y arreglos aplicados
1. **`EACCES` masivo en `.next` (×2.264 líneas, 110 huellas):**
   - **Causa:** `portal-web.service` ejecuta Next.js como `portal-web`, pero el build manual del 21-12 dejó 6.448 archivos/carpetas propiedad de `ecosierra:ecosierra` (`755`/`644`) y sin `.next/server/route-cache`.
   - **Fix:** `chgrp portal-web` + `chmod g+rwX` en archivos propios de `ecosierra`, `g+s` (setgid) en `.next/server` y `.next/cache`, creación de `route-cache`/`fetch-cache` y reinicio de `portal-web.service`. Blindado `.github/workflows/deploy_server.yml` con `umask 0002`, `find -user "$MY_UID"` (sin `2>/dev/null || true`) y `g+s`.
2. **CI/CD bloqueado (despliegues automáticos parados desde el 21-12):**
   - **Causa:** `frontend/tests/lote2SeoConsolidation.test.ts:21` esperaba `cuantoGanaMatch[1].toLowerCase()` tras haberse actualizado `middleware.ts` a `canonicalRol`.
   - **Fix:** Actualizada la aserción en el test (y las de `deploy_server.yml` en `securityLowBatch5.test.ts`).
3. **Error SQL en `/newsletter` (`ER_BAD_FIELD_ERROR`):**
   - **Causa:** `frontend/app/newsletter/page.tsx:84` consultaba `is_verified`, columna inexistente en `subscribers`.
   - **Fix:** Cambiado a `WHERE status = 'active' AND is_active = TRUE`.
4. **IndexNow HTTP 403 (`UserForbiddedToAccessSite`):**
   - **Causa:** `frontend/app/api/indexnow-key/route.ts` leía `new URL(request.url).searchParams.get('key')`, que tras el rewrite `/:key.txt -> /api/indexnow-key?key=:key` en Next.js 15 devuelve `404`.
   - **Fix:** Leer `request.nextUrl.searchParams.get('key')` con fallback extrayendo el hash desde `request.nextUrl.pathname`.
5. **RGPD `retention:4` (`user_email_verifications`):**
   - **Causa:** `freshness.py` solo ejecutaba `cleanup_retention` los domingos, dejando tokens caducados (24h) hasta 7 días en BD.
   - **Fix:** Purga inmediata de la fila caducada (`deleted=1`, `0` pendientes) y cambio de `cleanup_retention` a ciclo **diario** en `freshness.py`.
6. **Ruido operativo en agentes (`enricher`, `RemoteOK`, ATS 404, Groq 400):**
   - `enricher.py`: `default_max_runs_per_day` subido de `24` a `48` (coste `0,00 €`, cuotas gratuitas) y `maint_inspector.py` ignora `agent_stale` si ya agotó su presupuesto diario.
   - `scout.py`: evita el falso warning `RemoteOK: no devolvió ofertas.` cuando el feed respondió sano con 0 ofertas en España.
   - `ats_boards.py`: migrados `travelperk -> ashby/perk`, `preply -> ashby/preply`, `cabify -> greenhouse/cabify`, `fever -> greenhouse/feverup`; retirados 4 tableros muertos (`flywire`, `clarityai`, `holded`, `factorial`).
   - `llm_router.py`: garantiza presencia de la palabra `JSON` en `messages` cuando usa `json_object` (exigencia de Groq que provocaba HTTP 400) y registra detalle redactado de errores 400.
   - Cerradas en `agent_events` las alertas ya resueltas `(435, 474, 476)`.

## Pendientes externos / manuales
- **Caída de impresiones GSC (14-12):** el desplome ocurrió 6 días antes de los Lotes SEO 1–10 (20–21/12). Verificación actual OK (`200`, `index, follow`, canonicals y `301`/`308` correctos, 0 errores 5xx). Solicitar *Validar corrección* en Search Console y vigilar recuperación.
- **Gemini HTTP 402 (`llm_router_degraded`):** `GEMINI_API_KEY` tiene créditos prepago agotados en Google AI Studio. Recargar o sustituir por clave Free Tier.
- **ToS `legal_sources` (404/403):** revisar manualmente las URLs oficiales de `workingnomads`, `wwr`, `tecnoempleo` y `remotive` (fail-closed `tdm.py`).
