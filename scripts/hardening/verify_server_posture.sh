#!/usr/bin/env bash
set -euo pipefail

# M10-045: Verificación read-only post-hardening y rotación de secretos en ecosierraserver.
REPO_DIR="${REPO_DIR:-/var/www/proyecto_empleo}"
FRONTEND_ENV="${REPO_DIR}/frontend/.env.local"
BACKEND_ENV="${REPO_DIR}/backend/.env"
ERRORS=0

check_entropy_file() {
  local env_file="$1"
  shift
  if [ ! -r "$env_file" ]; then
    echo "❌ No se puede leer $env_file"
    ERRORS=$((ERRORS + 1))
    return
  fi
  for key in "$@"; do
    local val
    val="$(grep -E "^${key}=" "$env_file" | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
    if [ "${#val}" -lt 32 ]; then
      echo "❌ ${key} en ${env_file} tiene entropía insuficiente (${#val} chars < 32)"
      ERRORS=$((ERRORS + 1))
    else
      echo "✅ ${key} OK (${#val} chars)"
    fi
  done
}

echo "== 1. Entropía de secretos críticos =="
check_entropy_file "$FRONTEND_ENV" ADMIN_SESSION_SECRET USER_SESSION_SECRET CRON_SECRET HEALTH_CHECK_SECRET TRACKING_HMAC_SECRET
check_entropy_file "$BACKEND_ENV" CRON_SECRET UNSUBSCRIBE_SECRET

echo "== 2. Servicios systemd =="
for unit in portal-web.service portal-agents.service nginx.service mysql.service redis-server.service cloudflared.service; do
  if systemctl is-active --quiet "$unit" 2>/dev/null; then
    echo "✅ $unit active"
  else
    echo "❌ $unit NO está active"
    ERRORS=$((ERRORS + 1))
  fi
done
if command -v systemctl >/dev/null 2>&1; then
  WEB_UMASK="$(systemctl show portal-web.service -p UMask --value 2>/dev/null || true)"
  if [ "$WEB_UMASK" = "0002" ]; then
    echo "✅ portal-web.service UMask=0002"
  else
    echo "❌ portal-web.service UMask='${WEB_UMASK}' (esperado 0002)"
    ERRORS=$((ERRORS + 1))
  fi
fi

echo "== 3. Redis AUTH check =="
if command -v redis-cli >/dev/null 2>&1; then
  if redis-cli -h 127.0.0.1 -p 6379 PING 2>&1 | grep -qiE "NOAUTH|Authentication required"; then
    echo "✅ Redis requiere autenticación (NOAUTH)"
  else
    echo "❌ Redis respondió PING sin contraseña"
    ERRORS=$((ERRORS + 1))
  fi
fi

echo "== 4. Nginx /api/internal/ bloqueado desde Host público =="
if command -v curl >/dev/null 2>&1; then
  INTERNAL_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "Host: portalempleoit.com" http://127.0.0.1/api/internal/revalidate || echo "000")"
  if [ "$INTERNAL_CODE" = "403" ] || [ "$INTERNAL_CODE" = "404" ]; then
    echo "✅ /api/internal/ bloqueado en Nginx (HTTP ${INTERNAL_CODE})"
  else
    echo "❌ /api/internal/ devolvió HTTP ${INTERNAL_CODE} en Nginx"
    ERRORS=$((ERRORS + 1))
  fi

  HEALTH_SECRET="$(grep -E '^HEALTH_CHECK_SECRET=' "$FRONTEND_ENV" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
  if [ -n "$HEALTH_SECRET" ]; then
    DEEP_CODE="$(curl -s -o /dev/null -w "%{http_code}" -H "x-health-secret: ${HEALTH_SECRET}" http://127.0.0.1:3000/api/health/deep || echo "000")"
    if [ "$DEEP_CODE" = "200" ]; then
      echo "✅ /api/health/deep -> HTTP 200"
    else
      echo "❌ /api/health/deep -> HTTP ${DEEP_CODE}"
      ERRORS=$((ERRORS + 1))
    fi
  fi
fi

if [ "$ERRORS" -gt 0 ]; then
  echo "❌ Verificación post-hardening fallida ($ERRORS error(es))."
  exit 1
fi
echo "✅ Postura de seguridad de ecosierraserver verificada (0 errores)."
