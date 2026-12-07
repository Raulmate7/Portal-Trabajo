"""
[DEPRECATED] Script DDL heredado (BACK-042).
El esquema B2B (`sponsored_jobs`, `premium_leads`, `newsletter_sponsors`, `recruiter_affiliates`)
se gestiona de forma aditiva e idempotente en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_b2b_monetization():
    print("⚠️ [DEPRECATED] add_b2b_monetization_tables.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_b2b_monetization()
