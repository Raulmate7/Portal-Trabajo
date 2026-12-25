"""
TDM Compliance Gate & Robots.txt Enforcement (LEG-029, LEG-030, BACK-031).
Cumple con Directiva (UE) 2019/790 Art. 4 (W3C TDMRep) y RFC 9309 (robots.txt).
"""

from collections import OrderedDict
import re
import threading
import time
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser
from logic.privacy import DEFAULT_USER_AGENT
from logic.ssrf import safe_http_get

_ROBOTS_CACHE: OrderedDict[str, tuple[RobotFileParser | None, float]] = OrderedDict()
_ROBOTS_CACHE_MAX = 500
_ROBOTS_LOCK = threading.Lock()
_ROBOTS_TTL_SECONDS = 3600
_ROBOTS_ERROR_TTL_SECONDS = 300
_META_TAG_RE = re.compile(r"<meta\b[^>]*>", re.IGNORECASE)
_META_ATTR_RE = re.compile(r"""(\w[\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))""")
_X_ROBOTS_BLOCK_RE = re.compile(
    r"\b(?:noindex|noai|noimageai|nosnippet|noarchive)\b|\bmax-snippet\s*:\s*0\b",
    re.IGNORECASE,
)


def _cache_set(origin: str, rp: RobotFileParser | None, expires_at: float) -> None:
    with _ROBOTS_LOCK:
        _ROBOTS_CACHE[origin] = (rp, expires_at)
        _ROBOTS_CACHE.move_to_end(origin)
        while len(_ROBOTS_CACHE) > _ROBOTS_CACHE_MAX:
            _ROBOTS_CACHE.popitem(last=False)


def _get_robot_parser(base_origin: str) -> RobotFileParser | None:
    now = time.time()
    with _ROBOTS_LOCK:
        cached = _ROBOTS_CACHE.get(base_origin)
        if cached is not None:
            rp_cached, expires_at = cached
            if now < expires_at:
                _ROBOTS_CACHE.move_to_end(base_origin)
                return rp_cached

    rp = RobotFileParser()
    robots_url = f"{base_origin}/robots.txt"
    try:
        res = safe_http_get(
            robots_url,
            headers={"User-Agent": DEFAULT_USER_AGENT},
            timeout=(3, 6),
            max_bytes=512 * 1024,
        )
        if res.status_code == 200:
            rp.parse(res.text.splitlines())
            _cache_set(base_origin, rp, now + _ROBOTS_TTL_SECONDS)
            return rp
        # Si 404/410 -> sin restricciones explícitas en robots.txt
        if res.status_code in (404, 410):
            _cache_set(base_origin, None, now + _ROBOTS_TTL_SECONDS)
            return None
        # En 403/429/5xx aplicamos fail-closed conservador
        rp.parse(["User-agent: *", "Disallow: /"])
        _cache_set(base_origin, rp, now + _ROBOTS_ERROR_TTL_SECONDS)
        return rp
    except Exception:
        # Fail-closed ante timeouts/errores de red en robots.txt (BUG-048)
        rp.parse(["User-agent: *", "Disallow: /"])
        _cache_set(base_origin, rp, now + _ROBOTS_ERROR_TTL_SECONDS)
        return rp


def get_crawl_delay(url: str, user_agent: str = DEFAULT_USER_AGENT) -> float | None:
    """Devuelve Crawl-delay declarado en robots.txt si existe (RFC 9309)."""
    parsed = urlparse(url)
    if not parsed.scheme or not parsed.netloc:
        return None
    rp = _get_robot_parser(f"{parsed.scheme}://{parsed.netloc}")
    if rp is None:
        return None
    try:
        delay = rp.crawl_delay(user_agent)
        return float(delay) if delay is not None else None
    except Exception:
        return None


def has_html_tdm_reservation(html_body: str | None) -> bool:
    if not html_body:
        return False
    # R3-M09-014: Parsear atributos independientemente del orden (name antes o después de content) en 32 KB
    head_chunk = html_body[:32768]
    for match in _META_TAG_RE.finditer(head_chunk):
        attrs: dict[str, str] = {}
        for attr_m in _META_ATTR_RE.finditer(match.group(0)):
            key = attr_m.group(1).lower()
            val = attr_m.group(2) if attr_m.group(2) is not None else (
                attr_m.group(3) if attr_m.group(3) is not None else (attr_m.group(4) or "")
            )
            attrs[key] = val.strip().lower()
        name = attrs.get("name", "")
        content = attrs.get("content", "")
        if name == "tdm-reservation":
            parts = [p.strip() for p in content.split(",") if p.strip()]
            if "1" in parts:
                return True
        elif name == "tdm-policy" and content:
            return True
        elif name in ("robots", "googlebot") and _X_ROBOTS_BLOCK_RE.search(content):
            return True
    return False


def is_scraping_allowed(
    url: str,
    response_headers: dict | None = None,
    user_agent: str = DEFAULT_USER_AGENT,
    html_body: str | None = None,
) -> bool:
    """Verifica robots.txt (RFC 9309), cabeceras TDM-Reservation/TDM-Policy/X-Robots-Tag y meta HTML."""
    parsed = urlparse(url)
    if not parsed.scheme or not parsed.netloc:
        return False

    origin = f"{parsed.scheme}://{parsed.netloc}"
    rp = _get_robot_parser(origin)
    if rp is not None:
        if not rp.can_fetch(user_agent, url):
            return False

    if response_headers:
        lower_headers = {str(k).lower().strip(): str(v).lower().strip() for k, v in response_headers.items()}
        tdm_res_vals = [v.strip() for v in lower_headers.get("tdm-reservation", "").split(",") if v.strip()]
        if "1" in tdm_res_vals:
            return False
        # R3-M09-014: Evaluar TDM-Policy (cualquier política declarada no vacía se trata fail-closed)
        tdm_policy = lower_headers.get("tdm-policy", "").strip()
        if tdm_policy and tdm_policy not in ("none", "allow", "0"):
            return False
        x_robots = lower_headers.get("x-robots-tag", "")
        if x_robots and _X_ROBOTS_BLOCK_RE.search(x_robots):
            return False

    if has_html_tdm_reservation(html_body):
        return False

    return True


def redact_pii_contact(text: str) -> str:
    """Enmascara correos electrónicos y teléfonos accidentales (RGPD Art. 5.1.c)."""
    if not text:
        return ""
    cleaned = re.sub(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", "[contacto en oferta]", str(text))
    cleaned = re.sub(r"(?<!\d)(?:\+\d{1,3}[\s\-]?)?(?:\(\d{2,4}\)[\s\-]?)?\d{3}[\s\-]\d{2,3}[\s\-]\d{2,4}(?!\d)", "[contacto en oferta]", cleaned)
    return cleaned


def truncate_snippet(text: str, max_chars: int = 200) -> str:
    """Normaliza espacios y trunca el extracto a <= max_chars caracteres (extracto no sustancial)."""
    if not text:
        return ""
    clean = re.sub(r"<[^>]+>", " ", str(text))
    clean = re.sub(r"\s+", " ", clean).strip()
    if len(clean) <= max_chars:
        return clean
    return clean[: max(0, max_chars - 3)].rstrip() + "..."


def format_source_snippet(source_key: str, raw_html: str, fallback: str = "") -> str:
    """Aplica atribución [Fuente: ...], redacción RGPD PII y límite sui generis por fuente (M07-004)."""
    from logic.sources_registry import get_source_policy

    policy = get_source_policy(source_key)
    short_name = str(policy.get("name_short") or policy.get("name") or source_key).strip()
    max_total = int(policy.get("max_snippet_chars") or 280)
    prefix = f"[Fuente: {short_name}] " if short_name else ""
    body_budget = max(40, max_total - len(prefix))

    candidate = redact_pii_contact(raw_html or "")
    body = truncate_snippet(candidate, max_chars=body_budget)
    if not body and fallback:
        body = truncate_snippet(redact_pii_contact(fallback), max_chars=body_budget)
    return truncate_snippet(f"{prefix}{body}".strip(), max_chars=max_total)
