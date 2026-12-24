import re
import threading
from typing import Any

from logic.job_identity import extract_language_and_visa, normalize_location
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import safe_http_get

_HTTP_CLIENT = ScraperHttpClient("remoteok", timeout=(5, 20))
from logic.tdm import format_source_snippet, is_scraping_allowed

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


def _normalize_spain_display_location(location_raw: str) -> str:
    return normalize_location(location_raw, default="España (Remoto)", remote_country_label="España (Remoto)")


def get_remoteok_jobs_report() -> dict[str, Any]:
    """Obtiene ofertas de RemoteOK filtradas estrictamente a España con estado de salud del feed."""
    print("🚀 Conectando con API de RemoteOK (Filtrando España)...")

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
        response = _HTTP_CLIENT.get(REMOTEOK_API_URL, http_get=safe_http_get)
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
                eng_level, visa_flag = extract_language_and_visa(title, description_raw)
                # Cumplimiento ToS Remote OK + redacción RGPD vía helper compartido
                description_snippet = format_source_snippet(
                    "remoteok",
                    description_raw,
                    "Oferta tecnológica en España.",
                )

                location_display = _normalize_spain_display_location(location_raw)
                raw_min = item.get("salary_min")
                raw_max = item.get("salary_max")
                s_min = int(raw_min) if isinstance(raw_min, (int, float)) and raw_min > 0 else None
                s_max = int(raw_max) if isinstance(raw_max, (int, float)) and raw_max > 0 else None
                if s_min and s_max and s_max >= s_min:
                    salary_display = f"{s_min} - {s_max} USD"
                elif s_min:
                    salary_display = f"{s_min} USD"
                elif s_max:
                    salary_display = f"{s_max} USD"
                else:
                    salary_display = "Competitivo"

                jobs.append(
                    {
                        "title": title,
                        "company": company,
                        "location": location_display,
                        "salary": salary_display,
                        "description_snippet": description_snippet,
                        "url_source": url_source,
                        "english_level": eng_level,
                        "visa_sponsorship": visa_flag,
                        "source_key": "remoteok",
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
