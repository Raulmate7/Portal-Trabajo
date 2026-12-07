from logic.classifier import is_eligible_eu_location, is_it_job
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, is_scraping_allowed, truncate_snippet

def get_remotive_jobs():
    print("⚡ Conectando con API de Remotive...")
    url = "https://remotive.com/api/remote-jobs?category=software-dev&limit=50"

    headers = {'User-Agent': DEFAULT_USER_AGENT}

    if not is_scraping_allowed(url):
        print("⛔ Remotive bloqueado por política TDM/robots.txt.")
        return []

    try:
        response = safe_http_get(url, headers=headers, timeout=(5, 15))
        if not is_scraping_allowed(url, response.headers):
            print("⛔ Remotive reserva derechos TDM/X-Robots-Tag en cabeceras.")
            return []
        response.raise_for_status()

        data = response.json()
        raw_jobs = data.get('jobs', [])

        jobs = []
        for item in raw_jobs:
            try:
                title = item.get('title', 'Sin título')
                company = item.get('company_name', 'Remotive Inc.')
                location = item.get('candidate_required_location', 'Remoto') or 'Remoto'
                url_source = item.get('url', '')
                description_html = item.get('description', '')
                description_snippet = truncate_snippet(description_html, 200)

                if not title or not url_source:
                    continue
                if not is_eligible_eu_location(location, title, description_html) or not is_it_job(title, description_html):
                    continue

                jobs.append({
                    'title': title,
                    'company': company,
                    'location': location,
                    'salary': item.get('salary', 'Ver en oferta') or 'Ver en oferta',
                    'description_snippet': description_snippet,  # clave unificada
                    'url_source': url_source,                    # clave unificada
                })
            except Exception:
                continue

        print(f"✅ Encontradas {len(jobs)} ofertas en Remotive.")
        return jobs

    except Exception as e:
        print(f"❌ Error en Remotive: {e}")
        return []

if __name__ == "__main__":
    jobs = get_remotive_jobs()
    print(jobs[0] if jobs else "Nada encontrado")
