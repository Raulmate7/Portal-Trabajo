"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas `plan` y `featured_expires_at` se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate():
    print("⚠️ [DEPRECATED] migrate_tiered_pricing.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate()
