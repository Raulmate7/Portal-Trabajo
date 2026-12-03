#!/bin/bash
# ==============================================================================
# SCRIPT DE RECOLECCIÓN DIARIA DE EMPLEO (PORTAL TRABAJO IT)
# ==============================================================================
set -e

DIR="/var/www/proyecto_empleo/backend"
cd "$DIR"

echo "=========================================================="
echo "🕒 [$(date)] Iniciando ejecución de scrapers..."

# Ejecutar el agregador principal
./venv/bin/python3 run_all.py

echo "✅ [$(date)] Proceso de agregación finalizado con éxito."
echo "=========================================================="
