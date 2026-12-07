#!/bin/bash
# [DEPRECATED] BACK-042: Migración unificada en consolidate_production_schema.py (import_json_to_mysql.py retirado)
cd "$(dirname "$0")"

PYTHON_EXEC="python3"
if [ -x "venv/bin/python" ]; then
    PYTHON_EXEC="venv/bin/python"
fi

echo "⚠️ [DEPRECATED] run_migration.sh delega en consolidate_production_schema.py"
"$PYTHON_EXEC" consolidate_production_schema.py
