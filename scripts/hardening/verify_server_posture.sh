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

echo "== 5. Permisos .next (grupo portal-web + setgid g+s) =="
for d in "${REPO_DIR}/frontend/.next/cache" "${REPO_DIR}/frontend/.next/server"; do
  if [ -d "$d" ]; then
    GRP="$(stat -c '%G' "$d" 2>/dev/null || echo '')"
    MODE="$(stat -c '%a' "$d" 2>/dev/null || echo '')"
    if [ "$GRP" = "portal-web" ] && [ "${#MODE}" -eq 4 ] && [ $(( 0${MODE} & 02000 )) -ne 0 ]; then
      echo "✅ $d (group=$GRP, mode=$MODE)"
    else
      echo "❌ $d (group=$GRP, mode=$MODE; esperado portal-web + g+s)"
      ERRORS=$((ERRORS + 1))
    fi
  fi
done

echo "== 6. Frescura de backups R2 =="
BKP_STATUS="/var/lib/portal_empleo/backup_status.json"
if [ -r "$BKP_STATUS" ]; then
  if python3 -c "import json,time,sys; d=json.load(open(sys.argv[1])); age=(time.time()-float(d.get('ts_epoch',0)))/3600; ok=d.get('status')=='ok' and age<30 and bool(d.get('r2_verified',False)); print(f'status={d.get(\"status\")} age_h={age:.1f} r2_verified={d.get(\"r2_verified\")}'); sys.exit(0 if ok else 1)" "$BKP_STATUS"; then
    echo "✅ Backups R2 frescos y verificados"
  else
    echo "❌ Backups R2 obsoletos o sin verificación"
    ERRORS=$((ERRORS + 1))
  fi
fi

echo "== 7. Drift repo vs producción (Nginx + systemd) =="
for pair in \
  "${REPO_DIR}/deploy/nginx/proyecto_empleo.conf:/etc/nginx/sites-available/proyecto_empleo" \
  "${REPO_DIR}/scripts/systemd/portal-web.service:/etc/systemd/system/portal-web.service" \
  "${REPO_DIR}/scripts/systemd/portal-agents.service:/etc/systemd/system/portal-agents.service"; do
  SRC="${pair%%:*}"
  DST="${pair##*:}"
  if [ -r "$SRC" ] && [ -r "$DST" ]; then
    H1="$(sha256sum "$SRC" | awk '{print $1}')"
    H2="$(sha256sum "$DST" | awk '{print $1}')"
    if [ "$H1" = "$H2" ]; then
      echo "✅ Synced: $DST"
    else
      echo "⚠️ Drift detectado en $DST"
    fi
  fi
done

echo "== 8. Uso de disco '/' y RAM disponible =="
DISK_PCT="$(df --output=pcent / | tail -n 1 | tr -dc '0-9')"
if [ "${DISK_PCT:-0}" -lt 85 ]; then
  echo "✅ Disco / al ${DISK_PCT}%"
else
  echo "❌ Disco / alto: ${DISK_PCT}% (>=85%)"
  ERRORS=$((ERRORS + 1))
fi
MEM_AVAIL_PCT="$(awk '/MemTotal/ {t=$2} /MemAvailable/ {a=$2} END {if (t>0) printf "%d", (a*100)/t; else print 0}' /proc/meminfo)"
if [ "${MEM_AVAIL_PCT:-0}" -gt 15 ]; then
  echo "✅ RAM disponible: ${MEM_AVAIL_PCT}%"
else
  echo "❌ RAM disponible baja: ${MEM_AVAIL_PCT}% (<=15%)"
  ERRORS=$((ERRORS + 1))
fi

if [ "$ERRORS" -gt 0 ]; then
  echo "❌ Verificación post-hardening fallida ($ERRORS error(es))."
  exit 1
fi
echo "✅ Postura de seguridad de ecosierraserver verificada (0 errores)."
