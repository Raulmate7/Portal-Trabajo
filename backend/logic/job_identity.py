"""Utilidades de identidad de ofertas para inserciones en `jobs` (BUG-001/005/007).

`jobs.id` es VARCHAR(255) PRIMARY KEY sin DEFAULT, por lo que toda inserción
desde Python debe generar el id de forma explícita.
"""
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import re
import uuid

_REMOTE_RE = re.compile(
    r'\b(remot[eo]|teletrabajo|100\s*%\s*remot[eo]|work\s*from\s*home|wfh|anywhere|fully\s*remote)\b',
    re.IGNORECASE,
)
_HYBRID_RE = re.compile(r'\b(h[ií]brid[oa]|hybrid)\b', re.IGNORECASE)
_ONSITE_RE = re.compile(r'\b(presencial|on[\s-]?site|in[\s-]?office)\b', re.IGNORECASE)


def new_job_id() -> str:
    """UUIDv4 como cadena de 36 caracteres (mismo formato que el frontend)."""
    return str(uuid.uuid4())


def infer_work_mode(title: str = '', location: str = '', description: str = ''):
    """Devuelve 'remote' | 'hybrid' | 'onsite' | None (valores del ENUM de `jobs.work_mode`).

    Prioridad: híbrido > remoto > presencial explícito. Si no hay señal clara se
    devuelve None (columna NULL) en lugar de adivinar.
    """
    text = f"{title or ''} {location or ''} {(description or '')[:600]}"
    if _HYBRID_RE.search(text):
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
