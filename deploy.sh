#!/usr/bin/env bash
set -euo pipefail

# Wrapper manual alineado con .github/workflows/deploy_server.yml (R3-M10-003: umask 0002, g+s, migrator, flock, rollback)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

RUNTIME_DIR="${PORTAL_RUNTIME_DIR:-/var/lib/portal_empleo/runtime}"
LOCK_FILE="${RUNTIME_DIR}/deploy.lock"
mkdir -p "$RUNTIME_DIR"
exec 201>"$LOCK_FILE"
if ! flock -n 201; then
  echo "❌ Ya hay un despliegue en curso (${LOCK_FILE}). Abortando."
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "❌ Árbol Git sucio en ${SCRIPT_DIR}. Abortando despliegue manual."
  git status --short
  exit 1
fi

PREV_COMMIT="$(git rev-parse HEAD)"
ROLLBACK_DIR="${RUNTIME_DIR}/rollback_next_manual"
rm -rf "$ROLLBACK_DIR"
if [ -d "${SCRIPT_DIR}/frontend/.next" ]; then
  cp -a "${SCRIPT_DIR}/frontend/.next" "$ROLLBACK_DIR"
fi

fix_next_permissions() {
  if getent group portal-web >/dev/null 2>&1 && [ -d "${SCRIPT_DIR}/frontend/.next" ]; then
    local my_uid
    my_uid="$(id -u)"
    mkdir -p \
      "${SCRIPT_DIR}/frontend/.next/cache/fetch-cache" \
      "${SCRIPT_DIR}/frontend/.next/server/route-cache" \
      "${SCRIPT_DIR}/frontend/.next/server/app"
    find "${SCRIPT_DIR}/frontend/.next" -user "$my_uid" ! -group portal-web -exec chgrp portal-web {} +
    find "${SCRIPT_DIR}/frontend/.next" -user "$my_uid" \( ! -perm -g+r -o \( -type d ! -perm -g+x \) \) -exec chmod g+rX {} +
    find "${SCRIPT_DIR}/frontend/.next/cache" "${SCRIPT_DIR}/frontend/.next/server" -user "$my_uid" \( ! -perm -g+w -o \( -type d ! -perm -g+x \) \) -exec chmod g+rwX {} +
    find "${SCRIPT_DIR}/frontend/.next/cache" "${SCRIPT_DIR}/frontend/.next/server" -type d -user "$my_uid" ! -perm -2000 -exec chmod g+s {} +
  fi
}

reload_web() {
  fix_next_permissions
  if systemctl list-unit-files portal-web.service >/dev/null 2>&1 && systemctl is-enabled --quiet portal-web.service 2>/dev/null; then
    sudo /usr/bin/systemctl restart portal-web.service
  elif command -v pm2 >/dev/null 2>&1; then
    pm2 reload portal-trabajo --update-env
  fi
}

rollback() {
  echo "🔄 Rollback manual hacia ${PREV_COMMIT}..."
  cd "$SCRIPT_DIR"
  git reset --hard "$PREV_COMMIT"
  if [ -d "$ROLLBACK_DIR" ]; then
    rm -rf "${SCRIPT_DIR}/frontend/.next"
    mv "$ROLLBACK_DIR" "${SCRIPT_DIR}/frontend/.next"
  fi
  reload_web
}
trap rollback ERR

echo "🚀 Despliegue manual seguro en ecosierraserver..."
git pull --ff-only origin main

echo "🗄️ Sincronizando esquema MySQL (consolidate_production_schema.py)..."
(
  if [ -f /etc/proyecto_empleo_migrator.env ]; then
    set -a
    # shellcheck disable=SC1091
    . /etc/proyecto_empleo_migrator.env
    export DATABASE_URL=""
    set +a
  fi
  if [ -x "backend/venv/bin/python3" ]; then
    backend/venv/bin/python3 backend/consolidate_production_schema.py
  else
    python3 backend/consolidate_production_schema.py
  fi
)

echo "💻 Instalando dependencias completas y compilando Next.js (umask 0002)..."
cd frontend
umask 0002
npm ci
timeout 300 env NEXT_TELEMETRY_DISABLED=1 NEXT_CLEAN_DIST_DIR=0 npm run build

echo "🔄 Reiniciando servicio portal-web.service..."
reload_web

HEALTH_SECRET=""
if [ -f "${SCRIPT_DIR}/frontend/.env.local" ]; then
  HEALTH_SECRET="$(grep -E '^HEALTH_CHECK_SECRET=' "${SCRIPT_DIR}/frontend/.env.local" | head -n 1 | cut -d '=' -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true)"
fi

HEALTH_OK=0
for attempt in 1 2 3; do
  sleep 4
  if ! curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null; then
    echo "⏳ Intento ${attempt}/3: /api/health no responde..."
    continue
  fi
  if [ -n "$HEALTH_SECRET" ]; then
    DEEP_OUT="$(curl -sS -w "\n%{http_code}" -H "x-health-secret: ${HEALTH_SECRET}" "http://127.0.0.1:3000/api/health/deep" || true)"
    DEEP_CODE="$(printf '%s\n' "$DEEP_OUT" | tail -n 1)"
    DEEP_BODY="$(printf '%s\n' "$DEEP_OUT" | sed '$d')"
    if ! python3 -c "import json,sys; code,body=sys.argv[1],sys.argv[2]; d=json.loads(body); sys.exit(1 if (code != '200' or d.get('status') != 'ok' or d.get('db_latency_ms') is None) else 0)" "$DEEP_CODE" "$DEEP_BODY"; then
      echo "⏳ Intento ${attempt}/3: /api/health/deep fallo (${DEEP_CODE})..."
      continue
    fi
  fi
  if [ "$(curl -s -o /dev/null -w '%{http_code}' 'http://127.0.0.1:3000/api/admin/metricas')" = "401" ]; then
    HEALTH_OK=1
    break
  fi
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "❌ Verificación de salud fallida tras despliegue manual."
  false
fi

if systemctl list-unit-files portal-agents.service >/dev/null 2>&1 && systemctl is-enabled --quiet portal-agents.service 2>/dev/null; then
  sudo /usr/bin/systemctl restart portal-agents.service
  sleep 2
  /usr/bin/systemctl is-active --quiet portal-agents.service
fi

trap - ERR
rm -rf "$ROLLBACK_DIR"
echo "✅ Despliegue manual completado y verificado."
