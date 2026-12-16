from logic.job_identity import extract_language_and_visa, is_recent_pubdate, is_spain_location, normalize_location
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("workingnomads", timeout=(5, 20))

def get_workingnomads_jobs():
    print("🐫 Cruzando el desierto con WorkingNomads (Europa/España)...")

    url = "https://www.workingnomads.com/api/exposed_jobs"

    if not is_scraping_allowed(url):
        print("⛔ WorkingNomads bloqueado por política TDM/robots.txt.")
        return []

    try:
        response = _HTTP_CLIENT.get(url, http_get=safe_http_get)
        if not is_scraping_allowed(url, response.headers):
            print("⛔ WorkingNomads reserva derechos TDM/X-Robots-Tag en cabeceras.")
            return []
        response.raise_for_status()

        data = response.json()
        jobs = []

        keywords_europe = ['europe', 'europa', 'spain', 'españa', 'madrid', 'barcelona', 'emea']

        for item in data:
            try:
                # Filtro de Categoría: Solo Desarrollo
                category = item.get('category_name', '').lower()
                if 'development' not in category:
                    continue

                location_raw = item.get('location', '') or ""
                loc_lower = location_raw.lower()

                if not is_spain_location(location_raw) and not any(word in loc_lower for word in keywords_europe):
                    continue

                title = item.get('title', 'Sin título')
                company = item.get('company_name', 'Empresa')
                url_source = item.get('url', '')

                if not url_source:
                    continue

                if not is_recent_pubdate(item.get('pub_date'), max_days=30):
                    continue

                description_raw = item.get('description', '') or ''
                eng_level, visa_flag = extract_language_and_visa(title, description_raw)
                description_snippet = format_source_snippet(
                    'workingnomads',
                    description_raw,
                    f"Vacante remota para Europa/España en {company}.",
                )

                location_display = normalize_location(
                    location_raw,
                    default="Europa / España",
                    collapse_spain=True,
                )

                jobs.append({
                    'title': title,
                    'company': company,
                    'location': location_display,
                    'salary': 'Consultar',
                    'description_snippet': description_snippet,  # clave unificada
                    'url_source': url_source,                    # clave unificada
                    'english_level': eng_level,
                    'visa_sponsorship': visa_flag,
                    'source_key': 'workingnomads',
                })

            except Exception:
                continue

        print(f"✅ Encontradas {len(jobs)} ofertas en WorkingNomads.")
        return jobs

    except Exception as e:
        print(f"❌ Error en WorkingNomads: {e}")
        return []
