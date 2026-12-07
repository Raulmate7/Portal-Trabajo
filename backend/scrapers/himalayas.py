from logic.classifier import is_eligible_eu_location, is_it_job
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT, is_scraping_allowed, truncate_snippet

_IT_HIMALAYAS_KEYWORDS = {
    "engineering", "software", "development", "developer", "data", "devops",
    "cloud", "security", "cybersecurity", "product", "qa", "testing", "mobile",
    "frontend", "backend", "fullstack", "ai", "machine learning", "design", "ui", "ux",
}

def get_himalayas_jobs():
    print("🏔️  Conectando con Himalayas Remote Jobs API...")
    url = "https://himalayas.app/jobs/api?limit=50"

    headers = {'User-Agent': DEFAULT_USER_AGENT}

    try:
        if not is_scraping_allowed(url):
            print("⛔ Himalayas API bloqueado por política TDM/robots.txt.")
            return []
        response = safe_http_get(url, headers=headers, timeout=(5, 15))
        response.raise_for_status()
        if not is_scraping_allowed(url, response.headers):
            print("⛔ Himalayas API reserva derechos TDM en cabeceras.")
            return []

        data = response.json()
        raw_jobs = data.get('jobs', [])

        jobs = []
        for item in raw_jobs:
            try:
                title = item.get('title', '').strip()
                company = item.get('companyName', '').strip() or 'Himalayas Partner'
                
                # Ubicación: Himalayas es remoto, unimos las restricciones de localización
                loc_list = item.get('locationRestrictions', [])
                if loc_list:
                    location = f"Remoto ({', '.join(loc_list)})"
                else:
                    location = "Remoto (Mundial)"

                url_source = item.get('applicationLink', '') or item.get('guid', '')

                # Salario (sin comas inglesas de miles para evitar confusión con decimales europeos)
                min_sal = item.get('minSalary')
                max_sal = item.get('maxSalary')
                currency = item.get('currency', 'USD')
                if min_sal and max_sal:
                    salary = f"{int(min_sal)} - {int(max_sal)} {currency}"
                elif min_sal:
                    salary = f"Desde {int(min_sal)} {currency}"
                elif max_sal:
                    salary = f"Hasta {int(max_sal)} {currency}"
                else:
                    salary = "Ver en oferta"

                description_html = item.get('description', '') or item.get('excerpt', '')
                categories_raw = " ".join(str(c).lower() for c in (item.get('categories') or []) if c)
                has_it_cat = any(kw in categories_raw for kw in _IT_HIMALAYAS_KEYWORDS) if categories_raw else False
                if not has_it_cat and not is_it_job(title, description_html):
                    continue
                if not is_eligible_eu_location(location, title, description_html):
                    continue

                if description_html:
                    snippet = truncate_snippet(description_html, 200)
                else:
                    snippet = "Oferta de empleo remota tecnológica."

                # Agregamos el prefijo [Fuente: Himalayas] al snippet para que el frontend lo detecte
                description_snippet = f"[Fuente: Himalayas] {snippet}"

                if not title or not url_source:
                    continue

                jobs.append({
                    'title': title,
                    'company': company,
                    'location': location,
                    'salary': salary,
                    'description_snippet': description_snippet,
                    'url_source': url_source,
                })
            except Exception as e:
                print(f"⚠️ Error procesando oferta individual de Himalayas: {e}")
                continue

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
