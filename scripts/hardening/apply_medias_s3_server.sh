#!/usr/bin/env bash
set -euo pipefail

# SEC-2026-008, 009, 010, 011 — Hardening Medias Server-Side (Redis auth, systemd sandbox, permisos/logrotate, Nginx timeouts)
# Idempotente: ejecutar en ecosierraserver con sudo bash /var/www/proyecto_empleo/scripts/hardening/apply_medias_s3_server.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Ejecuta con sudo: sudo bash $0" >&2
  exit 1
fi

REPO_DIR="/var/www/proyecto_empleo"
RUNTIME_ROOT="/var/lib/portal_empleo"
LOG_ROOT="/var/log/portal_empleo"
NGINX_SITE_SRC="${REPO_DIR}/deploy/nginx/proyecto_empleo.conf"
SYSTEMD_AGENTS_SRC="${REPO_DIR}/scripts/systemd/portal-agents.service"

echo "== SEC-2026-008: Redis loopback + requirepass + deshabilitar comandos peligrosos =="
if command -v redis-server >/dev/null 2>&1 && [ -f /etc/redis/redis.conf ]; then
  if [ ! -f /etc/redis/portal_redis.pass ]; then
    openssl rand -hex 32 > /etc/redis/portal_redis.pass
  fi
  chown redis:redis /etc/redis/portal_redis.pass
  chmod 0400 /etc/redis/portal_redis.pass
  REDIS_PASS="$(tr -d '\r\n' < /etc/redis/portal_redis.pass)"

  sed -i '/^# portal_empleo hardening SEC-2026-008$/d' /etc/redis/redis.conf
  sed -i -E '/^bind 127\.0\.0\.1( ::1)?$/d' /etc/redis/redis.conf
  sed -i -E '/^protected-mode /d' /etc/redis/redis.conf
  sed -i -E '/^#?requirepass /d' /etc/redis/redis.conf
  sed -i -E '/^rename-command (FLUSHALL|FLUSHDB|CONFIG|DEBUG|SCRIPT|EVAL) /d' /etc/redis/redis.conf
  cat >> /etc/redis/redis.conf <<EOF

# portal_empleo hardening SEC-2026-008
bind 127.0.0.1 ::1
protected-mode yes
requirepass ${REDIS_PASS}
rename-command FLUSHALL ""
rename-command FLUSHDB ""
rename-command DEBUG ""
EOF
  systemctl restart redis-server
  REDIS_URL_VAL="redis://:${REDIS_PASS}@127.0.0.1:6379/0"

  for ENV_FILE in "${REPO_DIR}/frontend/.env.local" "${REPO_DIR}/backend/.env"; do
    if [ -f "$ENV_FILE" ]; then
      sed -i '/^REDIS_URL=/d' "$ENV_FILE"
      echo "REDIS_URL=${REDIS_URL_VAL}" >> "$ENV_FILE"
      if [ "$ENV_FILE" = "${REPO_DIR}/frontend/.env.local" ] && getent group portal-web >/dev/null 2>&1; then
        chown ecosierra:portal-web "$ENV_FILE"
        chmod 0640 "$ENV_FILE"
      elif [ "$ENV_FILE" = "${REPO_DIR}/backend/.env" ] && getent group portal-agents >/dev/null 2>&1; then
        chown ecosierra:portal-agents "$ENV_FILE"
        chmod 0640 "$ENV_FILE"
      else
        chown ecosierra:ecosierra "$ENV_FILE"
        chmod 0600 "$ENV_FILE"
      fi
    fi
  done
  REDISCLI_AUTH="${REDIS_PASS}" redis-cli ping | grep -q PONG && echo "Redis auth OK"
else
  echo "Aviso: /etc/redis/redis.conf no encontrado; omitiendo Redis." >&2
fi

echo "== SEC-2026-009: Sandboxing systemd para portal-agents y cloudflared =="
if [ -f "$SYSTEMD_AGENTS_SRC" ]; then
  install -m 0644 "$SYSTEMD_AGENTS_SRC" /etc/systemd/system/portal-agents.service
  systemctl daemon-reload
  if systemctl is-enabled --quiet portal-agents.service 2>/dev/null; then
    systemctl restart portal-agents.service
  fi
fi

SYSTEMD_WEB_SRC="${REPO_DIR}/scripts/systemd/portal-web.service"
if [ -f "$SYSTEMD_WEB_SRC" ] && [ -d /etc/systemd/system ]; then
  if [ ! -f /etc/systemd/system/portal-web.service ]; then
    install -m 0644 "$SYSTEMD_WEB_SRC" /etc/systemd/system/portal-web.service
    systemctl daemon-reload
  else
    # No sobrescribir una unidad en producción: mostrar diferencias para revisión manual
    diff -u /etc/systemd/system/portal-web.service "$SYSTEMD_WEB_SRC" || echo "Aviso: portal-web.service difiere de la versión versionada; revisar y aplicar manualmente."
  fi
fi

if systemctl list-unit-files | grep -q '^cloudflared.service'; then
  if ! id -u cloudflared >/dev/null 2>&1; then
    useradd --system --no-create-home --shell /usr/sbin/nologin cloudflared
  fi
  if [ -d /etc/cloudflared ]; then
    chown -R root:cloudflared /etc/cloudflared
    chmod 0750 /etc/cloudflared
    chmod 0640 /etc/cloudflared/*.json /etc/cloudflared/*.yml /etc/cloudflared/token 2>/dev/null || true
  fi
  mkdir -p /etc/systemd/system/cloudflared.service.d
  cat > /etc/systemd/system/cloudflared.service.d/hardening.conf <<'EOF'
[Service]
User=cloudflared
Group=cloudflared
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadOnlyPaths=/etc/cloudflared
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
EOF
  systemctl daemon-reload
  systemctl restart cloudflared.service || true
fi

echo "== SEC-2026-010: Permisos restrictivos y logrotate =="
install -d -o ecosierra -g ecosierra -m 0750 "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/runtime" "${LOG_ROOT}"
chown -R ecosierra:ecosierra "${RUNTIME_ROOT}" "${LOG_ROOT}"
chmod 0750 "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/runtime" "${LOG_ROOT}"
chmod 0640 "${LOG_ROOT}"/*.log 2>/dev/null || true
if [ -f "${REPO_DIR}/backend/.env" ]; then
  if getent group portal-agents >/dev/null 2>&1; then
    chown ecosierra:portal-agents "${REPO_DIR}/backend/.env"
    chmod 0640 "${REPO_DIR}/backend/.env"
  else
    chmod 0600 "${REPO_DIR}/backend/.env"
  fi
fi
chmod 0600 /etc/proyecto_empleo_migrator.env 2>/dev/null || true
if [ -f "${REPO_DIR}/frontend/.env.local" ]; then
  if getent group portal-web >/dev/null 2>&1; then
    chown ecosierra:portal-web "${REPO_DIR}/frontend/.env.local"
    chmod 0640 "${REPO_DIR}/frontend/.env.local"
  else
    chmod 0600 "${REPO_DIR}/frontend/.env.local"
  fi
fi

cat > /etc/logrotate.d/portal_empleo <<'EOF'
/var/log/portal_empleo/*.log {
    su ecosierra portal-web
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
    create 0640 ecosierra portal-web
}
EOF
chmod 0644 /etc/logrotate.d/portal_empleo
rm -f "${REPO_DIR}/backend/.env.bak"* "${REPO_DIR}/frontend/.env.local.bak"* 2>/dev/null || true

echo "== SEC-2026-011: Nginx límites HTTP/anti-Slowloris + sysctl syn-cookies =="
if [ -f "$NGINX_SITE_SRC" ]; then
  install -m 0644 "$NGINX_SITE_SRC" /etc/nginx/sites-available/proyecto_empleo
  ln -sf /etc/nginx/sites-available/proyecto_empleo /etc/nginx/sites-enabled/proyecto_empleo
  nginx -t
  systemctl reload nginx
fi

cat > /etc/sysctl.d/99-portal-hardening.conf <<'EOF'
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
EOF
sysctl -p /etc/sysctl.d/99-portal-hardening.conf >/dev/null || true

echo "== SEC-2026-069: Permisos de retención RGPD y limpieza de tokens expirados para portal_agents =="
MYSQL_CMD=(mysql)
if ! "${MYSQL_CMD[@]}" -e "SELECT 1" >/dev/null 2>&1; then
  if [ -r /etc/mysql/debian.cnf ]; then
    MYSQL_CMD=(mysql --defaults-file=/etc/mysql/debian.cnf)
  fi
fi
if "${MYSQL_CMD[@]}" -e "SELECT 1" >/dev/null 2>&1; then
  "${MYSQL_CMD[@]}" <<'SQL'
GRANT DELETE ON portal_empleo.subscribers TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
-- R3-M10-013: Mínimo privilegio por columnas (sin acceso a email/token_hash)
GRANT SELECT (used_at, created_at, expires_at), DELETE ON portal_empleo.user_email_verifications TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON portal_empleo.revoked_admin_sessions TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON portal_empleo.revoked_magic_tokens TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON portal_empleo.admin_trusted_devices TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
fi

echo "== Recargando servicio web / PM2 tras actualizar REDIS_URL =="
if systemctl list-unit-files portal-web.service >/dev/null 2>&1 && systemctl is-enabled portal-web.service >/dev/null 2>&1; then
  systemctl restart portal-web.service
elif command -v pm2 >/dev/null 2>&1; then
  su - ecosierra -c "pm2 reload portal-trabajo --update-env || pm2 restart portal-trabajo --update-env" || true
fi

echo "Hardening servidor Medias S3 completado."
