import argparse
import json
import os
import psycopg2
from dotenv import load_dotenv
from logic.classifier import (
    classify_job,
    extract_skills,
    infer_contract_type,
    infer_seniority,
    normalize_city,
)
from logic.job_identity import infer_work_mode


def build_jobs_query(*, active_only: bool = False, backfill_nlp: bool = False, limit: int | None = None) -> str:
    clauses = []
    if active_only:
        clauses.append("is_active = TRUE")
    if backfill_nlp:
        clauses.append(
            "(category = 'Otros' OR skills_json IS NULL OR seniority_level IS NULL "
            "OR contract_type IS NULL OR normalized_city IS NULL OR work_mode IS NULL)"
        )
    else:
        clauses.append("category = 'Otros'")

    where_sql = " AND ".join(clauses)
    limit_sql = f" LIMIT {int(limit)}" if limit and limit > 0 else ""
    return (
        "SELECT id, title, description_snippet, location, category, "
        "skills_json, seniority_level, contract_type, normalized_city, work_mode "
        f"FROM jobs WHERE {where_sql} ORDER BY created_at DESC{limit_sql}"
    )


def migrate_categories(
    *,
    active_only: bool = False,
    backfill_nlp: bool = False,
    limit: int | None = None,
    batch_size: int = 500,
):
    load_dotenv()
    db_url = os.getenv("DATABASE_URL")

    if not db_url:
        print("❌ Error: DATABASE_URL no definida en .env")
        return

    print("🔌 Conectando a MySQL/BD...")
    conn = None
    cur = None
    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()

        print(f"🔍 Buscando ofertas (active_only={active_only}, backfill_nlp={backfill_nlp})...")
        cur.execute(build_jobs_query(active_only=active_only, backfill_nlp=backfill_nlp, limit=limit))
        jobs = cur.fetchall()

        total_jobs = len(jobs)
        print(f"📦 Encontradas {total_jobs} ofertas candidatas. Iniciando clasificación...")

        updated_counts = {}
        nlp_backfilled = 0
        updates = []

        for idx, row in enumerate(jobs):
            job_id, title, desc = row[0], row[1], row[2]
            location = row[3] if len(row) > 3 else ""
            current_cat = row[4] if len(row) > 4 else "Otros"
            cur_skills = row[5] if len(row) > 5 else None
            cur_seniority = row[6] if len(row) > 6 else None
            cur_contract = row[7] if len(row) > 7 else None
            cur_city = row[8] if len(row) > 8 else None
            cur_mode = row[9] if len(row) > 9 else None

            new_category = classify_job(title, desc)
            cat_changed = (current_cat == "Otros" and new_category != "Otros")

            if backfill_nlp:
                final_cat = new_category if new_category != "Otros" else (current_cat or "Otros")
                skills_empty = cur_skills is None or str(cur_skills).strip() in ("", "[]")
                new_skills = (
                    json.dumps(extract_skills(title, desc, category=final_cat), ensure_ascii=False)
                    if skills_empty
                    else cur_skills
                )
                new_seniority = cur_seniority or infer_seniority(title, desc)
                new_contract = cur_contract or infer_contract_type(title, desc)
                new_city = cur_city if cur_city is not None else normalize_city(location)
                new_mode = cur_mode if cur_mode is not None else infer_work_mode(title, location, desc)

                if (
                    cat_changed
                    or new_skills != cur_skills
                    or new_seniority != cur_seniority
                    or new_contract != cur_contract
                    or new_city != cur_city
                    or new_mode != cur_mode
                ):
                    updates.append((final_cat, new_skills, new_seniority, new_contract, new_city, new_mode, job_id))
                    if cat_changed:
                        updated_counts[new_category] = updated_counts.get(new_category, 0) + 1
                    else:
                        nlp_backfilled += 1
            elif cat_changed:
                updates.append((new_category, job_id))
                updated_counts[new_category] = updated_counts.get(new_category, 0) + 1

            if len(updates) >= batch_size:
                sql_update = (
                    "UPDATE jobs SET category = %s, skills_json = %s, seniority_level = %s, "
                    "contract_type = %s, normalized_city = %s, work_mode = %s WHERE id = %s"
                    if backfill_nlp
                    else "UPDATE jobs SET category = %s WHERE id = %s"
                )
                cur.executemany(sql_update, updates)
                conn.commit()
                updates = []
                print(f" ⚙️ Procesados {idx + 1}/{total_jobs}...")

        if updates:
            sql_update = (
                "UPDATE jobs SET category = %s, skills_json = %s, seniority_level = %s, "
                "contract_type = %s, normalized_city = %s, work_mode = %s WHERE id = %s"
                if backfill_nlp
                else "UPDATE jobs SET category = %s WHERE id = %s"
            )
            cur.executemany(sql_update, updates)
            conn.commit()

        print("\n🎉 ¡Clasificación incremental completada con éxito!")
        print("📊 Estadísticas de reclasificación:")
        total_migrated = sum(updated_counts.values())
        for cat, count in sorted(updated_counts.items(), key=lambda x: x[1], reverse=True):
            pct = (count / total_jobs) * 100 if total_jobs else 0
            print(f" - {cat}: {count} ofertas ({pct:.2f}%)")
        if backfill_nlp:
            print(f" - Backfill NLP en columnas derivadas: {nlp_backfilled} ofertas")
        print(f" - Sin cambios de categoría: {max(0, total_jobs - total_migrated)} ofertas")
    except Exception as e:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        print(f"❌ Error durante la migración: {e}")
    finally:
        if cur is not None:
            try:
                cur.close()
            except Exception:
                pass
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Reclasificación incremental y backfill NLP de ofertas.")
    parser.add_argument("--active-only", action="store_true", help="Procesar únicamente ofertas con is_active = TRUE.")
    parser.add_argument("--backfill-nlp", action="store_true", help="Completar skills_json, seniority, contract_type, normalized_city y work_mode faltantes.")
    parser.add_argument("--limit", type=int, default=0, help="Límite máximo de filas por ejecución.")
    parser.add_argument("--batch-size", type=int, default=500, help="Tamaño de lote COMMIT.")
    cli_args = parser.parse_args()
    migrate_categories(
        active_only=cli_args.active_only,
        backfill_nlp=cli_args.backfill_nlp,
        limit=cli_args.limit or None,
        batch_size=max(50, cli_args.batch_size),
    )
