---
title: Cierre de Auditoría Profunda de Seguridad (72 hallazgos)
tags: [postmortem, seguridad, hardening, sre]
updated: 2026-12-06
status: cerrado
---

# Post-Mortem: Cierre de Auditoría de Seguridad y Hardening en Producción (SEC-2026-001..072)

- **Fecha / Hora:** 2026-12-06 01:40 (Europe/Madrid)
- **Componente / Agente afectado:** `frontend` (Next.js 15), `backend` (agentes y scrapers), `ecosierraserver` (`nginx`, `mysql`, `redis-server`, `cloudflared`, `portal-web`, `portal-agents`), `.github/workflows` (`ci.yml`, `deploy_server.yml`).
- **Severidad:** `P0` / `P1` (remediación integral de 6 críticas, 22 altas, 31 medias y 13 bajas).
- **Síntoma observable:** Auditoría profunda inicial detectó 72 hallazgos en infraestructura, autenticación, pagos/RGPD, XSS/SSRF, agentes LLM y supply chain. Durante el despliegue final (`12b2560`), `deploy_server.yml` falló inicialmente por falta de la clave ED25519 en `SSH_KNOWN_HOSTS` y, tras corregirla, `/api/health/deep` devolvió `503 {"error":"Health check secret not configured"}` porque `portal-web` (usuario dedicado `portal-web`) perdió lectura sobre `frontend/.env.local`.
- **Causa raíz:**
  1. Deuda acumulada de configuración heredada (puertos UFW/SSH/MySQL, Redis sin `requirepass`, `cloudflared` como `root`, ausencia de `RESEND_API_KEY` y registros DNS cPanel/Raiola con DMARC `quarantine`).
  2. Los scripts `apply_medias_s3_server.sh` y `apply_bajas_s4_server.sh` aplicaban `chown ecosierra:ecosierra` y `chmod 0600` sobre `frontend/.env.local`, bloqueando la lectura al usuario `portal-web` de `portal-web.service`.
  3. Faltaba `ensure_column("jobs", "updated_at", ...)` en `backend/consolidate_production_schema.py` para `sitemap.xml/route.ts`.
- **Fix aplicado:**
  - Código y workflows (`89873ae`, `12b2560`): remediados los 72 hallazgos (`scrypt` + 2FA, `__Host-` cookies, `PooledLocalRedisClient` `MULTI/EXEC`, validaciones Zod/URL/SSRF/Markdown, `Cache-Control: private, no-store`, SHAs pinados en CI/CD, `StrictHostKeyChecking=yes`, `jobs.updated_at` aditivo).
  - Servidor `ecosierraserver`: restaurado `0640 ecosierra:portal-web` en `frontend/.env.local` (y corregido en ambos scripts de hardening), `cloudflared.service` endurecido bajo usuario `cloudflared` (`ProtectSystem=strict`, `/etc/cloudflared/token` `0640`), `redis-server` con `requirepass` (`NOAUTH` verificado), `server_tokens off`, `avahi-daemon`/`xrdp` deshabilitados, `RESEND_API_KEY` y `DOUBLE_OPT_IN_REQUIRED=true` configurados, `SSH_KNOWN_HOSTS` actualizado en GitHub.
  - DNS Cloudflare (`portalempleoit.com`): eliminados 20+ registros heredados de cPanel/Raiola, configurado `SPF` `v=spf1 -all`, `_dmarc` en `p=reject; sp=reject;` y registros de Resend (`rsend`, `send`, `resend._domainkey`) verificados en vivo.
  - Despliegue verificado: `CI Workflow` (`47585469690`) y `Deploy to ecosierraserver` (`47585682987`) en `success`.
- **Prevención / Test añadido:**
  - Suites permanentes: `frontend/tests/securityCritical.test.ts`, `securityHighBatch2.test.ts`, `securityHighAndMedBatch3.test.ts`, `securityMediumBatch4.test.ts`, `securityLowBatch5.test.ts` (24/24 en verde), `test:2fa` (6/6), `test:metrics` (6/6) y `backend/tests/test_security_high.py`, `test_security_medium_batch4.py`, `test_phase1..5` (82/82).
  - Scripts `apply_medias_s3_server.sh` y `apply_bajas_s4_server.sh` blindados para preservar siempre `0640 ecosierra:portal-web` en `frontend/.env.local`.
