#!/usr/bin/env bash
# Aplica en ecosierraserver las partes de infraestructura de SEC-2026-004, 005, 006 y 007.
# EJECUTAR COMO ROOT:  sudo bash scripts/hardening/apply_altas_s1_server.sh
# Requiere acceso por Tailscale activo (no se cierra la sesión actual). Es idempotente.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecuta con sudo/root"; exit 1; }
APP_DIR="${APP_DIR:-/var/www/proyecto_empleo}"

echo "== SEC-2026-005: Nginx (Host, IP real, X-Forwarded-Proto) =="
SITE=/etc/nginx/sites-available/proyecto_empleo
cp -a "$SITE" "${SITE}.bak.$(date +%s)"
install -m 0644 "$APP_DIR/deploy/nginx/proyecto_empleo.conf" "$SITE"
if nginx -t; then
  systemctl reload nginx
  curl -fsS -H 'Host: portalempleoit.com' http://127.0.0.1/api/health >/dev/null && echo "Nginx OK"
  if curl -sS -o /dev/null -w '%{http_code}' -H 'Host: evil.example' http://127.0.0.1/ 2>/dev/null | grep -qE '^(000|444)$'; then echo "Host ajeno descartado"; fi
else
  echo "nginx -t falló: restaurando"; cp -a "$(ls -t ${SITE}.bak.* | head -1)" "$SITE"; exit 1
fi

echo "== SEC-2026-004: SSH + fail2ban =="
bash "${APP_DIR}/scripts/hardening/fix_ssh_tailscale_bind.sh"
# SSH solo por Tailscale (la regla 'Anywhere on tailscale0' ya permite todo en esa interfaz)
ufw delete allow OpenSSH >/dev/null 2>&1 || true
ufw delete allow 22/tcp >/dev/null 2>&1 || true
ufw reload
if ! command -v fail2ban-client >/dev/null; then DEBIAN_FRONTEND=noninteractive apt-get install -y fail2ban; fi
cat > /etc/fail2ban/jail.d/sshd.local <<'CONF'
[sshd]
enabled = true
backend = systemd
maxretry = 3
findtime = 10m
bantime = 1h
ignoreip = 127.0.0.1/8 ::1 100.64.0.0/10
CONF
systemctl enable --now fail2ban && systemctl restart fail2ban
sleep 2
fail2ban-client status sshd || true

echo "== SEC-2026-006 / 007: MySQL mínimo privilegio y credenciales separadas =="
MYSQL_ROOT_CMD=(mysql)
if ! "${MYSQL_ROOT_CMD[@]}" -e "SELECT 1" >/dev/null 2>&1; then
  if [ -r /etc/mysql/debian.cnf ] && mysql --defaults-file=/etc/mysql/debian.cnf -e "SELECT 1" >/dev/null 2>&1; then
    MYSQL_ROOT_CMD=(mysql --defaults-file=/etc/mysql/debian.cnf)
  else
    read -rsp "Contraseña de MySQL (usuario root): " MYSQL_PWD_INPUT
    echo ""
    export MYSQL_PWD="$MYSQL_PWD_INPUT"
    MYSQL_ROOT_CMD=(mysql -u root)
  fi
fi

MIG_ENV=/etc/proyecto_empleo_migrator.env
if [ ! -f "$MIG_ENV" ]; then
  MIG_PASS="$(openssl rand -hex 24)"
  "${MYSQL_ROOT_CMD[@]}" -e "CREATE USER IF NOT EXISTS 'portal_migrator'@'localhost' IDENTIFIED BY '${MIG_PASS}'; ALTER USER 'portal_migrator'@'localhost' IDENTIFIED BY '${MIG_PASS}'; GRANT ALL PRIVILEGES ON portal_empleo.* TO 'portal_migrator'@'localhost';"
  umask 077
  printf 'MYSQL_HOST=127.0.0.1\nMYSQL_PORT=3306\nMYSQL_DATABASE=portal_empleo\nMYSQL_USER=portal_migrator\nMYSQL_PASSWORD=%s\n' "$MIG_PASS" > "$MIG_ENV"
  chown ecosierra:ecosierra "$MIG_ENV"; chmod 0600 "$MIG_ENV"
fi
# El esquema debe estar consolidado con el migrator ANTES de recortar a portal_user
(
  set -a; . "$MIG_ENV"; set +a
  sudo -u ecosierra env -u MYSQL_PWD DATABASE_URL="" MYSQL_HOST="$MYSQL_HOST" MYSQL_PORT="$MYSQL_PORT" MYSQL_DATABASE="$MYSQL_DATABASE" MYSQL_USER="$MYSQL_USER" MYSQL_PASSWORD="$MYSQL_PASSWORD" \
    "$APP_DIR/backend/venv/bin/python3" "$APP_DIR/backend/consolidate_production_schema.py" >/dev/null
)
unset MYSQL_HOST MYSQL_PORT MYSQL_DATABASE MYSQL_USER MYSQL_PASSWORD || true
# R3-M10-013: Iterar dinámicamente todas las cuentas existentes de portal_user (localhost y 127.0.0.1)
PORTAL_USER_HOSTS="$("${MYSQL_ROOT_CMD[@]}" -NBe "SELECT host FROM mysql.user WHERE user = 'portal_user';" || true)"
if [ -z "$PORTAL_USER_HOSTS" ]; then
  PORTAL_USER_HOSTS="localhost"
fi
for PU_HOST in $PORTAL_USER_HOSTS; do
  "${MYSQL_ROOT_CMD[@]}" <<SQL
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'portal_user'@'${PU_HOST}';
GRANT SELECT, INSERT ON portal_empleo.* TO 'portal_user'@'${PU_HOST}';
GRANT SELECT, INSERT, UPDATE ON portal_empleo.security_legal_findings TO 'portal_user'@'${PU_HOST}';
SQL
  "${MYSQL_ROOT_CMD[@]}" -NBe "
    SELECT CONCAT('GRANT UPDATE, DELETE ON portal_empleo.\`', table_name, '\` TO ''portal_user''@''${PU_HOST}'';')
    FROM information_schema.tables
    WHERE table_schema = 'portal_empleo'
      AND table_type = 'BASE TABLE'
      AND table_name NOT IN (
        'consent_audit_log',
        'admin_audit_logs',
        'payments_ledger',
        'stripe_processed_events',
        'security_legal_findings',
        'agent_registry',
        'agent_runs',
        'blog_tombstones'
      )
      AND table_name NOT LIKE 'analytics_daily_%';
  " | "${MYSQL_ROOT_CMD[@]}"
done
"${MYSQL_ROOT_CMD[@]}" -e "FLUSH PRIVILEGES;"
# SEC-041: Usuario dedicado de solo lectura para backups (portal_user no tiene SHOW VIEW/TRIGGER/LOCK TABLES)
BACKUP_CNF=/etc/proyecto_empleo/backup.my.cnf
if [ ! -f "$BACKUP_CNF" ] || grep -qE '^[[:space:]]*user[[:space:]]*=[[:space:]]*["'\'']?portal_user["'\'']?[[:space:]]*$' "$BACKUP_CNF" 2>/dev/null; then
  BKP_PASS="$(openssl rand -hex 24)"
  "${MYSQL_ROOT_CMD[@]}" -e "CREATE USER IF NOT EXISTS 'portal_backup'@'localhost' IDENTIFIED BY '${BKP_PASS}'; ALTER USER 'portal_backup'@'localhost' IDENTIFIED BY '${BKP_PASS}'; GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES, EVENT ON portal_empleo.* TO 'portal_backup'@'localhost';"
  "${MYSQL_ROOT_CMD[@]}" -e "GRANT SHOW_ROUTINE ON *.* TO 'portal_backup'@'localhost';" 2>/dev/null || true
  "${MYSQL_ROOT_CMD[@]}" -e "FLUSH PRIVILEGES;"
  mkdir -p /etc/proyecto_empleo
  umask 077
  printf '[client]\nhost=localhost\nuser=portal_backup\npassword=%s\n' "$BKP_PASS" > "$BACKUP_CNF"
  chown root:root "$BACKUP_CNF"; chmod 0600 "$BACKUP_CNF"
fi
# SEC-2026-007: la credencial de portal_user sale de backend/.env (los agentes usan agents_db.env)
BE=/var/www/proyecto_empleo/backend/.env
cp -a "$BE" "${BE}.bak.sec007"
sed -i -E '/^(MYSQL_USER|MYSQL_PASSWORD|DATABASE_URL)=/d' "$BE"
chmod 0640 "$BE"; chown ecosierra:portal-agents "$BE"
"${MYSQL_ROOT_CMD[@]}" -e "SHOW GRANTS FOR 'portal_user'@'localhost';"
unset MYSQL_PWD MYSQL_PWD_INPUT || true
systemctl restart portal-agents.service
sleep 3; systemctl is-active portal-agents.service portal-web.service
echo "HECHO. Elimina de forma segura ${BE}.bak.sec007 tras verificar (TTL recomendado <1h): shred -u '${BE}.bak.sec007'"
