#!/usr/bin/env python3
"""
Limpieza idempotente de entidades HTML escapadas (&amp;, &quot;, &#39;, etc.)
y auditoría de fichas pobres/anónimas en la tabla `jobs`.

Uso:
    python3 backend/scripts/cleanup_job_entities_and_quality.py            # --dry-run (por defecto)
    python3 backend/scripts/cleanup_job_entities_and_quality.py --apply    # aplica cambios en MySQL
"""
from __future__ import annotations

import argparse
import html
import os
import sys

from dotenv import load_dotenv

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)
load_dotenv(os.path.join(BACKEND_DIR, ".env"))

from db_helper import get_db_connection  # type: ignore

GENERIC_COMPANIES = (
    "desconocida",
    "confidencial",
    "confidential",
    "startup",
    "n/a",
    "unknown",
    "empresa",
    "",
)

ENTITY_FIELDS = (
    "title",
    "title_es",
    "company",
    "location",
    "description_snippet",
    "description_snippet_es",
)


def unescape_twice(value: str | None) -> str | None:
    if value is None:
        return None
    text = value
    for _ in range(2):
        nxt = html.unescape(text)
        if nxt == text:
            break
        text = nxt
    return text


def main() -> int:
    parser = argparse.ArgumentParser(description="Limpia entidades HTML y detecta fichas pobres en `jobs`.")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Aplicar los cambios en MySQL (sin este flag se ejecuta en modo --dry-run).",
    )
    args = parser.parse_args()
    dry_run = not args.apply

    conn = get_db_connection()
    cur = conn.cursor(dictionary=True)

    try:
        # 1. Entidades HTML en columnas de texto
        like_clauses = " OR ".join(f"{col} LIKE '%&%'" for col in ENTITY_FIELDS)
        cur.execute(
            f"SELECT id, {', '.join(ENTITY_FIELDS)} FROM jobs WHERE {like_clauses}"
        )
        rows = cur.fetchall()
        entity_updates = 0
        for row in rows:
            updates: dict[str, str] = {}
            for col in ENTITY_FIELDS:
                orig = row.get(col)
                if isinstance(orig, str) and "&" in orig:
                    decoded = unescape_twice(orig)
                    if decoded is not None and decoded != orig:
                        updates[col] = decoded
            if updates:
                entity_updates += 1
                if entity_updates <= 10:
                    print(f"[ENTITY] id={row['id']} cols={list(updates.keys())}")
                if not dry_run:
                    set_sql = ", ".join(f"{col} = %s" for col in updates.keys())
                    cur.execute(
                        f"UPDATE jobs SET {set_sql} WHERE id = %s",
                        [*updates.values(), row["id"]],
                    )

        # 2. Fichas pobres / anónimas activas
        placeholders = ", ".join(["%s"] * len(GENERIC_COMPANIES))
        cur.execute(
            f"""
            SELECT id, company, title, CHAR_LENGTH(TRIM(COALESCE(description_snippet, ''))) AS desc_len
            FROM jobs
            WHERE is_active = TRUE
              AND LOWER(TRIM(COALESCE(company, ''))) IN ({placeholders})
              AND CHAR_LENGTH(TRIM(COALESCE(description_snippet, ''))) < 45
            """,
            GENERIC_COMPANIES,
        )
        poor_rows = cur.fetchall()
        for row in poor_rows[:10]:
            print(f"[POOR] id={row['id']} company={row['company']!r} desc_len={row['desc_len']} title={row['title']!r}")

        if not dry_run and poor_rows:
            ids = [r["id"] for r in poor_rows]
            id_ph = ", ".join(["%s"] * len(ids))
            cur.execute(
                f"UPDATE jobs SET is_active = FALSE WHERE id IN ({id_ph})",
                ids,
            )

        if not dry_run:
            conn.commit()
            print(f"APLICADO: {entity_updates} ofertas con entidades limpiadas, {len(poor_rows)} fichas pobres desactivadas.")
        else:
            print(f"DRY-RUN: {entity_updates} ofertas con entidades por limpiar, {len(poor_rows)} fichas pobres detectadas. Usa --apply para ejecutar.")
        return 0
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
