"""
[DEPRECATED] Script DDL heredado (BACK-042).
La columna `subscribers.referrals_notified_count` se gestiona en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def migrate_referral_notified_column():
    print("⚠️ [DEPRECATED] add_referrals_notified_count.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    migrate_referral_notified_column()
