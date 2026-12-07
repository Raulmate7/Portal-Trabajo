"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas sociales (`last_tweeted_at`, `last_linkedin_posted_at`, `last_tooted_at`)
se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_social_columns():
    print("⚠️ [DEPRECATED] add_social_columns.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_social_columns()
