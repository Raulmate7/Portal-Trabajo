import os
import sys
import json
import re
import urllib.parse
import psycopg2
import requests
from datetime import datetime, timedelta
from logic.privacy import DEFAULT_USER_AGENT
from logic.ssrf import is_safe_public_url, safe_http_get

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

BASE_URL = os.getenv("NEXT_PUBLIC_BASE_URL", "https://portalempleoit.com")


# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTES DE SCHEMAS REQUERIDOS POR PÁGINA
# ─────────────────────────────────────────────────────────────────────────────
SCHEMA_CHECKS = [
    {
        "url": f"{BASE_URL}/",
        "label": "Home / WebSite",
        "required_types": ["WebSite"],
    },
    {
        "url": f"{BASE_URL}/trabajos/informatica-tecnologia",
        "label": "Buscador de Empleos",
        "required_types": ["ItemList"],
    },
    {
        "url": f"{BASE_URL}/salarios",
        "label": "Calculadora de Salarios",
        "required_types": ["Dataset"],
    },
    {
        "url": f"{BASE_URL}/entrevistas",
        "label": "Hub de Entrevistas",
        "required_types": ["CollectionPage", "BreadcrumbList"],
    },
    {
        "url": f"{BASE_URL}/entrevistas/react",
        "label": "Entrevistas React (FAQPage)",
        "required_types": ["FAQPage"],
    },
    {
        "url": f"{BASE_URL}/convertirse-en/fullstack-developer",
        "label": "Guía Convertirse en Fullstack",
        "required_types": ["HowTo"],
    },
    {
        "url": f"{BASE_URL}/glosario/api",
        "label": "Glosario - Definición API",
        "required_types": ["DefinedTerm"],
    },
    {
        "url": f"{BASE_URL}/alertas-mercado",
        "label": "Alertas de Mercado",
        "required_types": ["Dataset"],
    },
]


def extract_json_ld(html: str) -> list:
    """Extrae todos los bloques JSON-LD del HTML de una página."""
    pattern = r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>'
    matches = re.findall(pattern, html, re.DOTALL | re.IGNORECASE)
    schemas = []
    for m in matches:
        try:
            data = json.loads(m.strip())
            if isinstance(data, list):
                schemas.extend(data)
            else:
                schemas.append(data)
        except json.JSONDecodeError:
            pass
    return schemas


def get_all_types(schema: dict | list) -> set:
    """Extrae recursivamente todos los @type del schema (maneja @graph y arrays)."""
    types = set()
    if isinstance(schema, list):
        for item in schema:
            types.update(get_all_types(item))
    elif isinstance(schema, dict):
        t = schema.get("@type")
        if t:
            if isinstance(t, list):
                types.update(t)
            else:
                types.add(t)
        # Navegar grafo y propiedades anidadas
        for key, val in schema.items():
            if key in ("@graph", "mainEntity", "about", "potentialAction", "itemListElement"):
                types.update(get_all_types(val))
    return types


def fetch_page_html(url: str, timeout: int = 10) -> str | None:
    """Descarga el HTML de una URL HTTP/HTTPS validada contra SSRF (M09-047). Devuelve None si falla."""
    clean_url = (url or "").strip()
    parsed = urllib.parse.urlparse(clean_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        print(f"   ⚠️  Esquema de URL no permitido: {url}")
        return None
    base_host = (urllib.parse.urlparse(BASE_URL).hostname or "").lower()
    req_host = (parsed.hostname or "").lower()
    if req_host != base_host and not is_safe_public_url(clean_url, resolve_dns=True):
        print(f"   ⚠️  URL bloqueada por política SSRF: {url}")
        return None
    try:
        resp = safe_http_get(
            clean_url,
            headers={"User-Agent": DEFAULT_USER_AGENT},
            timeout=(min(5, timeout), timeout),
            max_bytes=2 * 1024 * 1024,
            max_redirects=3,
        )
        resp.raise_for_status()
        resp.encoding = resp.encoding or "utf-8"
        return resp.text
    except requests.RequestException as e:
        print(f"   ⚠️  No se pudo acceder a {url}: {e}")
        return None
    except Exception as e:
        print(f"   ⚠️  Error descargando {url}: {e}")
        return None


def validate_job_schema_from_db(conn) -> dict:
    """
    Valida la calidad de los schemas JobPosting directamente en BBDD.
    Comprueba campos enriquecidos: salary_min/salary_max/salary real, remote, skills.
    """
    result = {"checked": 0, "with_salary": 0, "with_remote": 0, "warnings": []}
    placeholder_salaries = {"", "consultar", "sin especificar", "no especificado", "a convenir", "n/a", "none"}
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT id, title, salary, salary_min, salary_max, location, category, work_mode
            FROM jobs
            WHERE is_active = TRUE
              AND (source_key IS NULL OR source_key NOT IN ('remotive', 'himalayas', 'workingnomads'))
              AND (moderation_status IS NULL OR moderation_status NOT IN ('flagged_ai', 'manual_rejected', 'pending_ai'))
            ORDER BY created_at DESC
            LIMIT 200
            """
        )
        rows = cur.fetchall()
        result["checked"] = len(rows)

        for row in rows:
            job_id, title, salary, salary_min, salary_max, location, category, work_mode = row
            sal_norm = str(salary or "").strip().lower()
            has_real_salary = (
                (salary_min is not None and float(salary_min) > 0)
                or (salary_max is not None and float(salary_max) > 0)
                or (sal_norm not in placeholder_salaries)
            )
            if has_real_salary:
                result["with_salary"] += 1
            if str(work_mode or "").lower() == "remote":
                result["with_remote"] += 1

        # Aviso si menos del 30% tienen salario
        if result["checked"] > 0:
            salary_pct = result["with_salary"] / result["checked"] * 100
            if salary_pct < 30:
                result["warnings"].append(
                    f"Solo el {salary_pct:.0f}% de las ofertas activas tienen salario informado. "
                    "Añadir salario mejora el CTR en Google for Jobs."
                )

        cur.close()
    except Exception as e:
        result["warnings"].append(f"Error consultando JobPosting en BBDD: {e}")
    return result


def evaluate_gsc_impressions_drop(trend: list[dict] | None, *, drop_threshold: float = 0.40, min_baseline: float = 50.0) -> str | None:
    """Detecta caídas bruscas de impresiones (>40%) comparando últimos 3 días cerrados vs 7 previos."""
    if not trend or len(trend) < 10:
        return None
    recent = trend[-3:]
    baseline = trend[-10:-3]
    recent_avg = sum(float(d.get("impressions") or 0) for d in recent) / len(recent)
    base_avg = sum(float(d.get("impressions") or 0) for d in baseline) / len(baseline)
    if base_avg < min_baseline:
        return None
    drop_ratio = (base_avg - recent_avg) / base_avg
    if drop_ratio >= drop_threshold:
        return (
            f"Caída brusca de impresiones GSC: -{drop_ratio * 100:.0f}% "
            f"(media últimos 3d {recent_avg:.0f}/día vs 7d previos {base_avg:.0f}/día)"
        )
    return None


def check_nginx_googlebot_errors(log_path: str = "/var/log/nginx/access.log", max_tail_bytes: int = 10 * 1024 * 1024) -> dict:
    """Cuenta códigos 5xx/429/404 para Googlebot en los últimos 10 MB de access.log sin almacenar IPs ni PII."""
    counts = {"5xx": 0, "429": 0, "404": 0}
    if not os.path.isfile(log_path) or not os.access(log_path, os.R_OK):
        return counts
    status_re = re.compile(r'"[A-Z]+ [^"]+ HTTP/[^"]+" (\d{3})\b')
    try:
        with open(log_path, "rb") as fh:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            if size > max_tail_bytes:
                fh.seek(size - max_tail_bytes)
                fh.readline()  # descartar línea parcial inicial
            else:
                fh.seek(0)
            chunk = fh.read().decode("utf-8", errors="ignore")
        for line in chunk.splitlines():
            if "Googlebot" not in line and "Google-InspectionTool" not in line:
                continue
            m = status_re.search(line)
            if not m:
                continue
            code = int(m.group(1))
            if code >= 500:
                counts["5xx"] += 1
            elif code == 429:
                counts["429"] += 1
            elif code == 404:
                counts["404"] += 1
    except OSError:
        return counts
    return counts


def monitor_gsc_and_indexation(*, notify_telegram: bool = True) -> dict[str, int]:
    """Auditoría diaria de indexación, schemas JSON-LD y paridad BD vs sitemaps XML."""
    print("🔍 [GSC Monitor] Iniciando auditoría de indexación y salud de sitemaps...")

    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        print("⚠️ DATABASE_URL no configurada. Omitiendo auditoría de base de datos.")
    
    conn = None
    recent_jobs = 0
    total_active = 0
    total_subscribers = 0
    seo_active_segments = -1
    job_schema_report = {}
    sample_allowed_job_id = None
    sample_restricted_job_id = None

    if db_url:
        try:
            from logic.db_helper import get_db_connection
            from logic.privacy import redact_secrets

            conn = get_db_connection(db_url)
            cur = conn.cursor()

            # 1. Auditar ofertas activas sin indexar o creadas en las últimas 24h
            twenty_four_hours_ago = (datetime.now() - timedelta(hours=24)).strftime('%Y-%m-%d %H:%M:%S')
            cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE AND created_at >= %s", (twenty_four_hours_ago,))
            recent_jobs = cur.fetchone()[0]

            # 2. Auditar ofertas totales activas
            cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE")
            total_active = cur.fetchone()[0]

            # 2b. Auditar seo_category_metrics con segmentos activos > 0 (previene regresión UTC vs local)
            try:
                cur.execute("SELECT COUNT(*) FROM seo_category_metrics WHERE route_type = 'jobs_sector' AND active_count > 0")
                seo_active_segments = int((cur.fetchone() or [0])[0] or 0)
            except Exception:
                seo_active_segments = -1

            # 3. Auditar suscriptores activos y confirmados (R3-M09-020)
            cur.execute("SELECT COUNT(*) FROM subscribers WHERE is_active = TRUE AND confirmed_at IS NOT NULL")
            total_subscribers = cur.fetchone()[0]

            # 3b. Obtener muestras para smoke check dinámico /job/* (JobPosting permitido vs restringido)
            cur.execute("""
                SELECT id FROM jobs
                WHERE is_active = TRUE
                  AND (source_key IS NULL OR source_key NOT IN ('remotive', 'himalayas', 'workingnomads'))
                  AND (moderation_status IS NULL OR moderation_status NOT IN ('flagged_ai', 'manual_rejected', 'pending_ai'))
                ORDER BY created_at DESC LIMIT 1
            """)
            r_allow = cur.fetchone()
            sample_allowed_job_id = str(r_allow[0]) if r_allow else None

            cur.execute("""
                SELECT id FROM jobs
                WHERE is_active = TRUE
                  AND source_key IN ('remotive', 'himalayas')
                ORDER BY created_at DESC LIMIT 1
            """)
            r_restr = cur.fetchone()
            sample_restricted_job_id = str(r_restr[0]) if r_restr else None

            cur.close()

            # 4. Validar calidad de schemas JobPosting en BBDD
            job_schema_report = validate_job_schema_from_db(conn)
        except Exception as e:
            from logic.privacy import redact_secrets
            print(f"❌ Error en monitor_gsc_and_indexation (BBDD): {redact_secrets(str(e))}")
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass

    print(f"\n📊 Reporte de Salud GSC & Métricas:")
    print(f"   • Ofertas creadas en 24h:       {recent_jobs}")
    print(f"   • Ofertas activas indexables:   {total_active}")
    print(f"   • Suscriptores registrados:     {total_subscribers}")

    if job_schema_report:
        pct_salary = (
            job_schema_report["with_salary"] / job_schema_report["checked"] * 100
            if job_schema_report["checked"] > 0 else 0
        )
        pct_remote = (
            job_schema_report["with_remote"] / job_schema_report["checked"] * 100
            if job_schema_report["checked"] > 0 else 0
        )
        print(f"\n🏷️  Calidad de Schemas JobPosting (últimas 200 ofertas):")
        print(f"   • Con salario informado:        {job_schema_report['with_salary']} / {job_schema_report['checked']} ({pct_salary:.0f}%)")
        print(f"   • Con ubicación remota:         {job_schema_report['with_remote']} / {job_schema_report['checked']} ({pct_remote:.0f}%)")
        for w in job_schema_report.get("warnings", []):
            print(f"   ⚠️  {w}")

    # ─── Validación de Schemas JSON-LD en páginas públicas ───────────────────
    print(f"\n🔎 Validando Schemas JSON-LD en {len(SCHEMA_CHECKS)} páginas críticas...")
    print(f"   (Timeout por página: 10s. URL base: {BASE_URL})\n")

    ok_count = 0
    warn_count = 0
    error_count = 0
    warnings_detail: list[str] = []

    for check in SCHEMA_CHECKS:
        url = check["url"]
        label = check["label"]
        required = set(check["required_types"])

        html = fetch_page_html(url)
        if html is None:
            print(f"   ❌ [{label}] No se pudo descargar: {url}")
            error_count += 1
            warnings_detail.append(f"[{label}] HTTP error: {url}")
            continue

        schemas = extract_json_ld(html)
        found_types = set()
        for s in schemas:
            found_types.update(get_all_types(s))

        missing = required - found_types
        if missing:
            msg = f"[{label}] faltan schemas {', '.join(sorted(missing))} en {url}"
            print(f"   ⚠️  {msg}")
            warnings_detail.append(msg)
            warn_count += 1
        else:
            found_str = ", ".join(sorted(found_types)) if found_types else "(ninguno)"
            print(f"   ✅ [{label}] OK — Tipos encontrados: {found_str}")
            ok_count += 1

    print(f"\n📋 Resumen de Validación de Schemas:")
    print(f"   ✅ Páginas OK:       {ok_count}")
    print(f"   ⚠️  Con advertencias: {warn_count}")
    print(f"   ❌ Con errores:      {error_count}")
    print(f"   Total verificadas:  {len(SCHEMA_CHECKS)}")

    # ─── Smoke check dinámico de JobPosting en /job/* (R3-M09-020) ───────────
    if sample_allowed_job_id:
        allowed_html = fetch_page_html(f"{BASE_URL}/job/{sample_allowed_job_id}")
        if allowed_html:
            found_types = set()
            for s in extract_json_ld(allowed_html):
                found_types.update(get_all_types(s))
            if "JobPosting" not in found_types:
                msg = f"Oferta permitida /job/{sample_allowed_job_id} NO emite JobPosting"
                print(f"   ⚠️  {msg}")
                warnings_detail.append(msg)
                warn_count += 1
    if sample_restricted_job_id:
        restr_html = fetch_page_html(f"{BASE_URL}/job/{sample_restricted_job_id}")
        if restr_html:
            found_types = set()
            for s in extract_json_ld(restr_html):
                found_types.update(get_all_types(s))
            if "JobPosting" in found_types:
                msg = f"FUGA LEGAL: oferta restringida /job/{sample_restricted_job_id} emite JobPosting"
                print(f"   ❌ {msg}")
                warnings_detail.append(msg)
                error_count += 1

    # ─── Auditoría de paridad BD vs Sitemaps XML + salud de todos los sitemaps hijos (AGT-017) ────────
    sitemap_urls_count = 0
    if total_active > 0:
        all_child_sitemaps: list[str] = []
        sitemap_shards: list[str] = []
        index_xml = fetch_page_html(f"{BASE_URL}/sitemap.xml", timeout=15)
        if index_xml:
            all_child_sitemaps = re.findall(r"<loc>([^<]+)</loc>", index_xml)
            sitemap_shards = [
                loc for loc in all_child_sitemaps
                if "/sitemaps/jobs-today" in loc or "/sitemaps/jobs-active" in loc
            ]
        if not sitemap_shards:
            sitemap_shards = [f"{BASE_URL}/sitemaps/jobs-today.xml", f"{BASE_URL}/sitemaps/jobs-active/1.xml"]

        # Verificar que todos los sitemaps hijos responden con XML válido y no contienen URLs parametrizadas sospechosas
        for child_url in all_child_sitemaps[:100]:
            sm_xml = fetch_page_html(child_url, timeout=15)
            if not sm_xml or ("<urlset" not in sm_xml and "<sitemapindex" not in sm_xml):
                msg = f"Sitemap hijo inaccesible o inválido: {child_url}"
                print(f"   ❌ ERROR: {msg}")
                warnings_detail.append(msg)
                error_count += 1
                continue
            locs = re.findall(r"<loc>([^<]+)</loc>", sm_xml)
            bad_locs = [u for u in locs if "?lang=en" in u or "http://portalempleoit.com" in u or "www.portalempleoit.com" in u or "/contacto?" in u]
            if bad_locs:
                msg = f"Sitemap {child_url} contiene {len(bad_locs)} URLs no canónicas (ej: {bad_locs[0]})"
                print(f"   ⚠️  ALERTA: {msg}")
                warnings_detail.append(msg)
                warn_count += 1
            if child_url in sitemap_shards:
                sitemap_urls_count += len(locs)

        if not all_child_sitemaps:
            for shard_url in sitemap_shards[:100]:
                sm_xml = fetch_page_html(shard_url, timeout=15)
                if sm_xml:
                    sitemap_urls_count += len(re.findall(r"<loc>[^<]+</loc>", sm_xml))
        ratio = (sitemap_urls_count / total_active) if total_active else 1.0
        print(f"\n🗺️  Paridad BD vs Sitemaps de ofertas: {sitemap_urls_count} URLs / {total_active} activas ({ratio * 100:.1f}%)")
        if sitemap_urls_count == 0 or ratio < 0.75:
            msg = f"Desfase sitemaps ofertas ({sitemap_urls_count}/{total_active}, {ratio * 100:.1f}%)"
            print(f"   ⚠️  ALERTA: {msg}.")
            warnings_detail.append(msg)
            warn_count += 1

    # ─── Auditoría de seo_category_metrics, tendencia GSC y errores Googlebot ────
    if total_active > 0 and seo_active_segments == 0:
        msg = "seo_category_metrics tiene 0 segmentos jobs_sector con active_count > 0 (revisar build_seo_metrics.py)"
        print(f"   ⚠️  ALERTA: {msg}")
        warnings_detail.append(msg)
        warn_count += 1

    try:
        from agents.gsc_client import fetch_gsc_generative_ai_metrics, fetch_gsc_site_daily_trend

        trend = fetch_gsc_site_daily_trend(days=14)
        drop_msg = evaluate_gsc_impressions_drop(trend)
        if drop_msg:
            print(f"   ⚠️  ALERTA: {drop_msg}")
            warnings_detail.append(drop_msg)
            warn_count += 1
        gen_ai = fetch_gsc_generative_ai_metrics(days=28)
        if gen_ai:
            print(
                f"   🤖 GSC generativeAi (28d): {gen_ai['total_clicks']} clics / "
                f"{gen_ai['total_impressions']} imp ({gen_ai['total_ctr_pct']}% CTR)"
            )
    except Exception as gsc_err:
        print(f"   ⚠️  [GSC Trend] omitido: {gsc_err}")

    gb_errs = check_nginx_googlebot_errors()
    if gb_errs["5xx"] >= 10 or gb_errs["429"] >= 20 or gb_errs["404"] >= 50:
        msg = f"Googlebot HTTP errores hoy: 5xx={gb_errs['5xx']}, 429={gb_errs['429']}, 404={gb_errs['404']}"
        print(f"   ⚠️  ALERTA: {msg}")
        warnings_detail.append(msg)
        warn_count += 1

    if warn_count == 0 and error_count == 0:
        print("\n✅ Diagnóstico: Todos los schemas están presentes. Sitemaps respondiendo 200 OK.")
    else:
        print(f"\n⚠️  Diagnóstico: Se detectaron {warn_count + error_count} páginas con schemas incompletos o inaccesibles.")
        print("   → Revisar las páginas marcadas con ⚠️ o ❌ y regenerar datos estructurados.")
        if notify_telegram:
            from logic.telegram_admin import notify_telegram_topic

            detail_suffix = f" ({'; '.join(warnings_detail[:3])})" if warnings_detail else ""
            ok_tg = notify_telegram_topic(
                "seo",
                f"⚠️ Alerta SEO Monitor ({BASE_URL}): {warn_count} advertencias, {error_count} errores en schemas/sitemaps{detail_suffix}.",
                parse_mode=None,
                timeout=10,
            )
            if not ok_tg:
                print("   ⚠️ No se pudo enviar alerta Telegram SEO (revisar TELEGRAM_TOKEN / destino).")

    return {
        "ok_count": ok_count,
        "warn_count": warn_count,
        "error_count": error_count,
        "warnings_detail": warnings_detail,
        "sitemap_urls_count": sitemap_urls_count,
        "total_active": total_active,
    }


if __name__ == "__main__":
    monitor_gsc_and_indexation(notify_telegram="--no-telegram" not in sys.argv)
