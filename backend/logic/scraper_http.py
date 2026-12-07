import random
import time
from logic.ssrf import safe_http_get
from logic.tdm import DEFAULT_USER_AGENT

USER_AGENTS = [
    DEFAULT_USER_AGENT,
    "PortalTrabajoITBot/1.1 (+https://portalempleoit.com/bot)",
]
_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class ScraperHttpClient:
    """
    Cliente HTTP compartido para scrapers con reintentos, backoff exponencial + jitter,
    rotación de User-Agent y circuit breaker con cooldown temporal (BACK-011).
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

    @property
    def circuit_open(self) -> bool:
        return time.monotonic() < self.circuit_open_until

    def _record_failure(self) -> None:
        self.consecutive_failures += 1
        if self.consecutive_failures >= self.max_failures:
            self.circuit_open_until = time.monotonic() + self.cooldown_seconds

    def get(self, url: str, extra_headers: dict | None = None):
        if self.circuit_open:
            raise RuntimeError(f"Circuit breaker abierto para {self.source_name}")

        headers = {
            "User-Agent": random.choice(USER_AGENTS),
            "Accept": "text/html,application/json,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        }
        if extra_headers:
            headers.update(extra_headers)

        last_exc: Exception | None = None
        last_resp = None

        for attempt in range(self.max_retries + 1):
            try:
                delay = 0.15 + random.uniform(0.05, 0.35)
                if attempt > 0:
                    delay = (0.8 * (2 ** (attempt - 1))) + random.uniform(0.1, 0.5)
                time.sleep(delay)

                resp = safe_http_get(url, headers=headers, timeout=self.timeout)
                last_resp = resp
                if resp.status_code not in _RETRYABLE_STATUS_CODES:
                    self.consecutive_failures = 0
                    return resp

                if attempt == self.max_retries:
                    self._record_failure()
                    return resp
            except Exception as exc:
                last_exc = exc
                if attempt == self.max_retries:
                    self._record_failure()
                    raise

        if last_resp is not None:
            return last_resp
        raise last_exc or RuntimeError(f"Error HTTP desconocido en {self.source_name}")
