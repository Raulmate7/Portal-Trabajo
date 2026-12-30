import re
from logic.classifier import is_eligible_eu_location, is_it_job
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("himalayas", timeout=(5, 15))

_IT_HIMALAYAS_KEYWORDS = {
    "engineering", "software", "development", "developer", "data", "devops",
    "cloud", "security", "cybersecurity", "product", "qa", "testing", "mobile",
    "frontend", "backend", "fullstack", "ai", "machine learning", "design", "ui", "ux",
}

def get_himalayas_jobs():
    print("🏔️  Conectando con Himalayas Remote Jobs API...")
    jobs = []
    seen_urls: set[str] = set()

    try:
        for offset in (0, 50):
            url = f"https://himalayas.app/jobs/api?limit=50&offset={offset}" if offset > 0 else "https://himalayas.app/jobs/api?limit=50"
            if not is_scraping_allowed(url):
                print("⛔ Himalayas API bloqueado por política TDM/robots.txt.")
                return jobs
            response = _HTTP_CLIENT.get(url, http_get=safe_http_get, conditional=True)
            if response.status_code == 304:
                print("ℹ️ Himalayas API: HTTP 304 Not Modified (fuente sana sin cambios).")
                break
            response.raise_for_status()
            if not is_scraping_allowed(url, response.headers):
                print("⛔ Himalayas API reserva derechos TDM en cabeceras.")
                return jobs

            data = response.json()
            raw_jobs = data.get('jobs', [])
            if not raw_jobs:
                break

            recent_in_page = 0
            for item in raw_jobs:
                try:
                    pub_raw = item.get('pubDate') or item.get('createdAt')
                    if not is_recent_pubdate(pub_raw, max_days=30):
                        continue
                    recent_in_page += 1

                    title = item.get('title', '').strip()
                    company = item.get('companyName', '').strip() or 'Himalayas Partner'
                    
                    loc_list = item.get('locationRestrictions', [])
                    if loc_list:
                        clean_locs = [str(x).strip() for x in loc_list if str(x).strip()]
                        if len(clean_locs) <= 3:
                            location = f"Remoto ({', '.join(clean_locs)})"
                        else:
                            loc_blob = " ".join(clean_locs).lower()
                            if re.search(r"\b(?:spain|españa|espana|europe|europa|eu|emea)\b", loc_blob):
                                location = "Remoto (España / UE)"
                            elif re.search(r"\b(?:worldwide|global|anywhere)\b", loc_blob):
                                location = "Remoto (Mundial)"
                            else:
                                location = "Remoto (Internacional)"
                    else:
                        location = "Remoto (Mundial)"

                    url_source = (item.get('applicationLink', '') or item.get('guid', '')).strip()
                    if not title or not url_source or url_source in seen_urls:
                        continue

                    min_sal = item.get('minSalary')
                    max_sal = item.get('maxSalary')
                    currency = item.get('currency', 'USD')
                    period_raw = str(item.get('salaryPeriod') or '').lower()
                    period_sfx = '/h' if 'hour' in period_raw else '/mes' if 'month' in period_raw else ''
                    if min_sal and max_sal:
                        salary = f"{int(min_sal)} - {int(max_sal)} {currency}{period_sfx}"
                    elif min_sal:
                        salary = f"Desde {int(min_sal)} {currency}{period_sfx}"
                    elif max_sal:
                        salary = f"Hasta {int(max_sal)} {currency}{period_sfx}"
                    else:
                        salary = "Consultar"

                    description_html = item.get('description', '') or item.get('excerpt', '')
                    categories_raw = " ".join(str(c).lower() for c in (item.get('categories') or []) if c)
                    has_it_cat = any(kw in categories_raw for kw in _IT_HIMALAYAS_KEYWORDS) if categories_raw else False
                    if not has_it_cat and not is_it_job(title, description_html):
                        continue
                    if not is_eligible_eu_location(location, title, description_html):
                        continue

                    seen_urls.add(url_source)
                    eng_level, visa_flag = extract_language_and_visa(title, description_html)
                    description_snippet = format_source_snippet(
                        'himalayas',
                        description_html,
                        "Oferta de empleo remota tecnológica.",
                    )

                    jobs.append({
                        'title': title,
                        'company': company,
                        'location': location,
                        'salary': salary,
                        'description_snippet': description_snippet,
                        'url_source': url_source,
                        'english_level': eng_level,
                        'visa_sponsorship': visa_flag,
                        'source_key': 'himalayas',
                    })
                except Exception as e:
                    print(f"⚠️ Error procesando oferta individual de Himalayas: {e}")
                    continue

            if len(raw_jobs) < 50 or recent_in_page == 0:
                break

        print(f"✅ Encontradas {len(jobs)} ofertas en Himalayas.")
        return jobs

    except Exception as e:
        print(f"❌ Error en Himalayas API: {e}")
        return []

if __name__ == "__main__":
    jobs = get_himalayas_jobs()
    if jobs:
        print("Ejemplo de oferta:", jobs[0])
    else:
        print("No se encontraron ofertas.")
