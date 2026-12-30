import json
import os
import re
from urllib.parse import urlparse
import psycopg2
from dotenv import load_dotenv

# --- IMPORTAMOS LOS SCRAPERS ---
from scrapers.wwr import get_wwr_jobs
from scrapers.remotive import get_remotive_jobs
from scrapers.jobfluent import get_jobfluent_jobs
from scrapers.remoteok import get_remoteok_jobs
from scrapers.himalayas import get_himalayas_jobs
from scrapers.pythonorg import get_pythonorg_jobs
from scrapers.ats_boards import get_ats_board_jobs
from logic.classifier import (
    classify_job,
    extract_skills,
    infer_seniority,
    is_eligible_eu_location,
    is_it_job,
    normalize_city,
)
from logic.dedup import compute_dedup_hash, token_jaccard_similarity
from logic.job_identity import new_job_id, infer_work_mode
from logic.job_ingestor import (
    build_prepared_job_record,
    insert_job_record,
    is_duplicate_or_fuzzy_in_db,
    translate_records_batch,
)
from logic.translator import translate_text, translate_text_strict
from logic.salary_parser import parse_salary, extract_salary_from_text


load_dotenv()

DB_URL = os.getenv("DATABASE_URL")


from logic.ssrf import is_safe_public_url


def is_safe_scraper_url(url: str) -> bool:
    """Valida que la URL de origen de la oferta sea un destino público legítimo con verificación DNS (SEC-044)."""
    return is_safe_public_url(url, resolve_dns=True)


def save_jobs(jobs, source_name):
    """
    Guarda la lista de ofertas en la base de datos con aislamiento de fallos por fila,
    rollback puntual y traducciones fuera de la transacción de escritura (M07-003/022/023/030).
    """
    if not jobs:
        print(f"⚠️  {source_name}: no devolvió ofertas.")
        return

    conn = None
    cursor = None
    try:
        conn = psycopg2.connect(DB_URL)
        cursor = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a la BD al procesar {source_name}: {e}")
        return

    try:
        # Fix #8: Si el sector no existe, guardamos igual con sector_id = NULL
        cursor.execute("SELECT id FROM sectors WHERE slug = 'informatica-tecnologia'")
        result = cursor.fetchone()
        if result:
            sector_id = result[0]
        else:
            print("⚠️  Sector 'informatica-tecnologia' no encontrado en BD. Se guardará sin sector.")
            sector_id = None

        safe_host_cache: dict[str, bool] = {}
        prepared_records: list[dict] = []
        seen_batch_urls: set[str] = set()

        for job in jobs:
            try:
                rec = build_prepared_job_record(
                    job,
                    source_name,
                    default_location="Remoto",
                    safe_host_cache=safe_host_cache,
                    url_check_fn=is_safe_scraper_url,
                )
                if rec is None:
                    continue
                if rec["url_source"] in seen_batch_urls:
                    continue
                if is_duplicate_or_fuzzy_in_db(
                    cursor,
                    conn,
                    url_source=rec["url_source"],
                    dedup_hash=rec["dedup_hash"],
                    title=rec["title"],
                    company=rec["company"],
                    normalized_comp=rec["normalized_company"] or "",
                    work_mode=rec["work_mode"],
                    touch_last_seen=True,
                    merge_record=rec,
                ):
                    continue
                seen_batch_urls.add(rec["url_source"])
                prepared_records.append(rec)
            except Exception as prep_err:
                try:
                    conn.rollback()
                except Exception:
                    pass
                print(f"⚠️ Error preparando oferta de {source_name}: {prep_err}")
                continue

        # Terminar fase de lectura antes de las llamadas HTTP síncronas de traducción (M07-030)
        try:
            conn.commit()
        except Exception:
            pass

        if prepared_records and os.getenv("SKIP_SYNC_TRANSLATION", "false").lower() != "true":
            translate_records_batch(prepared_records, translate_text_strict)

        new_count = 0
        for idx, rec in enumerate(prepared_records, start=1):
            try:
                insert_job_record(cursor, rec, sector_id=sector_id)
                new_count += 1
                if idx % 20 == 0:
                    conn.commit()
            except Exception as ins_err:
                try:
                    conn.rollback()
                except Exception:
                    pass
                print(f"⚠️ Error insertando oferta '{rec.get('title', '')[:80]}' ({source_name}): {ins_err}")
                continue

        conn.commit()
        print(f"💾 Guardadas {new_count} nuevas ofertas de {source_name}")
    finally:
        if cursor is not None:
            try:
                cursor.close()
            except Exception:
                pass
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def main():
    from concurrent.futures import ThreadPoolExecutor, as_completed
    print("🚀 Iniciando Scrapers en paralelo (Pack Completo — Internacional y España)...")

    scrapers = [
        ("JobFluent", get_jobfluent_jobs),
        ("RemoteOK", get_remoteok_jobs),
        ("WeWorkRemotely", get_wwr_jobs),
        ("Remotive", get_remotive_jobs),
        ("Himalayas", get_himalayas_jobs),
        ("Python.org", get_pythonorg_jobs),
        ("ATS Boards", get_ats_board_jobs),
    ]

    total_saved = 0
    with ThreadPoolExecutor(max_workers=4) as executor:
        future_map = {executor.submit(fn): name for name, fn in scrapers}
        for future in as_completed(future_map, timeout=480):
            name = future_map[future]
            try:
                batch = future.result(timeout=10) or []
                print(f"📡 {name}: {len(batch)} ofertas obtenidas. Guardando en streaming...")
                save_jobs(batch, name)
                total_saved += len(batch)
            except Exception as exc:
                print(f"❌ Error ejecutando/guardando scraper {name}: {exc}")

    if total_saved > 0:
        try:
            from logic.revalidate import trigger_revalidate
            trigger_revalidate(tags=["jobs", "sitemap"], paths=["/", "/trabajo-remoto"])
        except Exception as rev_exc:
            print(f"⚠️ Revalidación post-ingesta fallida: {rev_exc}")

    print("\n✅ Todo terminado con éxito.")


if __name__ == "__main__":
    main()
