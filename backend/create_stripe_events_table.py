"""[DEPRECATED] Script legado de esquema. La tabla 'stripe_processed_events' se gestiona en consolidate_production_schema.py."""
from consolidate_production_schema import run_migration


def create_stripe_processed_events_table():
    print("⚠️ create_stripe_events_table.py es legado; delegando en consolidate_production_schema.run_migration()...")
    run_migration()


if __name__ == "__main__":
    create_stripe_processed_events_table()
