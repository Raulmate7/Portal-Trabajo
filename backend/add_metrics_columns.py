"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas de métricas (`impressions_count`, `clicks_count`, `views_count`, `applications_count`)
se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_metrics_columns():
    print("⚠️ [DEPRECATED] add_metrics_columns.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_metrics_columns()
