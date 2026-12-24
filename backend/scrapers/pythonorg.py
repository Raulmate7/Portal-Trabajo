import defusedxml.ElementTree as ET
from logic.classifier import is_eligible_eu_location
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, format_source_snippet, is_scraping_allowed

_HTTP_CLIENT = ScraperHttpClient("pythonorg", timeout=(5, 15))

def get_pythonorg_jobs():
    print("🐍 Conectando con Python.org Jobs RSS...")
    url = "https://www.python.org/jobs/feed/rss/"

    if not is_scraping_allowed(url):
        print("⛔ Python.org Jobs bloqueado por política TDM/robots.txt.")
        return []

    try:
        response = _HTTP_CLIENT.get(url, http_get=safe_http_get, conditional=True)
        if getattr(response, "status_code", 0) == 304:
            print("ℹ️ Python.org RSS: HTTP 304 Not Modified.")
            return []
        if not is_scraping_allowed(url, response.headers):
            print("⛔ Python.org Jobs reserva derechos TDM/X-Robots-Tag en cabeceras.")
            return []
        response.raise_for_status()

        try:
            root = ET.fromstring(response.content)
        except ET.ParseError as xml_err:
            print(f"❌ XML inválido en Python.org RSS: {xml_err}")
            return []
        items = root.findall('.//item')

        corp_suffixes = {
            'inc.', 'inc', 'llc', 'ltd.', 'ltd', 'corp.', 'corp', 'co.',
            's.l.', 'sl', 's.l.u.', 'slu', 's.a.', 'sa', 'gmbh', 'b.v.', 'bv', 'plc', 'ag',
        }
        jobs = []
        for item in items:
            try:
                title_raw = (item.findtext('title') or '').strip()
                if not title_raw:
                    continue

                # Parsear Título y Empresa incluso con múltiples comas (M07-007)
                parts = [p.strip() for p in title_raw.split(',') if p.strip()]
                if len(parts) > 1:
                    if parts[-1].lower() in corp_suffixes and len(parts) >= 3:
                        company = ", ".join(parts[-2:])
                        job_title = ", ".join(parts[:-2])
                    elif parts[-1].lower() in corp_suffixes:
                        # Descartar ítems malformados que solo contienen el nombre legal de la empresa (ej. "Acme, Inc.")
                        continue
                    else:
                        company = parts[-1]
                        job_title = ", ".join(parts[:-1])
                else:
                    company = "Python.org Partner"
                    job_title = title_raw

                url_source = (item.findtext('link') or '').strip()
                pub_raw = (item.findtext('pubDate') or '').strip()
                if pub_raw and not is_recent_pubdate(pub_raw, max_days=30):
                    continue

                # Parsear Ubicación e HTML de Descripción
                desc_raw = item.findtext('description') or ''
                lines = desc_raw.split('\n')
                location = "Remoto"
                description_html = desc_raw

                if lines:
                    first_line = lines[0].strip()
                    # Si la primera línea es texto plano y no HTML, es la localización
                    if first_line and not first_line.startswith('<'):
                        location = first_line
                        description_html = '\n'.join(lines[1:])

                if not is_eligible_eu_location(location, job_title, description_html):
                    continue

                eng_level, visa_flag = extract_language_and_visa(job_title, description_html)
                description_snippet = format_source_snippet(
                    'pythonorg',
                    description_html,
                    "Oferta de empleo para desarrolladores Python.",
                )

                if not job_title or not url_source:
                    continue

                jobs.append({
                    'title': job_title,
                    'company': company,
                    'location': location,
                    'salary': 'Ver en oferta',
                    'description_snippet': description_snippet,
                    'url_source': url_source,
                    'english_level': eng_level,
                    'visa_sponsorship': visa_flag,
                    'source_key': 'pythonorg',
                })
            except Exception as e:
                print(f"⚠️ Error procesando oferta individual de Python.org: {e}")
                continue

        print(f"✅ Encontradas {len(jobs)} ofertas en Python.org.")
        return jobs

    except Exception as e:
        print(f"❌ Error en Python.org RSS: {e}")
        return []

if __name__ == "__main__":
    jobs = get_pythonorg_jobs()
    if jobs:
        print("Ejemplo de oferta:", jobs[0])
    else:
        print("No se encontraron ofertas.")
