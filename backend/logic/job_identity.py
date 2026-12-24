"""Utilidades de identidad de ofertas para inserciones en `jobs` (BUG-001/005/007).

`jobs.id` es VARCHAR(255) PRIMARY KEY sin DEFAULT, por lo que toda inserción
desde Python debe generar el id de forma explícita.
"""
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
import uuid

_REMOTE_RE = re.compile(
    r'\b(remot[eo]|teletrabajo|100\s*%\s*remot[eo]|work\s*from\s*home|wfh|anywhere|fully\s*remote)\b',
    re.IGNORECASE,
)
_HYBRID_RE = re.compile(r'\b(h[ií]brid[oa]|hybrid)\b', re.IGNORECASE)
_TECH_HYBRID_FALSE_POSITIVE_RE = re.compile(
    r'\b(?:'
    r'hybrid\s+(?:cloud|multi[\s-]?cloud|architecture|apps?|mobile|models?|ai|ml|systems?|databases?|storage|networks?|infra(?:structure)?|compute|learning|frameworks?|environments?|workloads?)|'
    r'(?:modelo|arquitectura|entorno|nube|infraestructura|sistema)\s+h[ií]brid[oa]|'
    r'cloud\s+h[ií]brid[oa]|'
    r'h[ií]brid[oa]\s+(?:cloud|multi[\s-]?cloud|sql|nosql)'
    r')\b',
    re.IGNORECASE,
)
_ONSITE_RE = re.compile(r'\b(presencial|on[\s-]?site|in[\s-]?office)\b', re.IGNORECASE)

_TRACKING_QUERY_PARAMS = frozenset({
    'fbclid', 'gclid', 'gbraid', 'wbraid', 'mc_cid', 'mc_eid',
    'ref', 'ref_src', 'trk', 'trkcampaign', 'tracking', 'trackingid',
    'yclid', 'msclkid', '_hsenc', '_hsmi', 'igshid',
})


def canonicalize_job_url(url: str) -> str:
    """Normaliza una URL de oferta eliminando UTMs, tokens de tracking y fragmentos (M07-009)."""
    raw = str(url or '').strip()
    if not raw:
        return ''
    try:
        parts = urlsplit(raw)
        if not parts.scheme or not parts.netloc:
            return raw
        scheme = parts.scheme.lower()
        netloc = parts.netloc.lower()
        if (scheme == 'https' and netloc.endswith(':443')) or (scheme == 'http' and netloc.endswith(':80')):
            netloc = netloc.rsplit(':', 1)[0]
        filtered_qs = sorted(
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if not k.lower().startswith('utm_') and k.lower() not in _TRACKING_QUERY_PARAMS
        )
        new_query = urlencode(filtered_qs, doseq=True)
        path = parts.path or '/'
        if len(path) > 1 and path.endswith('/'):
            path = path.rstrip('/')
        return urlunsplit((scheme, netloc, path, new_query, ''))
    except Exception:
        return raw


_SPAIN_CITY_ALIASES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('San Sebastián', re.compile(r'\b(?:san\s+sebasti[aá]n|donostia(?:\s*-\s*san\s+sebasti[aá]n)?|gipuzkoa|guip[uú]zcoa)\b', re.IGNORECASE)),
    ('A Coruña', re.compile(r'\b(?:a\s+coru[nñ]a|la\s+coru[nñ]a|coru[nñ]a)\b', re.IGNORECASE)),
    ('Palma', re.compile(r'\b(?:palma(?:\s+de\s+mallorca)?|mallorca|illes?\s+balears?|baleares)\b', re.IGNORECASE)),
    ('Las Palmas', re.compile(r'\b(?:las\s+palmas(?:\s+de\s+gran\s+canaria)?|gran\s+canaria)\b', re.IGNORECASE)),
    ('Madrid', re.compile(r'\bmadrid\b', re.IGNORECASE)),
    ('Barcelona', re.compile(r'\b(?:barcelona|bcn)\b', re.IGNORECASE)),
    ('Valencia', re.compile(r'\bval[eè]ncia\b', re.IGNORECASE)),
    ('Málaga', re.compile(r'\bm[aá]laga\b', re.IGNORECASE)),
    ('Sevilla', re.compile(r'\bsevilla\b', re.IGNORECASE)),
    ('Bilbao', re.compile(r'\b(?:bilbao|bilbo|bizkaia|vizcaya)\b', re.IGNORECASE)),
    ('Zaragoza', re.compile(r'\bzaragoza\b', re.IGNORECASE)),
    ('Alicante', re.compile(r'\b(?:alicante|alacant)\b', re.IGNORECASE)),
    ('Murcia', re.compile(r'\bmurcia\b', re.IGNORECASE)),
    ('Vigo', re.compile(r'\bvigo\b', re.IGNORECASE)),
    ('Granada', re.compile(r'\bgranada\b', re.IGNORECASE)),
    ('Pamplona', re.compile(r'\b(?:pamplona|iru[nñ]a|navarra)\b', re.IGNORECASE)),
    ('Valladolid', re.compile(r'\bvalladolid\b', re.IGNORECASE)),
    ('Santander', re.compile(r'\b(?:santander|cantabria)\b', re.IGNORECASE)),
    ('Oviedo', re.compile(r'\boviedo\b', re.IGNORECASE)),
    ('Gijón', re.compile(r'\bgij[oó]n\b', re.IGNORECASE)),
    ('Córdoba', re.compile(r'\bc[oó]rdoba\b', re.IGNORECASE)),
    ('Elche', re.compile(r'\belche\b', re.IGNORECASE)),
    ('Vitoria', re.compile(r'\b(?:vitoria(?:\s*-\s*gasteiz)?|gasteiz|[aá]lava)\b', re.IGNORECASE)),
    ('Tarragona', re.compile(r'\btarragona\b', re.IGNORECASE)),
    ('Girona', re.compile(r'\bgirona\b', re.IGNORECASE)),
    ('Lleida', re.compile(r'\blleida\b', re.IGNORECASE)),
    ('Almería', re.compile(r'\balmer[ií]a\b', re.IGNORECASE)),
    ('Toledo', re.compile(r'\btoledo\b', re.IGNORECASE)),
)
_SPAIN_COUNTRY_RE = re.compile(r'\b(?:spain|espa[nñ]a|espana)\b', re.IGNORECASE)
_EUROPE_LOC_RE = re.compile(r'\b(?:europe|europa|emea)\b', re.IGNORECASE)


def is_spain_location(raw_location: str | None) -> bool:
    """Indica si una ubicación menciona España o alguna ciudad/provincia española."""
    loc = str(raw_location or '').strip()
    if not loc:
        return False
    if _SPAIN_COUNTRY_RE.search(loc):
        return True
    return any(rx.search(loc) for _, rx in _SPAIN_CITY_ALIASES)


def normalize_location(
    raw_location: str | None,
    *,
    default: str = 'España',
    remote_country_label: str = 'España (Remoto)',
    collapse_spain: bool = False,
    append_spain: bool = False,
) -> str:
    """Centraliza normalización de ubicaciones con alias españoles completos (M07-018)."""
    loc = re.sub(r'\s+', ' ', str(raw_location or '').strip())
    if not loc:
        return default

    is_remote = bool(_REMOTE_RE.search(loc))
    found_city = None
    for city_label, rx in _SPAIN_CITY_ALIASES:
        if rx.search(loc):
            found_city = city_label
            break

    has_spain = bool(_SPAIN_COUNTRY_RE.search(loc)) or found_city is not None

    if collapse_spain and has_spain:
        return 'España'
    if is_remote:
        if found_city:
            return f'Remoto ({found_city})'
        if has_spain:
            return remote_country_label
        return 'Remoto'
    if found_city:
        return f'{found_city}, España' if append_spain else found_city
    if has_spain:
        return 'España'
    if _EUROPE_LOC_RE.search(loc):
        return 'Europa / España'
    if len(loc) > 60 or '\n' in loc:
        return default
    return loc


def new_job_id() -> str:
    """UUIDv4 como cadena de 36 caracteres (mismo formato que el frontend)."""
    return str(uuid.uuid4())


def infer_work_mode(title: str = '', location: str = '', description: str = ''):
    """Devuelve 'remote' | 'hybrid' | 'onsite' | None (valores del ENUM de `jobs.work_mode`).

    Prioridad: híbrido > remoto > presencial explícito. Neutraliza expresiones técnicas
    como 'hybrid cloud' o 'modelo híbrido' para evitar falsos positivos (M07-017).
    """
    text = f"{title or ''} {location or ''} {(description or '')[:600]}"
    hybrid_probe = _TECH_HYBRID_FALSE_POSITIVE_RE.sub(' ', text)
    if _HYBRID_RE.search(hybrid_probe):
        return 'hybrid'
    if _REMOTE_RE.search(text):
        return 'remote'
    if _ONSITE_RE.search(text):
        return 'onsite'
    return None


_ENGLISH_C1_RE = re.compile(
    r"\b(?:fluent\s+english|c1(?:\s*/\s*c2)?\s+english|ingl[eé]s\s+(?:alto|avanzado|fluido|nativo|biling[uü]e|c1|c2)|english\s+(?:proficiency|required|mandatory)|working\s+language\s+is\s+english|full\s+professional\s+english)\b",
    re.IGNORECASE,
)
_ENGLISH_B2_RE = re.compile(
    r"\b(?:b2\s+(?:de\s+)?ingl[eé]s|ingl[eé]s\s+(?:medio[\s-]?alto|b2|conversacional)|intermediate[\s-]+english|good\s+(?:level\s+of\s+)?english|business\s+english)\b",
    re.IGNORECASE,
)
_ENGLISH_BASIC_RE = re.compile(
    r"\b(?:ingl[eé]s\s+(?:b[aá]sico|t[eé]cnico|a2|b1|lectura)|basic\s+english|english\s+is\s+a\s+plus)\b",
    re.IGNORECASE,
)
_ENGLISH_NONE_RE = re.compile(
    r"\b(?:no\s+(?:se\s+requiere|necesita)\s+ingl[eé]s|no\s+english\s+required|solo\s+espa[ñn]ol)\b",
    re.IGNORECASE,
)

_VISA_YES_RE = re.compile(
    r"\b(?:visa\s+sponsorship(?:\s+available|\s+provided|\s+offered)?|we\s+sponsor\s+visas?|relocation\s+(?:and\s+)?visa|patrocinio\s+de\s+visado)\b",
    re.IGNORECASE,
)
_VISA_NO_RE = re.compile(
    r"\b(?:no\s+visa\s+sponsorship|unable\s+to\s+sponsor|cannot\s+sponsor|sin\s+patrocinio\s+de\s+visado|work\s+permit\s+required|must\s+(?:be\s+)?eligible\s+to\s+work\s+in\s+(?:spain|eu|europe)\s+without\s+sponsorship)\b",
    re.IGNORECASE,
)


def extract_language_and_visa(title: str = "", raw_html: str = "") -> tuple[str | None, bool | None]:
    """Extrae nivel de inglés ('none'|'basic'|'b2'|'c1_fluent') y visa_sponsorship antes de truncar (M07-016)."""
    clean = re.sub(r"<[^>]+>", " ", f"{title or ''}\n{raw_html or ''}")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not clean:
        return None, None

    english_level: str | None = None
    if _ENGLISH_NONE_RE.search(clean):
        english_level = "none"
    elif _ENGLISH_C1_RE.search(clean):
        english_level = "c1_fluent"
    elif _ENGLISH_B2_RE.search(clean):
        english_level = "b2"
    elif _ENGLISH_BASIC_RE.search(clean):
        english_level = "basic"

    visa_sponsorship: bool | None = None
    if _VISA_NO_RE.search(clean):
        visa_sponsorship = False
    elif _VISA_YES_RE.search(clean):
        visa_sponsorship = True

    return english_level, visa_sponsorship


def is_recent_pubdate(raw_date: str | int | float | None, max_days: int = 30) -> bool:
    """Valida si una fecha de publicación (RSS RFC2822, ISO8601 o epoch) entra en la ventana max_days (M07-005)."""
    if raw_date is None or raw_date == "":
        return True
    dt: datetime | None = None
    try:
        if isinstance(raw_date, (int, float)):
            ts = float(raw_date)
            if ts > 1e12:
                ts = ts / 1000.0
            dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        else:
            raw_s = str(raw_date).strip()
            if raw_s.isdigit():
                ts = float(raw_s)
                if ts > 1e12:
                    ts = ts / 1000.0
                dt = datetime.fromtimestamp(ts, tz=timezone.utc)
            else:
                try:
                    dt = datetime.fromisoformat(raw_s.replace("Z", "+00:00"))
                except ValueError:
                    dt = parsedate_to_datetime(raw_s)
    except Exception:
        return True

    if dt is None:
        return True
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    cutoff = datetime.now(timezone.utc) - timedelta(days=max_days)
    return dt >= cutoff
