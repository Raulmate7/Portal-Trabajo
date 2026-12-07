#!/usr/bin/env bash
# ==============================================================================
# SCRIPT MANUAL DE RECOLECCIÓN DE EMPLEO (PORTAL TRABAJO IT)
# Nota: En producción, portal-agents.service ejecuta `scout` automáticamente.
# Este wrapper delega en el mismo agente aislado con credenciales portal_agents.
# ==============================================================================
set -euo pipefail

DIR="/var/www/proyecto_empleo/backend"
cd "$DIR"

if [ -r /etc/proyecto_empleo/agents_db.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/proyecto_empleo/agents_db.env
  set +a
fi

echo "=========================================================="
echo "🕒 [$(date)] Lanzando agente scout vía agents.cli..."
./venv/bin/python3 -m agents.cli --run scout --trigger manual_admin
echo "✅ [$(date)] Agente scout finalizado con éxito."
echo "=========================================================="
