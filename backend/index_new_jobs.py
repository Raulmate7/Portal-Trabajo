import os
import re
from datetime import datetime, timedelta
from dotenv import load_dotenv
from db_helper import get_db_connection
from logic.google_indexing_queue import drain_indexing_queue, enqueue_indexing_url
from logic.slug import get_job_slug, slugify

load_dotenv()

_SPAIN_LOC_RE = re.compile(
    r"espa[nñ]a|spain|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|alicante|murcia|vigo|coru[nñ]a|granada|valladolid",
    re.IGNORECASE,
)


def _indexing_priority(location: str | None, salary_min: object, is_featured: object) -> int:
    has_spain = bool(_SPAIN_LOC_RE.search(str(location or "")))
    has_salary = salary_min is not None and float(salary_min or 0) > 0
    if bool(is_featured) or (has_spain and has_salary):
        return 2
    return 3


def index_new_jobs(indexnow_only: bool = False):
    print("📣 Iniciando INDEXACIÓN INSTANTÁNEA (Google Cola Priorizada 200/día + IndexNow)...")

    cron_secret = os.getenv("CRON_SECRET")
    frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
    internal_index_url = os.getenv("INTERNAL_INDEX_JOB_URL", "http://127.0.0.1:3000/api/index-job").strip()

    if not indexnow_only and not cron_secret:
        print("❌ Error: Falta la variable CRON_SECRET en el entorno.")
        return

    try:
        conn = get_db_connection()
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    forty_eight_hours_ago = datetime.now() - timedelta(hours=48)

    try:
        cur.execute("""
            SELECT id, title, title_es, location, company, category, salary_min, is_featured, source_key
            FROM jobs
            WHERE is_active = TRUE
              AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
              AND title IS NOT NULL AND TRIM(title) != ''
              AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Himalayas]%%'
              AND COALESCE(url_source, '') NOT LIKE '%%himalayas.app%%'
              AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Remotive]%%'
              AND COALESCE(url_source, '') NOT LIKE '%%remotive.com%%'
              AND (source_key IS NULL OR source_key NOT IN ('himalayas', 'remotive', 'workingnomads'))
              AND google_indexed_at IS NULL
              AND created_at > %s
            ORDER BY is_featured DESC,
                     (company_email IS NOT NULL) DESC,
                     (LOWER(COALESCE(location, '')) REGEXP 'espa[nñ]a|spain|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|alicante|murcia|vigo|coru[nñ]a|granada|valladolid') DESC,
                     (salary_min IS NOT NULL AND UPPER(COALESCE(salary_currency, 'EUR')) = 'EUR') DESC,
                     (salary_min IS NOT NULL) DESC,
                     created_at DESC
            LIMIT 250
        """, (forty_eight_hours_ago,))
        jobs = cur.fetchall()
    except Exception as e:
        print(f"❌ Error ejecutando consulta SQL en base de datos: {e}")
        conn.close()
        return

    indexnow_urls = []
    seen_urls = set()

    def _add_indexnow(u: str):
        if u and u not in seen_urls:
            seen_urls.add(u)
            indexnow_urls.append(u)

    _CATEGORY_SLUG_MAP = {
        "Backend": "backend",
        "Frontend": "frontend",
        "Data & AI": "data",
        "Cloud & DevOps": "cloud",
        "Mobile": "mobile",
        "Otros": "informatica-tecnologia",
    }

    queued_google = 0
    for job in jobs:
        job_id, title, title_es, location, company, category, salary_min, is_featured, source_key = job
        job_url = f"{frontend_url}/job/{get_job_slug(job_id, title, location=location, company=company, title_es=title_es)}"
        _add_indexnow(job_url)
        if company:
            _add_indexnow(f"{frontend_url}/empresas/{slugify(company)}")
        if category:
            cat_slug = _CATEGORY_SLUG_MAP.get(category) or slugify(category)
            _add_indexnow(f"{frontend_url}/trabajos/{cat_slug}")
        if not indexnow_only:
            prio = _indexing_priority(location, salary_min, is_featured)
            if enqueue_indexing_url(conn, job_url, "URL_UPDATED", priority=prio, job_id=str(job_id), source_key=source_key):
                queued_google += 1

    if queued_google:
        conn.commit()
        print(f"📥 Encoladas {queued_google} ofertas nuevas en google_indexing_queue.")

    _add_indexnow(f"{frontend_url}/tendencias")
    _add_indexnow(f"{frontend_url}/sitemap-news.xml")

    stats = {"sent": 0, "failed": 0, "remaining_start": 0, "stopped_quota": 0}
    if not indexnow_only and cron_secret:
        stats = drain_indexing_queue(conn, internal_index_url, cron_secret)

    if indexnow_urls:
        print(f"\n🚀 Enviando {len(indexnow_urls)} URLs a IndexNow (Bing/Yandex)...")
        from logic.indexnow import submit_urls_to_indexnow
        if submit_urls_to_indexnow(indexnow_urls, frontend_url, timeout=10):
            try:
                jids = [j[0] for j in jobs]
                if jids:
                    ph = ",".join(["%s"] * len(jids))
                    cur.execute(f"UPDATE jobs SET indexnow_sent_at = NOW() WHERE id IN ({ph})", tuple(jids))
                    conn.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass

    conn.close()
    print(
        f"\n🎉 Google Indexing completado: {stats['sent']} enviadas, "
        f"{stats['failed']} fallidas (cuota inicial restante: {stats['remaining_start']})."
    )


if __name__ == "__main__":
    import sys

    index_new_jobs(indexnow_only="--indexnow-only" in sys.argv)
