from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import os
import random
import threading
import time
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT

USER_AGENTS = [
    DEFAULT_USER_AGENT,
    "PortalTrabajoITBot/1.1 (+https://portalempleoit.com/bot)",
]
_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
_SHARED_REDIS_LOCK = threading.Lock()
_SHARED_REDIS_CLIENT = None
_SHARED_REDIS_URL = ""
_MAX_COND_CACHE_ENTRIES = 256


def _get_shared_redis():
    global _SHARED_REDIS_CLIENT, _SHARED_REDIS_URL
    redis_url = (os.getenv("REDIS_URL") or "").strip()
    if not redis_url:
        return None
    with _SHARED_REDIS_LOCK:
        if _SHARED_REDIS_CLIENT is not None and _SHARED_REDIS_URL == redis_url:
            return _SHARED_REDIS_CLIENT
        try:
            import redis

            _SHARED_REDIS_CLIENT = redis.Redis.from_url(
                redis_url,
                decode_responses=True,
                socket_timeout=1.0,
                socket_connect_timeout=1.0,
            )
            _SHARED_REDIS_URL = redis_url
            return _SHARED_REDIS_CLIENT
        except Exception:
            return None


def _get_header_ci(headers, name: str) -> str | None:
    if not headers:
        return None
    target = name.lower()
    for k, v in headers.items():
        if str(k).lower() == target:
            return str(v)
    return None


def _parse_retry_after(header_value: str | None) -> float | None:
    if not header_value:
        return None
    raw = str(header_value).strip()
    try:
        secs = float(raw)
        return min(60.0, max(1.0, secs))
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = (dt - datetime.now(timezone.utc)).total_seconds()
        return min(60.0, max(1.0, delta))
    except Exception:
        return None


class ScraperHttpClient:
    """
    Cliente HTTP compartido para scrapers con reintentos, backoff exponencial + jitter,
    Retry-After, caché condicional ETag/Last-Modified, thread-safety y circuit breaker (BACK-011 / M07-002).
    """

    def __init__(
        self,
        source_name: str,
        max_failures: int = 3,
        max_retries: int = 3,
        cooldown_seconds: int = 300,
        timeout: tuple = (5, 15),
    ):
        self.source_name = source_name
        self.max_failures = max_failures
        self.max_retries = max_retries
        self.cooldown_seconds = cooldown_seconds
        self.timeout = timeout
        self.consecutive_failures = 0
        self.circuit_open_until = 0.0
        self._lock = threading.Lock()
        self._cond_cache: dict[str, dict[str, str]] = {}

    @property
    def circuit_open(self) -> bool:
        with self._lock:
            return time.monotonic() < self.circuit_open_until

    def _record_failure(self) -> None:
        with self._lock:
            self.consecutive_failures += 1
            if self.consecutive_failures >= self.max_failures:
                self.circuit_open_until = time.monotonic() + self.cooldown_seconds

    def _reset_failures(self) -> None:
        with self._lock:
            self.consecutive_failures = 0

    def _cond_headers_for(self, url: str) -> dict[str, str]:
        out: dict[str, str] = {}
        key = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
        with self._lock:
            cached = self._cond_cache.get(key)
        if cached:
            if cached.get("etag"):
                out["If-None-Match"] = cached["etag"]
            if cached.get("last_modified"):
                out["If-Modified-Since"] = cached["last_modified"]
            return out
        r = _get_shared_redis()
        if r is not None:
            try:
                etag = r.get(f"etag:{key}")
                last_mod = r.get(f"last_mod:{key}")
                if isinstance(etag, str) and etag:
                    out["If-None-Match"] = etag
                if isinstance(last_mod, str) and last_mod:
                    out["If-Modified-Since"] = last_mod
            except Exception:
                pass
        return out

    def _store_cond_headers(self, url: str, resp_headers) -> None:
        if not resp_headers:
            return
        lower = {str(k).lower(): str(v) for k, v in resp_headers.items()}
        etag = lower.get("etag", "").strip()
        last_mod = lower.get("last-modified", "").strip()
        if not etag and not last_mod:
            return
        key = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
        with self._lock:
            if len(self._cond_cache) >= _MAX_COND_CACHE_ENTRIES and key not in self._cond_cache:
                oldest = next(iter(self._cond_cache))
                self._cond_cache.pop(oldest, None)
            self._cond_cache[key] = {"etag": etag, "last_modified": last_mod}
        r = _get_shared_redis()
        if r is not None:
            try:
                if etag:
                    r.setex(f"etag:{key}", 86400, etag)
                if last_mod:
                    r.setex(f"last_mod:{key}", 86400, last_mod)
            except Exception:
                pass

    def get(
        self,
        url: str,
        extra_headers: dict | None = None,
        http_get=None,
        conditional: bool = False,
    ):
        if self.circuit_open:
            raise RuntimeError(f"Circuit breaker abierto para {self.source_name}")

        fetch_fn = http_get or safe_http_get
        headers = {
            "User-Agent": DEFAULT_USER_AGENT,
            "Accept": "text/html,application/json,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        }
        if conditional:
            headers.update(self._cond_headers_for(url))
        if extra_headers:
            headers.update(extra_headers)

        last_exc: Exception | None = None
        last_resp = None
        next_delay_override: float | None = None

        for attempt in range(self.max_retries + 1):
            try:
                delay = 0.15 + random.uniform(0.05, 0.35)
                if attempt > 0:
                    if next_delay_override is not None:
                        delay = next_delay_override
                        next_delay_override = None
                    else:
                        delay = (0.8 * (2 ** (attempt - 1))) + random.uniform(0.1, 0.5)
                    headers["User-Agent"] = USER_AGENTS[attempt % len(USER_AGENTS)]
                time.sleep(delay)

                resp = fetch_fn(url, headers=headers, timeout=self.timeout)
                last_resp = resp
                if resp.status_code not in _RETRYABLE_STATUS_CODES:
                    if 200 <= resp.status_code < 300 or resp.status_code == 304:
                        self._reset_failures()
                    if conditional and resp.status_code == 200:
                        self._store_cond_headers(url, getattr(resp, "headers", None))
                    return resp

                if resp.status_code in (429, 503):
                    retry_after = _parse_retry_after(_get_header_ci(getattr(resp, "headers", None), "Retry-After"))
                    if retry_after is not None:
                        next_delay_override = retry_after

                if attempt == self.max_retries:
                    self._record_failure()
                    return resp
            except ValueError:
                # Bloqueo SSRF / URL inválida: no reintentar ni abrir circuit breaker de toda la fuente
                raise
            except Exception as exc:
                last_exc = exc
                if attempt == self.max_retries:
                    self._record_failure()
                    raise

        if last_resp is not None:
            return last_resp
        raise last_exc or RuntimeError(f"Error HTTP desconocido en {self.source_name}")
