---
title: Topología Real de Producción (ecosierraserver)
tags: [arquitectura, infraestructura, ecosierraserver, systemd]
updated: 2026-12-01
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
Internet → Cloudflare DNS/CDN → cloudflared.service (Túnel) → nginx.service → PM2 (portal-trabajo, 127.0.0.1:3000)
                                                                                      ├── MySQL 8 (127.0.0.1:3306)
                                                                                      └── Redis 7 (127.0.0.1:6379)
```

- **Frontend:** Next.js 15 ejecutado bajo **PM2** (`portal-trabajo`).
- **Proxy inverso:** **Nginx** (`nginx.conf.template`), con Real-IP de Cloudflare (`CF-Connecting-IP`) y rate limiting.
- **Base de datos y caché:** `mysql.service` local directo (sin `db_proxy.php` en producción) + `redis-server.service`.
- **Correo y dominio:** Raiola Networks solo actúa como registrador del dominio `portalempleoit.com`; el correo saliente usa Gmail SMTP / Resend (`RESEND_API_KEY`).

## 3. Rutas en Disco del Servidor
- **Repositorio de código limpio (Git):** `/var/www/proyecto_empleo`
- **Salidas dinámicas / runtime (fuera de Git):** `/var/lib/portal_empleo/runtime/` (notas de prensa, snapshots HTML forenses, cachés de ejecución).
- **Logs operativos:** `/var/log/portal_empleo/`
- **Backups locales MySQL:** `/var/backups/proyecto_empleo/mysql/` (retención 30 días, cifrados `.sql.gz.age`).
- **Credenciales dedicadas de backup:** `/etc/proyecto_empleo/backup.my.cnf` (`0600`).

## 4. Tareas Programadas y Transición al Orquestador
- **Actual (`crontab` usuario `ecosierra`):**
  - `03:00` → `/var/www/proyecto_empleo/scripts/backup_mysql.sh`
  - `07:00` → `/var/www/proyecto_empleo/scripts/run_scrapers.sh` (`backend/run_all.py`) — *será sustituido en Fase 2 por `portal-agents.service`*.
  - `Lunes 08:00` → `/var/www/proyecto_empleo/scripts/send_weekly_email.sh` (`backend/mailer.py`) — *será absorbido en Fase 2 por el agente `messenger`*.
