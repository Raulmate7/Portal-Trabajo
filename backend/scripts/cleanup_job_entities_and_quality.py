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
    parser.add_argument(
        "--limit",
        type=int,
        default=500,
        help="Máximo de filas a revisar por ejecución (default: 500).",
    )
    args = parser.parse_args()
    dry_run = not args.apply
    safe_limit = max(1, min(5000, int(args.limit or 500)))

    import pymysql

    conn = get_db_connection()
    cur = conn.cursor(pymysql.cursors.DictCursor)

    try:
        from logic.classifier import extract_skills, infer_seniority
        from logic.dedup import compute_dedup_hash, normalize_company
        from logic.slug import slugify

        # 1. Entidades HTML en columnas de texto (paginado por --limit)
        like_clauses = " OR ".join(f"{col} LIKE '%&%'" for col in ENTITY_FIELDS)
        cur.execute(
            f"SELECT id, work_mode, category, description_snippet, {', '.join(ENTITY_FIELDS)} FROM jobs WHERE {like_clauses} LIMIT %s",
            (safe_limit,),
        )
        rows = cur.fetchall()
        entity_updates = 0
        for row in rows:
            updates: dict[str, object] = {}
            for col in ENTITY_FIELDS:
                orig = row.get(col)
                if isinstance(orig, str) and "&" in orig:
                    decoded = unescape_twice(orig)
                    if decoded is not None and decoded != orig:
                        updates[col] = decoded
            if updates:
                # Recalcular columnas derivadas cuando cambian title/company/location (R3-M07-022)
                new_title = str(updates.get("title") or row.get("title") or "")
                new_company = str(updates.get("company") or row.get("company") or "")
                new_desc = str(updates.get("description_snippet") or row.get("description_snippet") or "")
                if "company" in updates or "title" in updates:
                    updates["normalized_company"] = normalize_company(new_company)[:120] or None
                    updates["company_slug"] = slugify(new_company)[:255] or None
                    updates["dedup_hash"] = compute_dedup_hash(new_company, new_title, str(row.get("work_mode") or ""))
                if "title" in updates or "description_snippet" in updates:
                    import json as _json
                    updates["skills_json"] = _json.dumps(extract_skills(new_title, new_desc, category=row.get("category")), ensure_ascii=False)
                    updates["seniority_level"] = infer_seniority(new_title, new_desc)

                entity_updates += 1
                if entity_updates <= 10:
                    print(f"[ENTITY] id={row['id']} cols={list(updates.keys())}")
                if not dry_run:
                    set_sql = ", ".join(f"{col} = %s" for col in updates.keys())
                    cur.execute(
                        f"UPDATE jobs SET {set_sql}, updated_at = updated_at WHERE id = %s",
                        [*updates.values(), row["id"]],
                    )
                    if entity_updates % 200 == 0:
                        conn.commit()

        # 2. Fichas pobres / anónimas activas (protegiendo vacantes destacadas/de pago!)
        placeholders = ", ".join(["%s"] * len(GENERIC_COMPANIES))
        cur.execute(
            f"""
            SELECT id, company, title, CHAR_LENGTH(TRIM(COALESCE(description_snippet, ''))) AS desc_len
            FROM jobs
            WHERE is_active = TRUE
              AND COALESCE(is_featured, FALSE) = FALSE
              AND (plan IS NULL OR LOWER(plan) IN ('free', 'gratuito', ''))
              AND LOWER(TRIM(COALESCE(company, ''))) IN ({placeholders})
              AND CHAR_LENGTH(TRIM(COALESCE(description_snippet, ''))) < 45
            LIMIT %s
            """,
            [*GENERIC_COMPANIES, safe_limit],
        )
        poor_rows = cur.fetchall()
        for row in poor_rows[:10]:
            print(f"[POOR] id={row['id']} company={row['company']!r} desc_len={row['desc_len']} title={row['title']!r}")

        if not dry_run and poor_rows:
            ids = [r["id"] for r in poor_rows]
            for i in range(0, len(ids), 200):
                chunk = ids[i : i + 200]
                id_ph = ", ".join(["%s"] * len(chunk))
                cur.execute(
                    f"UPDATE jobs SET is_active = FALSE WHERE id IN ({id_ph}) AND COALESCE(is_featured, FALSE) = FALSE",
                    chunk,
                )

        if not dry_run:
            conn.commit()
            print(f"APLICADO: {entity_updates} ofertas con entidades limpiadas, {len(poor_rows)} fichas pobres desactivadas.")
            if entity_updates or poor_rows:
                try:
                    from logic.revalidate import trigger_revalidate
                    trigger_revalidate(tags=["jobs", "sitemap"], paths=["/"])
                except Exception:
                    pass
        else:
            print(f"DRY-RUN: {entity_updates} ofertas con entidades por limpiar, {len(poor_rows)} fichas pobres detectadas. Usa --apply para ejecutar.")
        return 0
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
