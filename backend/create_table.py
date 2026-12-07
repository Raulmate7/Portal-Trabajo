"""[DEPRECATED] Script legado de esquema. La tabla 'premium_leads' se gestiona en consolidate_production_schema.py."""
from consolidate_production_schema import run_migration

if __name__ == "__main__":
    print("⚠️ create_table.py es legado; delegando en consolidate_production_schema.run_migration()...")
    run_migration()
