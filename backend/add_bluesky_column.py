"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas sociales (`last_bluesky_posted_at`, etc.) se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_bluesky_column():
    print("⚠️ [DEPRECATED] add_bluesky_column.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_bluesky_column()
