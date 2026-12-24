import concurrent.futures
import hashlib
import html
import os
import re
import threading
import time

import requests
from bs4 import BeautifulSoup
from pydantic import BaseModel, Field

_GOOGLE_TRANSLATE_M_URL = "https://translate.google.com/m"
_PROTTECH_LEFTOVER_RE = re.compile(r"PROTTECH\s*\d+\s*X\s*\d+\s*ZZ", re.IGNORECASE)
_REDIS_CACHE_TTL_SECONDS = 30 * 24 * 3600
_THREAD_LOCAL = threading.local()


class _TranslationSchema(BaseModel):
    translation: str = Field(min_length=1, max_length=5000)


class GoogleTranslator:
    """Cliente ligero compatible para Google Translate móvil sin depender de deep-translator (PYSEC-2022-252)."""

    def __init__(self, source: str = "auto", target: str = "es", timeout: float = 7.0) -> None:
        self.source = (source or "auto").strip()
        self.target = (target or "es").strip()
        self.timeout = timeout

    @staticmethod
    def _get_session() -> requests.Session:
        session = getattr(_THREAD_LOCAL, "google_translate_session", None)
        if session is None:
            session = requests.Session()
            session.headers.update({"User-Agent": "Mozilla/5.0 (compatible; PortalTrabajoIT/1.0)"})
            _THREAD_LOCAL.google_translate_session = session
        return session

    def translate(self, text: str) -> str:
        if not isinstance(text, str):
            raise ValueError("El texto a traducir debe ser str")
        cleaned = text.strip()
        if not cleaned or len(cleaned) > 5000:
            raise ValueError("Texto vacío o excede 5000 caracteres")
        if self.source == self.target:
            return cleaned

        resp = self._get_session().get(
            _GOOGLE_TRANSLATE_M_URL,
            params={"tl": self.target, "sl": self.source, "q": cleaned},
            headers={"User-Agent": "Mozilla/5.0 (compatible; PortalTrabajoIT/1.0)"},
            timeout=self.timeout,
        )
        if resp.status_code == 429:
            raise RuntimeError("Google Translate rate limit (429)")
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Translate HTTP {resp.status_code}")

        soup = BeautifulSoup(resp.text, "html.parser")
        el = soup.find("div", {"class": "result-container"}) or soup.find("div", {"class": "t0"})
        if not el:
            raise ValueError("No se encontró el bloque de traducción en la respuesta")
        return el.get_text(strip=True)


_CONSECUTIVE_FAILURES = 0
_CIRCUIT_OPEN_UNTIL = 0.0
_CB_LOCK = threading.Lock()
_MAX_FAILURES = 3
_COOLDOWN_SECONDS = 300
_TRANSLATE_TIMEOUT_SECONDS = 8.0
_HTML_OR_BLOCK_MARKERS = ("<html", "<!doctype", "<script", "captcha", "too many requests", "429 error")


_REDIS_SINGLETON_LOCK = threading.Lock()
_REDIS_SINGLETON_CLIENT = None
_REDIS_SINGLETON_URL = ""
_SHARED_TRANSLATE_EXECUTOR = concurrent.futures.ThreadPoolExecutor(max_workers=2)


def _get_redis_client():
    global _REDIS_SINGLETON_CLIENT, _REDIS_SINGLETON_URL
    redis_url = (os.getenv("REDIS_URL") or "").strip()
    if not redis_url:
        return None
    with _REDIS_SINGLETON_LOCK:
        if _REDIS_SINGLETON_CLIENT is not None and _REDIS_SINGLETON_URL == redis_url:
            return _REDIS_SINGLETON_CLIENT
        try:
            import redis

            _REDIS_SINGLETON_CLIENT = redis.Redis.from_url(
                redis_url,
                decode_responses=True,
                socket_timeout=1.5,
                socket_connect_timeout=1.5,
            )
            _REDIS_SINGLETON_URL = redis_url
            return _REDIS_SINGLETON_CLIENT
        except Exception:
            return None


def _translation_cache_key(text: str, target_lang: str) -> str:
    digest = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
    return f"tr:{target_lang.strip().lower()}:{digest}"


def _read_translation_cache(key: str) -> str | None:
    client = _get_redis_client()
    if client is None:
        return None
    try:
        val = client.get(key)
        return val if isinstance(val, str) and val.strip() else None
    except Exception:
        return None


def _write_translation_cache(key: str, value: str) -> None:
    client = _get_redis_client()
    if client is None or not value:
        return
    try:
        client.setex(key, _REDIS_CACHE_TTL_SECONDS, value)
    except Exception:
        pass


def _is_valid_translation(original: str, translated: str, *, check_placeholders: bool = True) -> bool:
    if not translated or not isinstance(translated, str):
        return False
    lower = translated.lower()
    if any(marker in lower for marker in _HTML_OR_BLOCK_MARKERS):
        return False
    if check_placeholders and _PROTTECH_LEFTOVER_RE.search(translated):
        return False
    max_len = max(500, len(original) * 4)
    if len(translated) > max_len:
        return False
    return True


def _run_translate_once(text: str, target_lang: str) -> str:
    future = _SHARED_TRANSLATE_EXECUTOR.submit(
        GoogleTranslator(source="auto", target=target_lang).translate,
        text,
    )
    return future.result(timeout=_TRANSLATE_TIMEOUT_SECONDS)


def _consume_llm_translate_quota() -> bool:
    """Tope diario gratuito en Redis cuando translator.py se ejecuta sin conexión BD."""
    client = _get_redis_client()
    if client is None:
        return True
    try:
        from datetime import datetime, timezone

        max_daily = int(os.getenv("LLM_TRANSLATE_MAX_PER_DAY", "40") or 40)
        key = f"tr:llm_budget:{datetime.now(timezone.utc).strftime('%Y-%m-%d')}"
        count = int(client.incr(key))
        if count == 1:
            client.expire(key, 86400)
        return count <= max_daily
    except Exception:
        return True


def _translate_via_free_llm(text: str, target_lang: str) -> str | None:
    if os.getenv("ENABLE_LLM_TRANSLATE_FALLBACK", "true").lower() != "true":
        return None
    if not _consume_llm_translate_quota():
        return None
    try:
        from agents.llm_router import PROFILE_FAST_STRUCTURED, FreeLLMRouter

        router = FreeLLMRouter(conn=None, agent_key="translator_fallback")
        prompt = (
            f"Traduce literalmente este texto técnico IT al idioma '{target_lang}' manteniendo nombres de tecnologías sin modificar "
            f"y sin inventar datos. Responde exclusivamente en JSON válido:\n\n{text.strip()[:1200]}"
        )
        parsed, _meta = router.generate_structured(
            profile=PROFILE_FAST_STRUCTURED,
            prompt=prompt,
            schema_model=_TranslationSchema,
            system_instruction="Eres un traductor técnico conciso para ofertas de empleo IT. Responde siempre en JSON válido.",
        )
        candidate = parsed.translation.strip() if parsed and parsed.translation else ""
        if candidate and _is_valid_translation(text, candidate):
            return candidate
    except Exception:
        return None
    return None


_SPANISH_WORDS_RE = re.compile(
    r"\b(?:desarrollador(?:a)?|ingeniero(?:a)?|programador(?:a)?|experiencia|a[ñn]os|requisitos|salario|brutos|vacante)\b",
    re.IGNORECASE,
)
_LOCATION_NOISE_RE = re.compile(
    r"\b(?:madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|espa[ñn]a|espana|spain|remoto|presencial|h[ií]brido)\b",
    re.IGNORECASE,
)


def _looks_spanish(text: str) -> bool:
    """Heurística ligera para omitir llamada externa ignorando ubicaciones españolas (R3-M07-013)."""
    if not text:
        return False
    stripped = _LOCATION_NOISE_RE.sub(" ", text)
    has_diacritics = bool(re.search(r"[áéíóúüñ¿¡ÁÉÍÓÚÜÑ]", stripped))
    sp_hits = len(_SPANISH_WORDS_RE.findall(stripped))
    if sp_hits >= 2 or (has_diacritics and sp_hits >= 1):
        return True
    return False


def translate_text_strict(text: str, target_lang: str = "es") -> str | None:
    """
    Traduce un texto al idioma destino con caché Redis (30d), validación anti-PROTTECH*,
    circuit breaker y fallback gratuito a FreeLLMRouter cuando el traductor HTTP falla.
    """
    global _CONSECUTIVE_FAILURES, _CIRCUIT_OPEN_UNTIL

    if not text or not str(text).strip():
        return None

    text = re.sub(r"\s+", " ", html.unescape(str(text))).strip()
    if not text:
        return None

    if target_lang == "es" and _looks_spanish(text):
        return text.strip()

    cache_key = _translation_cache_key(text, target_lang)
    cached = _read_translation_cache(cache_key)
    if cached and _is_valid_translation(text, cached):
        return cached

    with _CB_LOCK:
        circuit_open = time.monotonic() < _CIRCUIT_OPEN_UNTIL
    if circuit_open:
        llm_res = _translate_via_free_llm(text, target_lang)
        if llm_res:
            _write_translation_cache(cache_key, llm_res)
        return llm_res

    protected_words = [
        "React", "Spring Boot", "Spring", "Rust", "Golang", "Go", "Docker", "Kubernetes",
        "Node.js", "NodeJS", "Next.js", "NextJS", "Svelte", "Vue", "Angular", "Python",
        "TypeScript", "JavaScript", "Java", "DevOps", "Full Stack", "Full-Stack", "Fullstack",
        "Backend", "Frontend", "Cloud", "AWS", "GCP", "Azure", "Flutter", "Django",
        "FastAPI", "Laravel", "GraphQL", "PostgreSQL", "MySQL", "Redis", "Terraform",
        "SRE", "Site Reliability", "MLOps", "LLM", "C++", "C#", ".NET", "CI/CD",
        "Staff", "Principal", "Lead", "Senior", "Scrum Master", "QA", "SDET",
        "Kafka", "Spark", "Snowflake", "PyTorch", "TensorFlow", "[[[SEP_TR]]]",
    ]
    # Palabras ambiguas en inglés: proteger solo en mayúscula exacta para evitar bloquear verbos comunes
    case_sensitive_set = {"Go", "Lead", "Staff", "Spring"}
    replacements: dict[str, str] = {}
    temp_text = text

    try:
        for i, word in enumerate(protected_words):
            rx_flags = 0 if word in case_sensitive_set else re.IGNORECASE
            pattern = r"(?<![A-Za-z0-9_+#.])" + re.escape(word) + r"(?![A-Za-z0-9_+#])"
            if re.search(pattern, temp_text, rx_flags):
                matched_originals: list[str] = []

                def _replace_with_token(m: re.Match, idx=i, bucket=matched_originals) -> str:
                    token = f"PROTTECH{idx}X{len(bucket)}ZZ"
                    bucket.append(m.group(0))
                    return token

                temp_text = re.sub(pattern, _replace_with_token, temp_text, flags=rx_flags)
                for occ_idx, orig_word in enumerate(matched_originals):
                    replacements[f"PROTTECH{i}X{occ_idx}ZZ"] = orig_word
    except Exception as e:
        print(f"⚠️ Error protegiendo palabras clave: {e}")
        temp_text = text
        replacements = {}

    try:
        translated = _run_translate_once(temp_text, target_lang)

        if _is_valid_translation(temp_text, translated, check_placeholders=False):
            for placeholder, original_word in replacements.items():
                translated = re.sub(
                    re.escape(placeholder),
                    lambda _m, w=original_word: w,
                    translated,
                    flags=re.IGNORECASE,
                )
            if _PROTTECH_LEFTOVER_RE.search(translated):
                raise ValueError("Artefacto PROTTECH residual tras restaurar placeholders")
            with _CB_LOCK:
                _CONSECUTIVE_FAILURES = 0
            _write_translation_cache(cache_key, translated)
            return translated

        raise ValueError("Respuesta de traducción inválida o sospechosa")
    except Exception as e:
        with _CB_LOCK:
            _CONSECUTIVE_FAILURES += 1
            failures = _CONSECUTIVE_FAILURES
            if failures >= _MAX_FAILURES:
                _CIRCUIT_OPEN_UNTIL = time.monotonic() + _COOLDOWN_SECONDS
        if failures >= _MAX_FAILURES:
            print(f"⚠️ Circuit breaker de traducción abierto durante {_COOLDOWN_SECONDS}s tras {failures} fallos: {e}")
        else:
            print(f"⚠️ Error en traducción automática: {e}")

        llm_fallback = _translate_via_free_llm(text, target_lang)
        if llm_fallback:
            _write_translation_cache(cache_key, llm_fallback)
            return llm_fallback

    return None


def translate_text(text: str, target_lang: str = "es") -> str:
    """Wrapper compatible hacia atrás: devuelve el texto original si falla la traducción."""
    if not text or not text.strip():
        return text
    translated = translate_text_strict(text, target_lang=target_lang)
    return translated if translated is not None else text


if __name__ == "__main__":
    test_en = "React Software Engineer (Remote - Europe)"
    test_es = translate_text(test_en)
    print(f"Original: {test_en}")
    print(f"Traducido: {test_es}")
