import os
import requests
from dotenv import load_dotenv
from datetime import datetime, timedelta
from db_helper import get_db_connection
from logic.slug import get_job_slug, slugify

load_dotenv()

def index_new_jobs(indexnow_only: bool = False):
    print("📣 Iniciando INDEXACIÓN INSTANTÁNEA (Google + IndexNow)...")

    # 1. Verificar variables de entorno
    cron_secret = os.getenv("CRON_SECRET")
    frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
    internal_index_url = os.getenv("INTERNAL_INDEX_JOB_URL", "http://127.0.0.1:3000/api/index-job").strip()

    if not indexnow_only and not cron_secret:
        print("❌ Error: Falta la variable CRON_SECRET en el entorno.")
        return

    # 2. Conectar a Base de Datos
    try:
        conn = get_db_connection()
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 3. Buscar SOLO ofertas aún NO indexadas en las últimas 48h (evita re-enviar ya indexadas, M07-050)
    forty_eight_hours_ago = datetime.now() - timedelta(hours=48)

    try:
        cur.execute("""
            SELECT id, title, title_es, location, company, category
            FROM jobs
            WHERE is_active = TRUE
              AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
              AND title IS NOT NULL AND TRIM(title) != ''
              AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Himalayas]%%'
              AND COALESCE(url_source, '') NOT LIKE '%%himalayas.app%%'
              AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Remotive]%%'
              AND COALESCE(url_source, '') NOT LIKE '%%remotive.com%%'
              AND (source_key IS NULL OR source_key NOT IN ('himalayas', 'remotive'))
              AND google_indexed_at IS NULL
              AND created_at > %s
            ORDER BY is_featured DESC,
                     (company_email IS NOT NULL) DESC,
                     (LOWER(COALESCE(location, '')) REGEXP 'espa[nñ]a|spain|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|alicante|murcia|vigo|coru[nñ]a|granada|valladolid') DESC,
                     (salary_min IS NOT NULL AND UPPER(COALESCE(salary_currency, 'EUR')) = 'EUR') DESC,
                     (salary_min IS NOT NULL) DESC,
                     created_at DESC
            LIMIT 180
        """, (forty_eight_hours_ago,))
        jobs = cur.fetchall()
    except Exception as e:
        print(f"❌ Error ejecutando consulta SQL en base de datos: {e}")
        conn.close()
        return

    if not jobs:
        print("💤 No hay ofertas pendientes de indexar en las últimas 48 horas.")
        conn.close()
        return

    print(f"🚀 Encontradas {len(jobs)} ofertas para indexar.")

    headers = {
        "Authorization": f"Bearer {cron_secret}",
        "Content-Type": "application/json"
    }

    success_count = 0
    error_count = 0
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

    # Pre-construir URLs para IndexNow (ofertas + hubs afectados + tendencias/news)
    for job in jobs:
        job_id, title, title_es, location, company, category = job
        _add_indexnow(f"{frontend_url}/job/{get_job_slug(job_id, title, location=location, company=company, title_es=title_es)}")
        if company:
            _add_indexnow(f"{frontend_url}/empresas/{slugify(company)}")
        if category:
            cat_slug = _CATEGORY_SLUG_MAP.get(category) or slugify(category)
            _add_indexnow(f"{frontend_url}/trabajos/{cat_slug}")

    _add_indexnow(f"{frontend_url}/tendencias")
    _add_indexnow(f"{frontend_url}/sitemap-news.xml")

    if not indexnow_only:
        for job in jobs:
            job_id, title, title_es, location, company, _category = job
            job_url = f"{frontend_url}/job/{get_job_slug(job_id, title, location=location, company=company, title_es=title_es)}"
            payload = {
                "url": job_url,
                "type": "URL_UPDATED"
            }

            try:
                response = requests.post(internal_index_url, json=payload, headers=headers, timeout=10)
                if response.status_code == 200:
                    success_count += 1
                    print(f"✅ Google Indexada con éxito: {title} ({job_url})")

                    try:
                        cur.execute("""
                            UPDATE jobs
                            SET google_indexed_at = NOW()
                            WHERE id = %s
                        """, (job_id,))
                        conn.commit()
                    except Exception as db_err:
                        print(f"⚠️ Error actualizando google_indexed_at para {job_id}: {db_err}")
                elif response.status_code == 429 or (
                    response.headers.get("content-type", "").startswith("application/json")
                    and (response.json() or {}).get("skippedReason") == "quota_exhausted"
                ):
                    error_count += 1
                    print("⛔ Google Indexing API agotó cuota (429 / quota_exhausted); deteniendo envíos a Google y continuando con IndexNow.")
                    break
                else:
                    error_count += 1
                    print(f"⚠️ Google Indexing falló para {job_url}: {response.status_code} - {response.text}")
            except Exception as e:
                error_count += 1
                print(f"❌ Error de red indexando {job_url}: {e}")

    # 4. Enviar a IndexNow (Bing/Yandex) en lote usando INDEXNOW_KEY de entorno (SEC-047)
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
    print(f"\n🎉 Google Indexing completado: {success_count} indexados, {error_count} fallidos.")


if __name__ == "__main__":
    import sys

    index_new_jobs(indexnow_only="--indexnow-only" in sys.argv)
