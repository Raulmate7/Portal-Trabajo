import re
import threading
from typing import Any

from logic.ssrf import safe_http_get
from logic.tdm import is_scraping_allowed, truncate_snippet

REMOTEOK_API_URL = "https://remoteok.com/api"
_SPAIN_LOCATION_RE = re.compile(
    r"\b(?:spain|españa|espana|madrid|barcelona|valencia|sevilla|bilbao|m[aá]laga)\b",
    re.IGNORECASE,
)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_STATE = threading.local()


def get_last_remoteok_report() -> dict[str, Any] | None:
    """Devuelve el diagnóstico de la última ejecución de RemoteOK en este hilo."""
    return getattr(_STATE, "last_report", None)


def pop_last_remoteok_report() -> dict[str, Any] | None:
    """Devuelve y limpia el diagnóstico de la última ejecución de RemoteOK en este hilo."""
    rep = getattr(_STATE, "last_report", None)
    _STATE.last_report = None
    return rep


def _normalize_spain_display_location(location_lower: str) -> str:
    if "madrid" in location_lower:
        return "Madrid"
    if "barcelona" in location_lower:
        return "Barcelona"
    if "valencia" in location_lower:
        return "Valencia"
    if "sevilla" in location_lower:
        return "Sevilla"
    if "bilbao" in location_lower:
        return "Bilbao"
    if "malaga" in location_lower or "málaga" in location_lower:
        return "Málaga"
    return "España (Remoto)"


def get_remoteok_jobs_report() -> dict[str, Any]:
    """Obtiene ofertas de RemoteOK filtradas estrictamente a España con estado de salud del feed."""
    print("🚀 Conectando con API de RemoteOK (Filtrando España)...")
    headers = {
        "User-Agent": "PortalTrabajoITBot/1.0 (+https://portalempleoit.com/bot; bot@portalempleoit.com)"
    }

    if not is_scraping_allowed(REMOTEOK_API_URL):
        print("⛔ RemoteOK bloqueado por robots.txt. Omitiendo.")
        report = {
            "jobs": [],
            "raw_count": 0,
            "filtered_count": 0,
            "status": "blocked_tdm",
            "error": None,
        }
        _STATE.last_report = report
        return report

    try:
        response = safe_http_get(REMOTEOK_API_URL, headers=headers, timeout=(5, 20))
        if not is_scraping_allowed(REMOTEOK_API_URL, response.headers):
            print("⛔ RemoteOK indica TDM-Reservation / X-Robots-Tag restrictivo. Omitiendo.")
            report = {
                "jobs": [],
                "raw_count": 0,
                "filtered_count": 0,
                "status": "blocked_tdm",
                "error": None,
            }
            _STATE.last_report = report
            return report

        response.raise_for_status()
        data = response.json()

        if not isinstance(data, list) or len(data) <= 1:
            print("⚠️ RemoteOK devolvió un feed vacío o con formato inesperado.")
            report = {
                "jobs": [],
                "raw_count": 0,
                "filtered_count": 0,
                "status": "error",
                "error": "empty_or_invalid_feed",
            }
            _STATE.last_report = report
            return report

        raw_items = data[1:]
        jobs: list[dict[str, Any]] = []

        # El primer elemento de RemoteOK es aviso legal; el resto son ofertas.
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            try:
                location_raw = str(item.get("location") or "")
                location = location_raw.lower()

                # Solo guardamos si la ubicación menciona explícitamente España (cumplimiento geográfico estricto).
                if not _SPAIN_LOCATION_RE.search(location):
                    continue

                title = str(item.get("position") or "Sin título").strip()
                company = str(item.get("company") or "Empresa Tech").strip()
                url_source = str(item.get("url") or "").strip()
                if url_source.startswith("/"):
                    url_source = f"https://remoteok.com{url_source}"
                if not url_source.startswith(("https://", "http://")):
                    continue

                description_raw = str(item.get("description") or "")
                clean_snippet = truncate_snippet(description_raw, 200)
                clean_snippet = _EMAIL_RE.sub("[contacto en oferta]", clean_snippet)
                # Cumplimiento ToS Remote OK: atribución textual obligatoria ("Remote OK") y extracto breve no sustancial.
                description_snippet = (
                    f"[Fuente: Remote OK] {clean_snippet}"
                    if clean_snippet
                    else "[Fuente: Remote OK] Oferta tecnológica en España."
                )[:280]

                location_display = _normalize_spain_display_location(location)
                salary = item.get("salary_min")
                salary_display = str(salary) if salary else "Competitivo"

                jobs.append(
                    {
                        "title": title,
                        "company": company,
                        "location": location_display,
                        "salary": salary_display,
                        "description_snippet": description_snippet,
                        "url_source": url_source,
                    }
                )
            except Exception:
                continue

        status = "ok" if jobs else "ok_filtered_empty"
        print(
            f"✅ RemoteOK feed sano ({len(raw_items)} brutas) -> {len(jobs)} ofertas en España."
        )
        report = {
            "jobs": jobs,
            "raw_count": len(raw_items),
            "filtered_count": len(jobs),
            "status": status,
            "error": None,
        }
        _STATE.last_report = report
        return report

    except Exception as e:
        print(f"❌ Error en RemoteOK: {e}")
        report = {
            "jobs": [],
            "raw_count": 0,
            "filtered_count": 0,
            "status": "error",
            "error": str(e)[:180],
        }
        _STATE.last_report = report
        return report


def get_remoteok_jobs():
    return get_remoteok_jobs_report()["jobs"]
