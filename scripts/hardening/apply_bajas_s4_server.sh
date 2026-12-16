#!/usr/bin/env bash
set -euo pipefail

# SEC-2026-012, 013, 014 — Hardening Bajas S4 (server_tokens off, desactivar xrdp/avahi, MySQL socket/CA TLS verificado)
# Idempotente: ejecutar en ecosierraserver con sudo bash /var/www/proyecto_empleo/scripts/hardening/apply_bajas_s4_server.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Ejecuta con sudo: sudo bash $0" >&2
  exit 1
fi

REPO_DIR="/var/www/proyecto_empleo"
NGINX_SITE_SRC="${REPO_DIR}/deploy/nginx/proyecto_empleo.conf"

echo "== SEC-2026-012: Ocultar server_tokens en Nginx =="
if [ -f /etc/nginx/nginx.conf ]; then
  sed -i -E 's/^\s*#?\s*server_tokens\s+[^;]+;/\tserver_tokens off;/' /etc/nginx/nginx.conf
  if ! grep -qE 'server_tokens\s+off;' /etc/nginx/nginx.conf; then
    sed -i '/http {/a \\tserver_tokens off;' /etc/nginx/nginx.conf
  fi
fi
if [ -f "$NGINX_SITE_SRC" ]; then
  install -m 0644 "$NGINX_SITE_SRC" /etc/nginx/sites-available/proyecto_empleo
  ln -sf /etc/nginx/sites-available/proyecto_empleo /etc/nginx/sites-enabled/proyecto_empleo
fi
nginx -t
systemctl reload nginx

echo "== SEC-2026-013: Detener y deshabilitar servicios LAN innecesarios (xrdp, avahi-daemon) =="
systemctl disable --now avahi-daemon.socket avahi-daemon.service xrdp xrdp-sesman 2>/dev/null || true
if command -v ufw >/dev/null 2>&1; then
  ufw status numbered | awk '/3389\/tcp/{gsub(/\[|\]/,"",$1); print $1}' | sort -rn | while read -r rule_num; do
    yes | ufw delete "$rule_num" || true
  done
  ufw reload || true
fi

echo "== SEC-2026-014: Configurar socket Unix MySQL / TLS estricto =="
MYSQL_SOCK="/var/run/mysqld/mysqld.sock"
for ENV_FILE in "${REPO_DIR}/frontend/.env.local" "${REPO_DIR}/backend/.env"; do
  if [ -f "$ENV_FILE" ]; then
    sed -i -E '/^DB_SSL_REJECT_UNAUTHORIZED=false/d' "$ENV_FILE"
    CUR_HOST="$(grep -E '^MYSQL_HOST=' "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
    IS_LOCAL_HOST="true"
    if [ -n "$CUR_HOST" ] && [ "$CUR_HOST" != "localhost" ] && [ "$CUR_HOST" != "127.0.0.1" ]; then
      IS_LOCAL_HOST="false"
    fi
    if [ "$IS_LOCAL_HOST" = "true" ] && [ -S "$MYSQL_SOCK" ] && ! grep -q '^MYSQL_SOCKET_PATH=' "$ENV_FILE"; then
      echo "MYSQL_SOCKET_PATH=${MYSQL_SOCK}" >> "$ENV_FILE"
    elif [ -f /var/lib/mysql/ca.pem ] && ! grep -q '^MYSQL_SSL_CA=' "$ENV_FILE"; then
      echo "MYSQL_SSL_CA=/var/lib/mysql/ca.pem" >> "$ENV_FILE"
      echo "DB_SSL_REJECT_UNAUTHORIZED=true" >> "$ENV_FILE"
    fi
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

if systemctl list-unit-files portal-web.service >/dev/null 2>&1 && systemctl is-enabled --quiet portal-web.service 2>/dev/null; then
  systemctl restart portal-web.service
elif command -v pm2 >/dev/null 2>&1; then
  su - ecosierra -c "pm2 restart portal-trabajo --update-env" || true
fi

# Verificación post-reinicio con 3 reintentos (M10-039)
HEALTH_OK=0
for attempt in 1 2 3; do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
if [ "$HEALTH_OK" -ne 1 ]; then
  echo "❌ Error: http://127.0.0.1:3000/api/health no respondió OK tras aplicar cambios MySQL." >&2
  exit 1
fi

echo "Hardening servidor Bajas S4 completado."
