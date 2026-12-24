from urllib.parse import urljoin
from bs4 import BeautifulSoup
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import is_safe_public_url, safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("jobfluent", timeout=(5, 15))

def get_jobfluent_jobs():
    print("💃 Bailando con JobFluent (Startups España)...")
    url = "https://www.jobfluent.com/es/empleos-startup-espana"

    if not is_scraping_allowed(url):
        print("⛔ JobFluent bloqueado por robots.txt. Omitiendo.")
        return []

    try:
        response = _HTTP_CLIENT.get(url, http_get=safe_http_get)
        if not is_scraping_allowed(url, response.headers):
            print("⛔ JobFluent indica TDM-Reservation / X-Robots-Tag restrictivo. Omitiendo.")
            return []
        response.raise_for_status()

        soup = BeautifulSoup(response.text, 'html.parser')
        jobs = []

        offers = soup.find_all('div', class_='offer-body')

        for offer in offers:
            try:
                h3 = offer.find('h3')
                if not h3:
                    continue

                link_elem = h3.find('a')
                if not link_elem:
                    continue

                href = str(link_elem.get('href') or '').strip()
                title = link_elem.get_text(strip=True)
                if not href or not title:
                    continue
                url_source = urljoin("https://www.jobfluent.com", href)
                if not is_safe_public_url(url_source, resolve_dns=True):
                    continue

                company = "Startup"
                comp_elem = offer.find('h4')
                if comp_elem:
                    company = comp_elem.get_text(strip=True)

                location = "España"
                loc_icon = offer.find('span', class_='location')
                if loc_icon:
                    location = loc_icon.get_text(strip=True)

                summary_el = offer.find('p') or offer.find('div', class_='offer-description')
                raw_summary = summary_el.get_text(' ', strip=True) if summary_el else ''
                snippet_src = raw_summary or f"Oferta tecnológica en {company} ({location})."

                jobs.append({
                    'title': title,
                    'company': company,
                    'location': location,
                    'salary': 'Consultar',
                    'description_snippet': format_source_snippet('jobfluent', snippet_src),
                    'url_source': url_source,
                    'source_key': 'jobfluent',
                })

            except Exception:
                continue

        print(f"✅ Encontradas {len(jobs)} ofertas en JobFluent.")
        return jobs

    except Exception as e:
        print(f"❌ Error en JobFluent: {e}")
        return []
