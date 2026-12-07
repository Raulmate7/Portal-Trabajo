import concurrent.futures
import re
import threading
import time

import requests
from bs4 import BeautifulSoup

_GOOGLE_TRANSLATE_M_URL = "https://translate.google.com/m"


class GoogleTranslator:
    """Cliente ligero compatible para Google Translate móvil sin depender de deep-translator (PYSEC-2022-252)."""

    def __init__(self, source: str = "auto", target: str = "es", timeout: float = 7.0) -> None:
        self.source = (source or "auto").strip()
        self.target = (target or "es").strip()
        self.timeout = timeout

    def translate(self, text: str) -> str:
        if not isinstance(text, str):
            raise ValueError("El texto a traducir debe ser str")
        cleaned = text.strip()
        if not cleaned or len(cleaned) > 5000:
            raise ValueError("Texto vacío o excede 5000 caracteres")
        if self.source == self.target:
            return cleaned

        resp = requests.get(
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


def _is_valid_translation(original: str, translated: str) -> bool:
    if not translated or not isinstance(translated, str):
        return False
    lower = translated.lower()
    if any(marker in lower for marker in _HTML_OR_BLOCK_MARKERS):
        return False
    max_len = max(500, len(original) * 4)
    if len(translated) > max_len:
        return False
    return True


def _run_translate_once(text: str, target_lang: str) -> str:
    # Pool dedicado efímero evita agotamiento permanente del executor compartido si una petición se cuelga (BACK-009)
    executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
    try:
        future = executor.submit(
            GoogleTranslator(source="auto", target=target_lang).translate,
            text,
        )
        return future.result(timeout=_TRANSLATE_TIMEOUT_SECONDS)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)


def translate_text_strict(text: str, target_lang: str = "es") -> str | None:
    """
    Traduce un texto al idioma destino con timeout estricto, circuit breaker y validación anti-HTML.
    Devuelve None si la traducción falla o el circuito está abierto (sin devolver falsamente texto inglés).
    """
    global _CONSECUTIVE_FAILURES, _CIRCUIT_OPEN_UNTIL

    if not text or not text.strip():
        return None

    with _CB_LOCK:
        if time.monotonic() < _CIRCUIT_OPEN_UNTIL:
            return None

    protected_words = [
        "React", "Spring", "Rust", "Go", "Golang", "Docker", "Kubernetes", "Node.js", "NodeJS",
        "Next.js", "NextJS", "Svelte", "Vue", "Angular", "Python", "TypeScript", "JavaScript",
        "Java", "DevOps", "Full Stack", "Fullstack", "Backend", "Frontend", "Cloud", "AWS",
        "GCP", "Azure", "Flutter", "Django", "FastAPI", "Laravel", "GraphQL", "PostgreSQL",
        "MySQL", "Redis", "Terraform", "SRE", "MLOps", "LLM",
    ]
    replacements: dict[str, list[str]] = {}
    temp_text = text

    try:
        for i, word in enumerate(protected_words):
            pattern = r"\b" + re.escape(word) + r"\b"
            if re.search(pattern, temp_text, re.IGNORECASE):
                matched_originals: list[str] = []

                def _replace_with_token(m: re.Match, idx=i, bucket=matched_originals) -> str:
                    token = f"PROTTECH{idx}X{len(bucket)}ZZ"
                    bucket.append(m.group(0))
                    return token

                temp_text = re.sub(pattern, _replace_with_token, temp_text, flags=re.IGNORECASE)
                for occ_idx, orig_word in enumerate(matched_originals):
                    replacements[f"PROTTECH{i}X{occ_idx}ZZ"] = orig_word
    except Exception as e:
        print(f"⚠️ Error protegiendo palabras clave: {e}")
        temp_text = text
        replacements = {}

    try:
        translated = _run_translate_once(temp_text, target_lang)

        if _is_valid_translation(temp_text, translated):
            with _CB_LOCK:
                _CONSECUTIVE_FAILURES = 0
            for placeholder, original_word in replacements.items():
                translated = re.sub(
                    re.escape(placeholder),
                    lambda _m, w=original_word: w,
                    translated,
                    flags=re.IGNORECASE,
                )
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
