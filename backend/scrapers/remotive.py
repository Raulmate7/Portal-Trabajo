from logic.classifier import is_eligible_eu_location, is_it_job
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("remotive", timeout=(5, 15))
_IT_REMOTIVE_CATEGORIES = {"software-dev", "software development", "data", "devops", "devops / sysadmin", "qa", "product"}
_REMOTIVE_API_CATEGORIES = ("software-dev", "data", "devops-sysadmin", "qa")


def get_remotive_jobs():
    print("⚡ Conectando con API de Remotive (categorías IT)...")
    jobs = []
    seen_urls: set[str] = set()
    try:
        for cat_param in _REMOTIVE_API_CATEGORIES:
            url = f"https://remotive.com/api/remote-jobs?category={cat_param}&limit=100"
            if not is_scraping_allowed(url):
                print("⛔ Remotive bloqueado por política TDM/robots.txt.")
                return jobs
            response = _HTTP_CLIENT.get(url, http_get=safe_http_get, conditional=True)
            if response.status_code == 304:
                print(f"ℹ️ Remotive ({cat_param}): HTTP 304 Not Modified.")
                continue
            if not is_scraping_allowed(url, response.headers):
                print("⛔ Remotive reserva derechos TDM/X-Robots-Tag en cabeceras.")
                return jobs
            response.raise_for_status()
            raw_jobs = (response.json() or {}).get("jobs", [])

            for item in raw_jobs:
                try:
                    title = str(item.get("title") or "Sin título").strip()
                    company = str(item.get("company_name") or "Remotive Inc.").strip()
                    location = str(item.get("candidate_required_location") or "Remoto").strip() or "Remoto"
                    url_source = str(item.get("url") or "").strip()
                    if not title or not url_source or url_source in seen_urls:
                        continue
                    if not is_recent_pubdate(item.get("publication_date"), max_days=30):
                        continue
                    cat_norm = str(item.get("category") or "").strip().lower()
                    description_html = str(item.get("description") or "")
                    in_it_cat = (not cat_norm) or (cat_norm in _IT_REMOTIVE_CATEGORIES) or ("dev" in cat_norm) or ("data" in cat_norm) or ("qa" in cat_norm)
                    if not is_eligible_eu_location(location, title, description_html):
                        continue
                    if not in_it_cat or not is_it_job(title, description_html):
                        continue

                    seen_urls.add(url_source)
                    eng_level, visa_flag = extract_language_and_visa(title, description_html)
                    description_snippet = format_source_snippet(
                        "remotive",
                        description_html,
                        f"Oferta de empleo IT en {company} ({location}).",
                    )

                    jobs.append({
                        "title": title,
                        "company": company,
                        "location": location,
                        "salary": item.get("salary", "Ver en oferta") or "Ver en oferta",
                        "description_snippet": description_snippet,
                        "url_source": url_source,
                        "english_level": eng_level,
                        "visa_sponsorship": visa_flag,
                        "source_key": "remotive",
                    })
                except Exception:
                    continue

        print(f"✅ Encontradas {len(jobs)} ofertas IT en Remotive.")
        return jobs

    except Exception as e:
        print(f"❌ Error en Remotive: {e}")
        return jobs

if __name__ == "__main__":
    jobs = get_remotive_jobs()
    print(jobs[0] if jobs else "Nada encontrado")
