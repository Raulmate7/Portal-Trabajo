"""[DEPRECATED] Script legado de esquema. La tabla 'subscribers' se gestiona en consolidate_production_schema.py."""
from consolidate_production_schema import run_migration


def create_table():
    print("⚠️ setup_newsletter.py es legado; delegando en consolidate_production_schema.run_migration()...")
    run_migration()


if __name__ == "__main__":
    create_table()
