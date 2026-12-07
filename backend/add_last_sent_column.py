"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas de frecuencia de envío en `subscribers` se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_subscribers():
    print("⚠️ [DEPRECATED] add_last_sent_column.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_subscribers()
