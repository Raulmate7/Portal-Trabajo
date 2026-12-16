---
title: Pipeline CI/CD con Auto-Rollback y Backups 3-2-1 en Cloudflare R2
tags: [arquitectura, cicd, backups, r2, tailscale]
updated: 2026-12-16
status: activo
---

# 🚀 CI/CD Autónomo y Backups 3-2-1 (`0,00 €`)

Volver a [[00_INDICE]].

## 1. Pipeline CI/CD (`.github/workflows/`)
- **Workflow legado desactivado:** `deploy_cpanel.yml` ya no se ejecuta automáticamente en `push` a `main` (Raiola cPanel no aloja el portal).
- **CI (`.github/workflows/ci.yml`):** Se ejecuta en `push` y `pull_request` sobre `main`:
  1. **Frontend (`build-and-test`, `frontend/`):** `npm ci`, `npm audit --audit-level=high`, `npm run lint`, `npx tsc --noEmit`, `npm run test:coverage` (descubrimiento automático sobre `frontend/tests/*.test.ts` + suites focalizadas `test:2fa`, `test:metrics`, `test:affiliates`, `test:security-legal`, `test:security` con cobertura Node en `$GITHUB_STEP_SUMMARY`) y `npm run build`.
  2. **E2E Smoke (`e2e-smoke`, `frontend/tests/e2e/`):** Ejecución headless de Chromium con Playwright (`npx playwright test`) verificando Home/búsqueda, `CookieBanner` RGPD + beacon sin cookies, `/admin` 2FA determinista y `/precios` + `/publicar-oferta`.
  3. **Backend (`backend-tests`, `backend/`):** Instalación de `requirements.txt` y `requirements-dev.txt`, auditoría de CVEs con `pip-audit -r requirements.txt`, comprobación estática `pyrefly check` y ejecución de `pytest backend/tests -v --cov=backend/logic --cov=backend/agents --cov-report=term-missing`.
- **CD (`deploy_server.yml`):** Se dispara tras éxito del CI en `main` (o manual):
  1. Conecta efímeramente a la tailnet mediante `tailscale/github-action` (`TAILSCALE_OAUTH_CLIENT_ID` / `TAILSCALE_OAUTH_SECRET` con tag `tag:ci`).
  2. En `ecosierraserver` (`/var/www/proyecto_empleo`, verificando `git status --porcelain` limpio y `SSH_KNOWN_HOSTS`):
     - Guarda `PREV_COMMIT=$(git rev-parse HEAD)` y crea snapshot instantáneo de `frontend/.next` en `/var/lib/portal_empleo/runtime/rollback_next`.
     - Sincroniza `origin/main` limpiamente (`git fetch origin main && git reset --hard origin/main`).
     - Ejecuta `backend/venv/bin/python3 backend/consolidate_production_schema.py` con credenciales `portal_migrator` (`/etc/proyecto_empleo_migrator.env` si existe; idempotente).
     - Ejecuta `cd frontend && npm ci && npm run build`.
     - Ajusta permisos del grupo `portal-web` sobre `.next/` y reinicia `sudo /usr/bin/systemctl restart portal-web.service` (con fallback a `pm2 reload portal-trabajo` si la unidad systemd no estuviese habilitada) y reinicia `portal-agents.service`.
     - Verifica `GET http://127.0.0.1:3000/api/health/deep` con `HEALTH_CHECK_SECRET`/`CRON_SECRET` (3 intentos).
  3. **Auto-Rollback:** Si el build, el reload o `/api/health/deep` fallan, revierte a `PREV_COMMIT`, restaura el snapshot `.next` sin recompilar, recarga `portal-web.service` / PM2 y notifica por Telegram si está configurado.

## 2. Estrategia de Backups 3-2-1 (`scripts/backup_mysql.sh`)
- **Ejecución:** Diaria `03:00` vía cron en `ecosierraserver`.
- **Credenciales:** Prioriza `/etc/proyecto_empleo/backup.my.cnf` (`0600`).
- **Cifrado asimétrico en reposo (`age`):** En el servidor solo reside la clave pública (`BACKUP_AGE_RECIPIENT`); la clave privada se custodia fuera del servidor. Si `BACKUP_REQUIRE_ENCRYPTION=true` (por defecto) y no hay destinatario, el script aborta para evitar dumps sin cifrar.
- **Copia local rápida:** `/var/backups/proyecto_empleo/mysql/` en el NVMe de 1 TB, con retención de **30 días** y manifiesto `.sha256`.
- **Copia externa Cloud (`0,00 €`):** Replicación mediante `rclone` (`BACKUP_REMOTE_DEST`, p. ej. `r2:portal-empleo-backups/mysql`) dentro de la capa gratuita de Cloudflare R2 (10 GB/mes, 0 € egress), con política de ciclo de vida en R2 para 90 días diarios + 12 cierres mensuales.
