import re
import defusedxml.ElementTree as ET
from logic.classifier import is_eligible_eu_location, is_it_job
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("wwr", timeout=(5, 15))


_WWR_FEEDS = (
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss",
)


def get_wwr_jobs():
    print("🌍 Conectando con WeWorkRemotely (RSS)...")

    jobs = []
    seen_urls: set[str] = set()
    try:
        for url in _WWR_FEEDS:
            if not is_scraping_allowed(url):
                print(f"⛔ WeWorkRemotely bloqueado por robots.txt ({url}). Omitiendo.")
                continue
            response = _HTTP_CLIENT.get(url, http_get=safe_http_get, conditional=True)
            if response is None:
                continue
            if getattr(response, "status_code", 0) == 304:
                print(f"ℹ️ WeWorkRemotely ({url.rsplit('/', 1)[-1]}): HTTP 304 Not Modified.")
                continue
            if not is_scraping_allowed(url, response.headers):
                print("⛔ WeWorkRemotely indica TDM-Reservation / X-Robots-Tag restrictivo. Omitiendo.")
                continue
            response.raise_for_status()

            root = ET.fromstring(response.content)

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
                    if url_source in seen_urls:
                        continue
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

                    seen_urls.add(url_source)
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
