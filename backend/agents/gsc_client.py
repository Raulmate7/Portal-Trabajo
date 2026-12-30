"""Conector ligero de solo lectura para Google Search Console API (cryptography + httpx)."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

MADRID_TZ = ZoneInfo("Europe/Madrid")
_GSC_CLIENT: Optional[httpx.Client] = None


def _get_gsc_http_client() -> httpx.Client:
    global _GSC_CLIENT
    if _GSC_CLIENT is None or _GSC_CLIENT.is_closed:
        _GSC_CLIENT = httpx.Client(
            limits=httpx.Limits(max_keepalive_connections=4, max_connections=8),
            follow_redirects=False,
        )
    return _GSC_CLIENT


def _gsc_post_with_retry(url: str, *, timeout: float = 25.0, **kwargs: Any) -> httpx.Response:
    client = _get_gsc_http_client()
    resp = client.post(url, timeout=timeout, **kwargs)
    if resp.status_code in (429, 502, 503, 504):
        time.sleep(1.0)
        resp = client.post(url, timeout=timeout, **kwargs)
    return resp
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote, urlparse

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding


GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly"
TOKEN_URI = "https://oauth2.googleapis.com/token"
_TOKEN_CACHE: dict[str, tuple[str, float]] = {}


@dataclass
class GscPageMetric:
    slug: str
    route_prefix: str
    impressions: int
    clicks: int
    avg_position: Optional[float]


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _load_service_account_info() -> Optional[dict[str, Any]]:
    raw = (os.getenv("GSC_CREDENTIALS") or os.getenv("GOOGLE_INDEXING_CREDENTIALS") or "").strip()
    if not raw:
        return None
    if raw.startswith("{"):
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else None
        except Exception:
            return None
    path = Path(raw)
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
        except Exception:
            return None
    return None


def _build_signed_jwt(creds: dict[str, Any]) -> str:
    now = int(time.time())
    header = {"alg": "RS256", "typ": "JWT"}
    claims = {
        "iss": creds["client_email"],
        "scope": GSC_SCOPE,
        "aud": TOKEN_URI,
        "iat": now,
        "exp": now + 3600,
    }
    signing_input = (
        f"{_b64url(json.dumps(header, separators=(',', ':')).encode('utf-8'))}."
        f"{_b64url(json.dumps(claims, separators=(',', ':')).encode('utf-8'))}"
    )
    private_key = serialization.load_pem_private_key(
        creds["private_key"].encode("utf-8"),
        password=None,
    )
    signature = private_key.sign(signing_input.encode("utf-8"), padding.PKCS1v15(), hashes.SHA256())
    return f"{signing_input}.{_b64url(signature)}"


def _candidate_site_urls(configured_site: str) -> list[str]:
    primary = (configured_site or "https://portalempleoit.com/").strip()
    candidates = [primary]
    if primary.startswith("http://") or primary.startswith("https://"):
        host = (urlparse(primary).hostname or "").lower().removeprefix("www.")
        if host:
            alt = f"sc-domain:{host}"
            if alt not in candidates:
                candidates.append(alt)
    elif primary.startswith("sc-domain:"):
        domain = primary.split("sc-domain:", 1)[1].strip()
        if domain:
            alt = f"https://{domain}/"
            if alt not in candidates:
                candidates.append(alt)
    return candidates


def _get_access_token_and_candidates() -> Optional[tuple[str, list[str]]]:
    creds = _load_service_account_info()
    if not creds or not creds.get("client_email") or not creds.get("private_key"):
        return None

    cred_fp = hashlib.sha256(
        f"{creds.get('client_email', '')}:{creds.get('private_key', '')}".encode("utf-8")
    ).hexdigest()[:16]
    cached_tok = _TOKEN_CACHE.get(cred_fp)
    if cached_tok and cached_tok[1] > time.time() + 60:
        access_token = cached_tok[0]
    else:
        assertion = _build_signed_jwt(creds)
        token_resp = _gsc_post_with_retry(
            TOKEN_URI,
            data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": assertion,
            },
            timeout=15.0,
        )
        token_resp.raise_for_status()
        access_token = token_resp.json()["access_token"]
        _TOKEN_CACHE[cred_fp] = (access_token, time.time() + 3000)

    candidates = _candidate_site_urls(os.getenv("GSC_SITE_URL", "https://portalempleoit.com/"))
    return access_token, candidates


def _query_gsc_with_fallback(payload_base: dict[str, Any], *, max_pages: int = 1, row_limit: int = 2000) -> Optional[list[dict[str, Any]]]:
    auth = _get_access_token_and_candidates()
    if auth is None:
        return None
    access_token, candidates = auth

    rows: list[dict[str, Any]] = []
    any_success = False
    last_error: Optional[Exception] = None

    for candidate in candidates:
        encoded_site = quote(candidate, safe="")
        query_url = f"https://www.googleapis.com/webmasters/v3/sites/{encoded_site}/searchAnalytics/query"
        candidate_rows: list[dict[str, Any]] = []
        candidate_failed = False

        for page_idx in range(max_pages):
            payload = {
                **payload_base,
                "rowLimit": row_limit,
                "startRow": page_idx * row_limit,
            }
            gsc_resp = _gsc_post_with_retry(
                query_url,
                headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                json=payload,
                timeout=25.0,
            )
            if gsc_resp.status_code in (403, 404) and page_idx == 0:
                try:
                    gsc_resp.raise_for_status()
                except Exception as exc:
                    last_error = exc
                candidate_failed = True
                break
            gsc_resp.raise_for_status()
            any_success = True
            page_rows = gsc_resp.json().get("rows") or []
            candidate_rows.extend(page_rows)
            if len(page_rows) < row_limit:
                break

        if not candidate_failed and candidate_rows:
            rows = candidate_rows
            break

    if not any_success and last_error is not None:
        raise last_error
    return rows


def fetch_gsc_site_daily_trend(days: int = 14) -> Optional[list[dict[str, Any]]]:
    """Devuelve serie diaria agregada (sin PII) de impresiones/clics/posición del sitio."""
    end_dt = datetime.now(MADRID_TZ).date() - timedelta(days=2)  # Solo días cerrados en GSC
    start_dt = end_dt - timedelta(days=max(1, days - 1))
    rows = _query_gsc_with_fallback(
        {
            "startDate": start_dt.isoformat(),
            "endDate": end_dt.isoformat(),
            "dimensions": ["date"],
        },
        max_pages=1,
        row_limit=100,
    )
    if rows is None:
        return None
    out: list[dict[str, Any]] = []
    for row in rows:
        keys = row.get("keys") or []
        if not keys:
            continue
        out.append(
            {
                "date": str(keys[0]),
                "impressions": int(round(float(row.get("impressions") or 0))),
                "clicks": int(round(float(row.get("clicks") or 0))),
                "position": round(float(row.get("position") or 0.0), 2),
            }
        )
    out.sort(key=lambda item: item["date"])
    return out


def fetch_gsc_spain_opportunities(
    days: int = 28,
    min_impressions: int = 50,
    min_pos: float = 4.0,
    max_pos: float = 30.0,
) -> Optional[list[dict[str, Any]]]:
    """Devuelve URLs en España (país 'esp') con impresiones altas y posición 4–30 (sin PII)."""
    end_dt = datetime.now(MADRID_TZ).date() - timedelta(days=2)
    start_dt = end_dt - timedelta(days=max(1, days))
    rows = _query_gsc_with_fallback(
        {
            "startDate": start_dt.isoformat(),
            "endDate": end_dt.isoformat(),
            "dimensions": ["page"],
            "dimensionFilterGroups": [
                {
                    "groupType": "and",
                    "filters": [
                        {
                            "dimension": "country",
                            "operator": "equals",
                            "expression": "esp",
                        }
                    ],
                }
            ],
        },
        max_pages=2,
        row_limit=1000,
    )
    if rows is None:
        return None

    opps: list[dict[str, Any]] = []
    for row in rows:
        keys = row.get("keys") or []
        if not keys:
            continue
        impressions = int(round(float(row.get("impressions") or 0)))
        clicks = int(round(float(row.get("clicks") or 0)))
        pos = round(float(row.get("position") or 0.0), 2)
        if impressions >= min_impressions and min_pos <= pos <= max_pos:
            parsed = urlparse(str(keys[0]))
            path = parsed.path or "/"
            opps.append(
                {
                    "path": path,
                    "impressions": impressions,
                    "clicks": clicks,
                    "ctr_pct": round((clicks / impressions) * 100.0, 2) if impressions else 0.0,
                    "position": pos,
                }
            )
    opps.sort(key=lambda item: item["impressions"], reverse=True)
    return opps[:50]


def fetch_gsc_editorial_metrics(days: int = 28) -> Optional[dict[str, GscPageMetric]]:
    """Consulta impresiones, clics y posición media en GSC de los últimos `days` días.

    Si la propiedad configurada devuelve 403/404 o vacío, prueba automáticamente el formato alternativo
    (`sc-domain:` vs URL-prefix). Devuelve None si las credenciales aún no están configuradas.
    """
    end_dt = datetime.now(MADRID_TZ).date()
    start_dt = end_dt - timedelta(days=max(1, days))

    rows = _query_gsc_with_fallback(
        {
            "startDate": start_dt.isoformat(),
            "endDate": end_dt.isoformat(),
            "dimensions": ["page"],
            "dimensionFilterGroups": [
                {
                    "groupType": "and",
                    "filters": [
                        {
                            "dimension": "page",
                            "operator": "includingRegex",
                            "expression": "/(blog|noticias)/[^/?#]+",
                        }
                    ],
                }
            ],
        },
        max_pages=5,
        row_limit=2000,
    )
    if rows is None:
        return None

    metrics_by_slug: dict[str, GscPageMetric] = {}
    for row in rows:
        keys = row.get("keys") or []
        if not keys:
            continue
        parsed = urlparse(str(keys[0]))
        parts = [seg for seg in parsed.path.strip("/").split("/") if seg]
        if len(parts) < 2 or parts[0] not in ("blog", "noticias"):
            continue
        route_prefix = parts[0]
        slug = parts[1].lower()
        impressions = int(round(float(row.get("impressions") or 0)))
        clicks = int(round(float(row.get("clicks") or 0)))
        pos = row.get("position")
        avg_pos = round(float(pos), 2) if pos is not None else None

        existing = metrics_by_slug.get(slug)
        if existing:
            tot_imp = existing.impressions + impressions
            tot_clk = existing.clicks + clicks
            weighted_pos = None
            if existing.avg_position is not None and avg_pos is not None and tot_imp > 0:
                weighted_pos = round(
                    ((existing.avg_position * existing.impressions) + (avg_pos * impressions)) / tot_imp,
                    2,
                )
            else:
                weighted_pos = existing.avg_position if existing.avg_position is not None else avg_pos
            metrics_by_slug[slug] = GscPageMetric(
                slug=slug,
                route_prefix=route_prefix,
                impressions=tot_imp,
                clicks=tot_clk,
                avg_position=weighted_pos,
            )
        else:
            metrics_by_slug[slug] = GscPageMetric(
                slug=slug,
                route_prefix=route_prefix,
                impressions=impressions,
                clicks=clicks,
                avg_position=avg_pos,
            )

    return metrics_by_slug


def classify_gsc_template(path: str) -> str:
    """Agrupa rutas de Search Console por plantilla principal."""
    p = (path or "/").strip().lower()
    if p.startswith("/job/"):
        return "/job/"
    if p.startswith("/trabajos/") or p.startswith("/trabajo-") or p == "/trabajo-remoto":
        return "/trabajos/"
    if p.startswith("/salarios") or p.startswith("/cuanto-gana"):
        return "/salarios/"
    if p.startswith("/empresas"):
        return "/empresas/"
    if p.startswith("/observatorio-transparencia-salarial"):
        return "/observatorio/"
    if p.startswith("/blog/") or p.startswith("/noticias/"):
        return "/editorial/"
    return "other"


def fetch_gsc_template_metrics(days: int = 28, *, scope: str | None = None) -> Optional[dict[str, Any]]:
    """Consulta métricas GSC agregadas por plantilla, soportando `scope='generativeAi'`.

    Si la API rechaza `scope` (ej. propiedad aún sin habilitación), devuelve `None` sin lanzar.
    """
    end_dt = datetime.now(MADRID_TZ).date() - timedelta(days=2)
    start_dt = end_dt - timedelta(days=max(1, days))
    payload: dict[str, Any] = {
        "startDate": start_dt.isoformat(),
        "endDate": end_dt.isoformat(),
        "dimensions": ["page"],
    }
    if scope:
        payload["scope"] = scope

    try:
        rows = _query_gsc_with_fallback(payload, max_pages=2, row_limit=1000)
    except Exception:
        return None
    if rows is None:
        return None

    templates: dict[str, dict[str, Any]] = {}
    total_clicks = 0
    total_impressions = 0
    for row in rows:
        keys = row.get("keys") or []
        if not keys:
            continue
        parsed = urlparse(str(keys[0]))
        tpl = classify_gsc_template(parsed.path or "/")
        imp = int(round(float(row.get("impressions") or 0)))
        clk = int(round(float(row.get("clicks") or 0)))
        total_impressions += imp
        total_clicks += clk
        entry = templates.setdefault(tpl, {"pages": 0, "impressions": 0, "clicks": 0})
        entry["pages"] += 1
        entry["impressions"] += imp
        entry["clicks"] += clk

    for entry in templates.values():
        entry["ctr_pct"] = round((entry["clicks"] / entry["impressions"]) * 100.0, 2) if entry["impressions"] else 0.0

    return {
        "scope": scope or "all",
        "start_date": start_dt.isoformat(),
        "end_date": end_dt.isoformat(),
        "total_impressions": total_impressions,
        "total_clicks": total_clicks,
        "total_ctr_pct": round((total_clicks / total_impressions) * 100.0, 2) if total_impressions else 0.0,
        "by_template": templates,
    }


def fetch_gsc_generative_ai_metrics(days: int = 28) -> Optional[dict[str, Any]]:
    """Atajo para consultar visibilidad en funciones de IA generativa (`scope=generativeAi`)."""
    return fetch_gsc_template_metrics(days=days, scope="generativeAi")
