"""
[DEPRECATED] Script DDL heredado (BACK-042).
Las columnas `stripe_customer_id` y `stripe_subscription_id` en `subscribers`
se gestionan en `backend/consolidate_production_schema.py`.
"""

from consolidate_production_schema import run_migration


def add_stripe_columns():
    print("⚠️ [DEPRECATED] add_stripe_columns_to_subscribers.py ha sido sustituido por consolidate_production_schema.py.")
    run_migration()


if __name__ == "__main__":
    add_stripe_columns()
