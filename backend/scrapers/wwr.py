import re
import defusedxml.ElementTree as ET
from logic.classifier import is_eligible_eu_location, is_it_job
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("wwr", timeout=(5, 15))


def get_wwr_jobs():
    print("🌍 Conectando con WeWorkRemotely (RSS)...")

    url = "https://weworkremotely.com/categories/remote-programming-jobs.rss"

    if not is_scraping_allowed(url):
        print("⛔ WeWorkRemotely bloqueado por robots.txt. Omitiendo.")
        return []

    try:
        response = _HTTP_CLIENT.get(url, http_get=safe_http_get)
        response.raise_for_status()

        if response is None or not is_scraping_allowed(url, response.headers):
            print("⛔ WeWorkRemotely indica TDM-Reservation / X-Robots-Tag restrictivo. Omitiendo.")
            return []

        root = ET.fromstring(response.content)

        jobs = []

        for item in root.findall('.//item'):
            try:
                title_el = item.find('title')
                link_el = item.find('link')
                desc_el = item.find('description')
                title_raw = (title_el.text or '') if title_el is not None else ''
                # En WWR el título suele ser "Company: Job Title", lo separamos
                if ':' in title_raw:
                    company, job_title = title_raw.split(':', 1)
                    company = company.strip()
                    job_title = job_title.strip()
                else:
                    company = "WeWorkRemotely"
                    job_title = title_raw

                url_source = (link_el.text or '').strip() if link_el is not None else ''
                pub_el = item.find('pubDate')
                if pub_el is not None and not is_recent_pubdate(pub_el.text, max_days=30):
                    continue

                description_html = (desc_el.text or '') if desc_el is not None else ''

                if not job_title or not url_source:
                    continue

                region_el = item.find('region')
                raw_region = (region_el.text or '').strip() if region_el is not None else ''
                if not raw_region:
                    reg_match = re.search(
                        r"(?:Location|Region|Restricted to|Headquarters)\s*:\s*([^<\n]{2,80})",
                        description_html,
                        re.IGNORECASE,
                    )
                    if reg_match:
                        raw_region = reg_match.group(1).strip()

                loc_display = raw_region or 'Remoto (Mundial)'
                if not is_eligible_eu_location(loc_display, job_title, description_html) or not is_it_job(job_title, description_html):
                    continue

                eng_level, visa_flag = extract_language_and_visa(job_title, description_html)
                description_snippet = format_source_snippet(
                    'wwr',
                    description_html,
                    f"Oferta remota en {company} ({loc_display}).",
                )

                jobs.append({
                    'title': job_title,
                    'company': company,
                    'location': loc_display,
                    'salary': 'Ver en oferta',
                    'description_snippet': description_snippet,
                    'url_source': url_source,  # clave unificada
                    'english_level': eng_level,
                    'visa_sponsorship': visa_flag,
                    'source_key': 'wwr',
                })

            except Exception as e:
                print(f"❌ Error procesando una oferta WWR: {e}")
                continue

        print(f"✅ Encontradas {len(jobs)} ofertas en WeWorkRemotely.")
        return jobs

    except Exception as e:
        print(f"🔥 Error fatal en WWR: {e}")
        return []

if __name__ == "__main__":
    ofertas = get_wwr_jobs()
    print(ofertas[0] if ofertas else "No hay ofertas")
