---
title: Topología Real de Producción (ecosierraserver)
tags: [arquitectura, infraestructura, ecosierraserver, systemd]
updated: 2026-12-16
status: activo
---

# 🖥️ Topología Real de `ecosierraserver`

Volver a [[00_INDICE]].

## 1. Hardware Auditado
- **Host Tailscale:** `ecosierraserver` (`100.121.196.18`, usuario `ecosierra`).
- **CPU:** Intel Core i3-7100 @ 3.90 GHz (**2 núcleos / 4 hilos**). No apto para LLMs locales ni plataformas pesadas como Coolify.
- **RAM:** 16 GB (`15 GiB` útiles + `8 GiB` swap).
- **Disco principal:** NVMe SSD WD Blue SN570 **1 TB** (`931,5 GB`): volumen LVM `/` de `100 GB` + **`~828 GB` libres sin asignar en LVM (`nvme0n1p3`)**, ampliable en caliente con `lvextend -r`.
- **Disco secundario:** HDD Seagate `ST1000DM010` **1 TB** (`sda1`, NTFS), conectado y **sin montar**. **Regla:** no tocar ni formatear sin confirmación explícita del propietario.
- **GPU:** NVIDIA GeForce 210 (solo salida básica, sin CUDA moderno).

## 2. Flujo de Tráfico y Servicios Nativos
```text
Internet → Cloudflare DNS/CDN → cloudflared.service (Túnel) → nginx.service → portal-web.service (Next.js 15, 127.0.0.1:3000)
                                                                                  ├── MySQL 8 (127.0.0.1:3306)
                                                                                  └── Redis 7 (127.0.0.1:6379)
```

- **Frontend (`portal-web.service`):** Next.js 15 ejecutado bajo servicio `systemd` endurecido con usuario/grupo dedicados `portal-web` (manteniendo fallback a PM2 `portal-trabajo` en entornos heredados).
- **Orquestador autónomo (`portal-agents.service`):** Supervisor Python (`backend/agents/orchestrator.py`) activo 24/7 que gobierna los 16 agentes autónomos (`scout` con `ats_boards` + feeds clásicos, `enricher`, `freshness`, `seo_writer`, `quality_gate`, `blog_pruner`, `watchdog_maintainer`, `maint_inspector`, `error_sentinel`, `messenger`, `sec_*`, `legal_*`) y el rollup diario `metrics_rollup`.
- **Proxy inverso:** **Nginx** (`deploy/nginx/proyecto_empleo.conf`), con Real-IP de Cloudflare (`CF-Connecting-IP`), `upstream portal_nextjs` (`keepalive 16`) y rate limiting.
- **Base de datos y caché:** `mysql.service` local directo con usuarios de mínimo privilegio (`portal_user`, `portal_agents`, `portal_migrator`, `portal_analyst`) + `redis-server.service`. La inspección puntual de esquema se realiza vía `SHOW COLUMNS` con `portal_analyst` o `backend/consolidate_production_schema.py` (retirado el script legado `backend/check_db.py`).
- **Correo y dominio:** Raiola Networks solo actúa como registrador del dominio `portalempleoit.com`; el correo saliente usa Gmail SMTP / Resend (`RESEND_API_KEY`).

## 3. Rutas en Disco del Servidor
- **Repositorio de código limpio (Git):** `/var/www/proyecto_empleo`
- **Salidas dinámicas / runtime (fuera de Git):** `/var/lib/portal_empleo/runtime/` (notas de prensa, snapshots HTML forenses, cachés de ejecución, métricas agregadas y snapshot `rollback_next`).
- **Logs operativos:** `/var/log/portal_empleo/`
- **Backups locales MySQL:** `/var/backups/proyecto_empleo/mysql/` (retención 30 días, cifrados `.sql.gz.age`).
- **Credenciales dedicadas:** `/etc/proyecto_empleo/backup.my.cnf`, `/etc/proyecto_empleo/agents_db.env`, `/etc/proyecto_empleo/analyst_db.env` (`0600`) y `/etc/proyecto_empleo_migrator.env`.

## 4. Tareas Programadas y Estado del Orquestador
- **`crontab` vigente (`ecosierra`):**
  - `03:00` → `/var/www/proyecto_empleo/scripts/backup_mysql.sh` (backup MySQL 3-2-1 cifrado con `age` hacia NVMe + Cloudflare R2).
- **Absorbido en `portal-agents.service` (crontab legado de ingesta y newsletters retirado):**
  - Ingesta multihilo + ATS boards → agente `scout` (`0 */4 * * *` / `07` min en ventana `2,6,10,14,18,22`).
  - Envío semanal de boletín e informes → agente `messenger` (`weekly_digest` y resúmenes diarios `12:00–20:00 Europe/Madrid`).
  - Rollup de métricas y purga 30d → `metrics_rollup` (`03:30 Europe/Madrid`).
