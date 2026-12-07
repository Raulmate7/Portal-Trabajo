"""
[DEPRECATED] Script DDL heredado (BACK-042).
El esquema canónico e idempotente de producción reside en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate():
    print("⚠️ [DEPRECATED] migrate_v2.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate()
