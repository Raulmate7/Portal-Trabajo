#!/usr/bin/env bash
# ==============================================================================
# SCRIPT MANUAL DE RECOLECCIÓN DE EMPLEO (PORTAL TRABAJO IT)
# Nota: En producción, portal-agents.service ejecuta `scout` automáticamente.
# Este wrapper delega en el mismo agente aislado con credenciales portal_agents.
# ==============================================================================
set -euo pipefail
umask 0027

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="${SCRIPT_DIR}/../backend"
export PORTAL_RUNTIME_DIR="${PORTAL_RUNTIME_DIR:-/var/lib/portal_empleo/runtime}"
LOCK_FILE="${PORTAL_RUNTIME_DIR}/manual_scout.lock"
mkdir -p "$PORTAL_RUNTIME_DIR"
cd "$BACKEND_DIR"

exec 200>"$LOCK_FILE"
if ! flock -n 200; then
  echo "⚠️ Otra ejecución manual de run_scrapers.sh sigue en curso. Abortando para evitar solapamiento."
  exit 0
fi

if [ -r /etc/proyecto_empleo/agents_db.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/proyecto_empleo/agents_db.env
  set +a
fi

PYTHON_BIN="venv/bin/python3"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="python3"
fi

echo "=========================================================="
echo "🕒 [$(date -u '+%Y-%m-%d %H:%M:%S UTC')] Lanzando agente scout vía agents.cli..."
"$PYTHON_BIN" -m agents.cli --run scout --trigger manual_admin
echo "✅ [$(date -u '+%Y-%m-%d %H:%M:%S UTC')] Agente scout finalizado con éxito."
echo "=========================================================="
