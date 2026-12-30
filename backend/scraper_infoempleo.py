import json
import os
from urllib.parse import urljoin
import requests
import psycopg2
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from logic.classifier import classify_job, extract_skills, infer_seniority, is_it_job, normalize_city
from logic.dedup import compute_dedup_hash, normalize_company, token_jaccard_similarity
from logic.job_identity import canonicalize_job_url, infer_work_mode, new_job_id
from logic.job_ingestor import build_prepared_job_record, insert_job_record, is_duplicate_or_fuzzy_in_db, touch_existing_job_last_seen
from logic.salary_parser import parse_salary, extract_salary_from_text
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import is_safe_public_url
from logic.tdm import format_source_snippet, is_scraping_allowed


load_dotenv()

STRATOS_JOBS_URL = "https://www.stratos-ad.com/trabajo"

def scrape_stratos(*, dry_run: bool = False):
    print("🇪🇸 Iniciando robot Stratos HTML Scraper (scraper_infoempleo.py)...")
    env_dry = os.getenv("SCRAPER_DRY_RUN", "").strip().lower() in ("1", "true", "yes")
    effective_dry_run = bool(dry_run or env_dry)
    
    url = STRATOS_JOBS_URL
    if not is_scraping_allowed(url):
        print("⛔ Stratos bloqueado por robots.txt o reserva TDM. Omitiendo.")
        return {"count": 0, "status": "blocked_tdm", "error": None}
    http_client = ScraperHttpClient("Stratos")
    try:
        response = http_client.get(url)
        if not is_scraping_allowed(url, response.headers):
            print("⛔ Stratos indica TDM-Reservation / X-Robots-Tag restrictivo. Omitiendo.")
            return {"count": 0, "status": "blocked_tdm", "error": None}
        if response.status_code != 200:
            print(f"❌ Error Stratos: Status {response.status_code}")
            return {"count": 0, "status": "error", "error": f"HTTP {response.status_code}"}
    except Exception as e:
        print(f"❌ Error de conexión con Stratos: {e}")
        return {"count": 0, "status": "error", "error": str(e)[:200]}

    try:
        soup = BeautifulSoup(response.text, 'html.parser')
        rows = soup.find_all('tr')
    except Exception as e:
        print(f"❌ Error de parseo HTML de Stratos: {e}")
        return {"count": 0, "status": "error", "error": str(e)[:200]}
    
    nuevas_ofertas = []

    for row in rows:
        try:
            tds = row.find_all('td')
            if len(tds) >= 4:
                a_link = tds[1].find('a', href=True)
                if a_link and '/trabajo?job=' in a_link['href']:
                    title = a_link.get_text(strip=True)
                    link = canonicalize_job_url(urljoin(STRATOS_JOBS_URL, str(a_link['href'])))
                    if not is_safe_public_url(link, resolve_dns=True):
                        continue
                    location = tds[2].get_text(strip=True)
                    company = tds[3].get_text(strip=True) or "Stratos"
                    
                    if not title or not link:
                        continue

                    nuevas_ofertas.append({
                        "title": title,
                        "company": company,
                        "location": location,
                        "url_source": link,
                        "salary": "Consultar"
                    })
        except Exception:
            continue

    print(f"🔍 Stratos: Encontradas {len(nuevas_ofertas)} ofertas.")
    if not nuevas_ofertas:
        print("⚠️ ALERTA FUNC-041: Stratos devolvió 0 ofertas; posible cambio en estructura HTML <tr>.")
        return {"count": 0, "status": "error", "error": "zero_offers_found"}
    if effective_dry_run:
        return {"count": len(nuevas_ofertas), "saved": 0, "status": "ok", "dry_run": True, "jobs": nuevas_ofertas, "error": None}
    saved_count = int(guardar_en_bd(nuevas_ofertas) or 0)
    return {"count": len(nuevas_ofertas), "saved": saved_count, "status": "ok", "error": None}

def guardar_en_bd(ofertas) -> int:
    if not ofertas:
        return 0

    conn = None
    cur = None
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
        c = 0

        # BUG-007: una única consulta para conocer las URLs ya guardadas (evita N+1)
        urls = list({canonicalize_job_url(o['url_source']) for o in ofertas})
        existing = set()
        for k in range(0, len(urls), 200):
            chunk = urls[k:k + 200]
            placeholders = ",".join(["%s"] * len(chunk))
            cur.execute(f"SELECT url_source FROM jobs WHERE url_source IN ({placeholders})", tuple(chunk))
            existing.update(row[0] for row in cur.fetchall())

        for o in ofertas:
            canon_url = canonicalize_job_url(o['url_source'])
            if canon_url in existing:
                touch_existing_job_last_seen(cur, conn, canon_url)
                continue

            desc = format_source_snippet('stratos', o.get('description_snippet') or o['title'])
            if not is_it_job(o['title'], desc):
                continue

            rec = build_prepared_job_record(
                {**o, 'description_snippet': desc, 'source_key': 'stratos'},
                'stratos',
                default_location='España',
                url_check_fn=lambda _u: True,
            )
            if rec is None:
                continue

            if is_duplicate_or_fuzzy_in_db(
                cur,
                conn,
                url_source=rec['url_source'],
                dedup_hash=rec['dedup_hash'],
                title=rec['title'],
                company=rec['company'],
                normalized_comp=rec['normalized_company'] or '',
                work_mode=rec['work_mode'],
                merge_record=rec,
            ):
                continue

            try:
                insert_job_record(cur, rec)
                existing.add(rec['url_source'])
                c += 1
            except Exception as ins_err:
                print(f"⚠️ Stratos error insertando oferta '{rec['title'][:60]}': {ins_err}")
                conn.rollback()
                continue
        conn.commit()
        print(f"✅ Stratos: Guardadas {c} nuevas.")
        return c
    except Exception as e:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        print(f"❌ Error BD: {e}")
        return -1
    finally:
        # BUG-007: cierre garantizado aunque falle a mitad del bucle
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
    import sys

    res = scrape_stratos()
    if isinstance(res, dict) and res.get("status") == "error":
        sys.exit(1)
    if res == -1:
        sys.exit(1)

