import scrapy
from datetime import datetime
from logic.ssrf import is_safe_public_url
from logic.tdm import DEFAULT_USER_AGENT, has_html_tdm_reservation, truncate_snippet

class JobSpider(scrapy.Spider):
    name = "job_spider"
    allowed_domains = ["tecnoempleo.com"]
    
    custom_settings = {
        'USER_AGENT': DEFAULT_USER_AGENT,
        'ROBOTSTXT_OBEY': True,
        'DOWNLOAD_DELAY': 3,
        'DOWNLOAD_MAXSIZE': 5 * 1024 * 1024,
        'DOWNLOAD_TIMEOUT': 15,
        'CONCURRENT_REQUESTS_PER_DOMAIN': 1,
        'REMOTE_CONTROL_ENABLED': False,
        'DEFAULT_REQUEST_HEADERS': {
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'es-ES,es;q=0.9',
        }
    }

    async def start(self):
        """Punto de entrada estándar en Scrapy 2.13+ delegando en start_requests()."""
        for req in self.start_requests():
            yield req

    def start_requests(self):
        import os
        max_pages = max(1, min(20, int(os.getenv("TECNOEMPLEO_MAX_PAGES", "8"))))
        url_base = "https://www.tecnoempleo.com/ofertas-trabajo/informatica-telecomunicaciones"
        for i in range(1, max_pages + 1):
            url = f"{url_base}?pagina={i}"
            yield scrapy.Request(url=url, callback=self.parse)

    def parse(self, response):
        statuses = getattr(self, "_http_statuses", None)
        if statuses is None:
            statuses = []
            self._http_statuses = statuses
        statuses.append(int(getattr(response, "status", 0) or 0))
        # BACK-032: comprobar cabeceras TDM-Reservation / X-Robots-Tag y meta HTML
        raw_tdm = response.headers.get(b'TDM-Reservation', b'') or b''
        tdm_hdr = raw_tdm.decode('utf-8', errors='ignore').strip().lower() if isinstance(raw_tdm, bytes) else str(raw_tdm).strip().lower()
        raw_xrobots = response.headers.get(b'X-Robots-Tag', b'') or b''
        xrobots_hdr = raw_xrobots.decode('utf-8', errors='ignore').strip().lower() if isinstance(raw_xrobots, bytes) else str(raw_xrobots).strip().lower()
        if tdm_hdr == '1' or any(flag in xrobots_hdr for flag in ('noindex', 'noai', 'noimageai')) or has_html_tdm_reservation(response.text):
            self._tdm_blocked = True
            self.logger.warning(f"⛔ TecnoEmpleo restringe TDM/indexación en {response.url}. Abortando.")
            return

        # Buscamos las cajas de las ofertas
        enlaces_ofertas = response.css('h3 a') or response.css('h4 a')
        if not enlaces_ofertas:
            enlaces_ofertas = response.css('a[href*="/ofertas-trabajo/"]:not([href*="busqueda"])')
        if not enlaces_ofertas:
            self.logger.warning(f"⚠️ Alerta DOM (FUNC-020): 0 ofertas detectadas en {response.url} (HTTP {response.status})")

        for link in enlaces_ofertas:
            raw_title = link.css('::text').get() or ''
            title = raw_title.strip()
            relative_url = (link.css('::attr(href)').get() or '').strip()

            if not title or not relative_url or len(title) < 5:
                continue

            full_url = response.urljoin(relative_url)
            if not is_safe_public_url(full_url, resolve_dns=False):
                continue

            container = link.xpath('ancestor::div[contains(@class, "p-") or contains(@class, "border")][1]') or link.xpath('..//..')

            # --- MEJORA: DETECCIÓN DE UBICACIÓN ---
            company = container.css('a.text-primary::text').get() or "Empresa IT"
            salary_text = " ".join(t.strip() for t in container.css('span::text').getall() if '€' in t or 'bruto' in t.lower())
            salary_val = salary_text.strip()[:80] if salary_text.strip() else "Consultar"
            snippet_parts = [
                t.strip()
                for t in container.css('p::text, div.d-none::text, span.badge::text, a.badge::text').getall()
                if t and t.strip()
            ]
            snippet_raw = " ".join(snippet_parts)
            snippet_body = truncate_snippet(snippet_raw, 210) if snippet_raw.strip() else f"Oferta en Tecnoempleo: {title}"
            snippet_val = truncate_snippet(f"[Fuente: Tecnoempleo] {snippet_body}", 240)
            
            # Intento 1: Span a la derecha (diseño escritorio)
            location = container.css('span.float-end::text').get()
            
            # Intento 2: Si falla, buscar cualquier span que tenga una coma (ej: "Madrid, España")
            if not location:
                possible_locations = container.css('span::text').getall()
                for loc in possible_locations:
                    if "," in loc or "Madrid" in loc or "Barcelona" in loc:
                        location = loc
                        break
            
            # Intento 3: Buscar clases comunes de ubicación
            if not location:
                location = container.css('.bg-light.text-secondary::text').get()

            # Sanitización y normalización para evitar textos largos (párrafos de descripción)
            if location:
                location = location.strip()
                if len(location) > 60 or '\n' in location or '\r' in location:
                    ciudades_populares = [
                        'Madrid', 'Barcelona', 'Valencia', 'Sevilla', 'Zaragoza', 'Málaga', 'Murcia', 
                        'Palma', 'Las Palmas', 'Bilbao', 'Alicante', 'Córdoba', 'Valladolid', 'Vigo', 
                        'Gijón', 'Hospitalet', 'Vitoria', 'A Coruña', 'Coruña', 'Granada', 'Elche', 'Oviedo', 
                        'Terrassa', 'Badalona', 'Cartagena', 'Jerez', 'Sabadell', 'Móstoles', 'Pamplona', 
                        'Almería', 'Leganés', 'San Sebastián', 'Getafe', 'Burgos', 'Santander', 'Albacete', 
                        'Castellón', 'Logroño', 'Badajoz', 'Huelva', 'Salamanca', 'Lleida', 'Tarragona', 
                        'León', 'Cádiz', 'Jaén', 'Ourense', 'Girona', 'Lugo', 'Cáceres', 'Toledo'
                    ]
                    location_lower = location.lower()
                    found_city = None
                    for ciudad in ciudades_populares:
                        if ciudad.lower() in location_lower:
                            found_city = ciudad
                            break
                    
                    if "remoto" in location_lower or "teletrabajo" in location_lower or "remote" in location_lower:
                        if found_city:
                            location = f"Remoto ({found_city})"
                        else:
                            location = "Remoto"
                    elif found_city:
                        location = f"{found_city}, España"
                    else:
                        location = "España"
            else:
                location = "España"
            # --------------------------------------

            self._raw_items_count = getattr(self, "_raw_items_count", 0) + 1
            yield {
                'title': title,
                'company': company.strip(),
                'location': location.strip(),
                'salary': salary_val,
                'description_snippet': snippet_val,
                'url_source': full_url,
                'sector_slug': 'informatica-tecnologia',
                'created_at': datetime.now().isoformat()
            }

    def closed(self, reason):
        """Expone métricas agregadas a stdout para que ScoutAgent distinga 0 nuevos vs fallo real."""
        raw_count = int(getattr(self, "_raw_items_count", 0) or 0)
        crawler = getattr(self, "crawler", None)
        if crawler is not None and getattr(crawler, "stats", None) is not None:
            raw_count = max(raw_count, int(crawler.stats.get_value("item_scraped_count", 0) or 0))
        statuses = ",".join(str(s) for s in (getattr(self, "_http_statuses", None) or [])) or "none"
        safe_reason = str(reason or "unknown").replace(" ", "_")[:60]
        print(f"TECNOEMPLEO_RAW_COUNT={raw_count}", flush=True)
        print(f"TECNOEMPLEO_HTTP_STATUS={statuses}", flush=True)
        print(f"TECNOEMPLEO_FINISH_REASON={safe_reason}", flush=True)
        if getattr(self, "_tdm_blocked", False):
            print("TECNOEMPLEO_TDM_BLOCKED=1", flush=True)
