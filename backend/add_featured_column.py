"""
[DEPRECATED] Script DDL heredado (BACK-042).
La columna `jobs.is_featured` se gestiona en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate():
    print("⚠️ [DEPRECATED] add_featured_column.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate()
