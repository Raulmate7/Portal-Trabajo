"""
apply_indexes.py — Script heredado redirigido a `consolidate_production_schema.py` (BACK-028).
Mantiene compatibilidad si algún runbook manual lo invoca, asegurando índices idempotentes en MySQL 8.
"""

from consolidate_production_schema import run_migration


def apply_indexes():
    print("ℹ️ Redirigiendo optimización e índices al esquema canónico `consolidate_production_schema.py`...")
    run_migration()


if __name__ == "__main__":
    apply_indexes()
