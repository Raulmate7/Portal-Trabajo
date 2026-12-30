#!/usr/bin/env python3
"""Normaliza salarios placeholder ('Ver en oferta', 'N/A', etc.) en la tabla jobs a 'Consultar'.

Por defecto opera en modo --dry-run (solo lectura). Usa --apply para ejecutar UPDATE en BD.
"""

from __future__ import annotations

import argparse
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(SCRIPT_DIR)
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from dotenv import load_dotenv

load_dotenv(os.path.join(BACKEND_DIR, ".env"))
load_dotenv()

PLACEHOLDER_SALARIES = (
    "ver en oferta",
    "ver salario",
    "negotiable",
    "a convenir",
    "no especificado",
    "sin especificar",
    "n/a",
    "competitive",
    "competitivo",
)


def find_placeholder_salary_rows(cursor) -> int:
    ph = ", ".join(["%s"] * len(PLACEHOLDER_SALARIES))
    cursor.execute(
        f"SELECT COUNT(*) FROM jobs WHERE salary IS NOT NULL AND LOWER(TRIM(salary)) IN ({ph})",
        PLACEHOLDER_SALARIES,
    )
    row = cursor.fetchone()
    return int(row[0] if row else 0)


def apply_placeholder_salary_cleanup(cursor) -> int:
    ph = ", ".join(["%s"] * len(PLACEHOLDER_SALARIES))
    cursor.execute(
        f"""
        UPDATE jobs
        SET salary = 'Consultar'
        WHERE salary IS NOT NULL
          AND LOWER(TRIM(salary)) IN ({ph})
        """,
        PLACEHOLDER_SALARIES,
    )
    return int(cursor.rowcount or 0)


def main() -> int:
    parser = argparse.ArgumentParser(description="Limpia valores placeholder en jobs.salary")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Aplica los cambios en MySQL (sin este flag solo muestra el conteo en --dry-run).",
    )
    args = parser.parse_args()

    from db_helper import get_db_connection

    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            pending = find_placeholder_salary_rows(cursor)
            print(f"🔎 Filas detectadas con placeholder en jobs.salary: {pending}")
            if not args.apply:
                print("ℹ️ Modo --dry-run: no se realizó ningún cambio. Usa --apply tras aprobación.")
                return 0
            if pending == 0:
                print("✅ No hay filas que actualizar.")
                return 0
            updated = apply_placeholder_salary_cleanup(cursor)
            conn.commit()
            print(f"✅ Filas normalizadas a 'Consultar': {updated}")
            return 0
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        try:
            conn.close()
        except Exception:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
