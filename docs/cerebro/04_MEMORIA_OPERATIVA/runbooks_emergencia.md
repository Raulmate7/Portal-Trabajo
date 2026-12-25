---
title: Runbooks de Emergencia — ecosierraserver
tags: [runbook, sre, emergencia, r2, mysql]
updated: 2026-12-25
status: activo
---

# 🚨 Runbooks de Emergencia (`ecosierraserver`)

Volver a [[00_INDICE]].

## 1. Web caída (`502` / `503` o alerta P0)
1. Verificar túnel y proxy: `sudo systemctl status cloudflared nginx mysql redis-server portal-web portal-agents --no-pager`
2. Verificar Next.js (`portal-web.service`): `sudo journalctl -u portal-web.service -n 100 --no-pager` (o `/var/log/portal_empleo/portal-web.log`; fallback legado PM2: `pm2 logs portal-trabajo --lines 100`).
3. Probar en local: `curl -i http://127.0.0.1:3000/api/health`
4. Si falló tras un despliegue reciente: `git log -n 5 --oneline`, revertir al commit previo, compilar con `umask 0002` (manteniendo grupo `portal-web` y `g+s` en `.next/{cache,server}`) y ejecutar `sudo systemctl restart portal-web.service`.

## 2. Disco `/` cerca del 100 %
1. Revisar uso real: `df -h` y `du -xhd1 /var/log /var/lib/portal_empleo /var/backups /var/www/proyecto_empleo`
2. Verificar LV libres: `sudo vgs && sudo lvs` (hay ~828 GB sin asignar en `nvme0n1p3`).
3. Si procede ampliar `/`: `sudo lvextend -r -L +50G /dev/<vg>/<lv>` (en caliente, sin reiniciar).
4. **Prohibido** tocar o montar `/dev/sda1` (HDD secundario NTFS) sin validación manual del propietario.

## 3. Restauración de Backup Cifrado (`age` + Cloudflare R2)
1. Descargar desde R2 (en equipo con clave privada `age` o restaurando en entorno seguro):
   `rclone copy --config /etc/proyecto_empleo/rclone.conf --s3-no-check-bucket r2:portal-empleo-backups/mysql/<archivo>.sql.gz.age ./`
   `rclone copy --config /etc/proyecto_empleo/rclone.conf --s3-no-check-bucket r2:portal-empleo-backups/mysql/<archivo>.sql.gz.age.sha256 ./`
2. Verificar integridad: `sha256sum -c <archivo>.sql.gz.age.sha256`
3. Descifrar y verificar stream gzip: `age -d -i <clave_privada.txt> <archivo>.sql.gz.age | gzip -t`
4. Restaurar sobre BD temporal de prueba antes de tocar producción:
   `age -d -i <clave_privada.txt> <archivo>.sql.gz.age | gunzip | mysql -u root -p portal_backup_verify`
5. Simulacro automatizado completo (descarga último de R2, verifica `sha256sum`, descifra, restaura en `portal_backup_verify` y limpia):
   `BACKUP_AGE_IDENTITY=<clave_privada.txt> /var/www/proyecto_empleo/scripts/verify_backup_restore.sh`

## 4. Rotación de Secretos ante Sospecha de Fuga
1. Seguir el protocolo de [RAT_EIPD_BRECHAS_RGPD.md](file:///home/raul/proyecto_empleo/docs/legal/RAT_EIPD_BRECHAS_RGPD.md).
2. Rotar en `/var/www/proyecto_empleo/frontend/.env.local` y `backend/.env`: `ADMIN_SESSION_SECRET`, `USER_SESSION_SECRET`, `CRON_SECRET`, `HEALTH_CHECK_SECRET`, `TRACKING_HMAC_SECRET`, `STRIPE_WEBHOOK_SECRET`.
3. Recargar `systemctl restart portal-web.service portal-agents.service` y verificar postura en solo lectura:
   `sudo bash /var/www/proyecto_empleo/scripts/hardening/verify_server_posture.sh`
