#!/usr/bin/env bash
set -euo pipefail

# Wrapper manual alineado con .github/workflows/deploy_server.yml (M10-040: cloudflared + portal-web.service)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "🚀 Despliegue manual seguro en ecosierraserver..."
git pull --ff-only origin main

echo "🗄️ Sincronizando esquema MySQL (consolidate_production_schema.py)..."
if [ -x "backend/venv/bin/python3" ]; then
  backend/venv/bin/python3 backend/consolidate_production_schema.py
else
  python3 backend/consolidate_production_schema.py
fi

echo "💻 Instalando dependencias completas y compilando Next.js..."
cd frontend
npm ci
npm run build

if getent group portal-web >/dev/null 2>&1 && [ -d ".next" ]; then
  chgrp -R portal-web .next 2>/dev/null || true
  chmod -R g+rX .next 2>/dev/null || true
  mkdir -p .next/cache .next/server/route-cache .next/server/app
  chgrp -R portal-web .next/cache .next/server 2>/dev/null || true
  chmod -R g+rwX .next/cache .next/server 2>/dev/null || true
fi

echo "🔄 Reiniciando servicio portal-web.service..."
if systemctl list-unit-files portal-web.service >/dev/null 2>&1 && systemctl is-enabled --quiet portal-web.service 2>/dev/null; then
  sudo /usr/bin/systemctl restart portal-web.service
elif command -v pm2 >/dev/null 2>&1; then
  pm2 reload portal-trabajo --update-env
fi

sleep 2
curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null
echo "✅ Despliegue manual completado y verificado."
