"""
[DEPRECATED] Script DDL heredado (BACK-042).
La columna `jobs.company_email` se gestiona en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_company_email():
    print("⚠️ [DEPRECATED] add_company_email_to_jobs.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_company_email()
