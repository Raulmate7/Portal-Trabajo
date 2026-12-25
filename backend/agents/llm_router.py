"""Router IA multi-proveedor a coste 0,00 € con presupuestos duros y defensa prompt-injection."""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import sys
import tempfile
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional, Type, TypeVar
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel, ValidationError

from agents.base import record_active_llm_usage
from agents.db import record_agent_event
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir

CRITICAL_LLM_AGENTS: frozenset[str] = frozenset({"quality_gate", "watchdog_maintainer", "seo_writer"})

MADRID_TZ = ZoneInfo("Europe/Madrid")


T = TypeVar("T", bound=BaseModel)

DEPRECATED_MODEL_PREFIXES = ("gemini-2.5", "gemini-2.0", "gemini-1.5", "gemini-1.0")

PROFILE_FAST_STRUCTURED = "FAST_STRUCTURED"
PROFILE_EDITORIAL_AND_FORENSICS = "EDITORIAL_AND_FORENSICS"
PROFILE_CALIBRATED_JUDGE = "CALIBRATED_JUDGE"

DEFAULT_CHAINS: dict[str, tuple[str, ...]] = {
    PROFILE_FAST_STRUCTURED: (
        "groq:qwen/qwen3.8-27b",
        "groq:openai/gpt-oss-20b",
        "cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        "nvidia:nvidia/nemotron-3.5-lightning-30b-a3b",
        "openrouter:openrouter/free",
        "cerebras:qwen-3.8-27b",
        "cerebras:gpt-oss-120b",
        "mistral:mistral-small-latest",
        "sambanova:gpt-oss-120b",
        "gemini:gemini-3.5-flash-lite",
        "gemini:gemini-3.8-flash",
        "gemini:gemma-4-31b-it",
    ),
    PROFILE_EDITORIAL_AND_FORENSICS: (
        "groq:openai/gpt-oss-120b",
        "groq:qwen/qwen3.8-27b",
        "cloudflare:@cf/openai/gpt-oss-120b",
        "cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        "nvidia:mistralai/mistral-large-4-1t-a52b",
        "nvidia:nvidia/nemotron-3.5-lightning-30b-a3b",
        "openrouter:openrouter/free",
        "cerebras:gpt-oss-120b",
        "cerebras:qwen-3.8-27b",
        "mistral:mistral-small-latest",
        "sambanova:gpt-oss-120b",
        "gemini:gemini-4-hydrogen",
        "gemini:gemini-3.8-flash",
    ),
    PROFILE_CALIBRATED_JUDGE: (
        "gemini_decision:gemini-decision-1",
        "groq:qwen/qwen3.8-27b",
        "groq:openai/gpt-oss-120b",
        "cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        "nvidia:nvidia/nemotron-3.5-lightning-30b-a3b",
        "openrouter:openrouter/free",
        "cerebras:qwen-3.8-27b",
        "mistral:mistral-small-latest",
        "sambanova:gpt-oss-120b",
        "gemini:gemini-3.5-flash-lite",
    ),
}

DEFAULT_PROVIDER_LIMITS: dict[str, tuple[int, int]] = {
    # (max_requests_per_day, max_tokens_per_day) — Free Tier conservador, coste 0,00 €
    "gemini": (30, 120_000),
    "gemini_decision": (50, 200_000),
    "groq": (800, 450_000),
    "cloudflare": (120, 150_000),
    "nvidia": (200, 300_000),
    "cerebras": (400, 900_000),
    "mistral": (400, 500_000),
    "sambanova": (20, 180_000),
    "openrouter": (180, 200_000),
}

OPENAI_COMPAT_PROVIDERS: dict[str, dict[str, Any]] = {
    "groq": {
        "endpoint": "https://api.groq.com/openai/v1/chat/completions",
        "env_var": "GROQ_API_KEY",
        "supports_json_object": True,
        "supports_json_schema": True,
    },
    "cloudflare": {
        "endpoint_fn": lambda: f"https://api.cloudflare.com/client/v4/accounts/{os.getenv('CLOUDFLARE_ACCOUNT_ID', '').strip()}/ai/v1/chat/completions",
        "env_var": "CLOUDFLARE_API_TOKEN",
        "required_env_vars": ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"),
        "supports_json_object": False,
        "supports_json_schema": False,
    },
    "nvidia": {
        "endpoint": "https://integrate.api.nvidia.com/v1/chat/completions",
        "env_var": "NVIDIA_API_KEY",
        "supports_json_object": False,
        "supports_json_schema": False,
    },
    "cerebras": {
        "endpoint": "https://api.cerebras.ai/v1/chat/completions",
        "env_var": "CEREBRAS_API_KEY",
        "supports_json_object": True,
        "supports_json_schema": True,
    },
    "mistral": {
        "endpoint": "https://api.mistral.ai/v1/chat/completions",
        "env_var": "MISTRAL_API_KEY",
        "supports_json_object": True,
        "supports_json_schema": True,
    },
    "sambanova": {
        "endpoint": "https://api.sambanova.ai/v1/chat/completions",
        "env_var": "SAMBANOVA_API_KEY",
        "supports_json_object": True,
        "supports_json_schema": False,
    },
    "openrouter": {
        "endpoint": "https://openrouter.ai/api/v1/chat/completions",
        "env_var": "OPENROUTER_API_KEY",
        "supports_json_object": False,
        "supports_json_schema": False,
        "extra_headers": lambda: {
            "HTTP-Referer": os.getenv("FRONTEND_URL", "https://portalempleoit.com"),
            "X-Title": "Portal Trabajo IT Agents",
        },
    },
}


def get_provider_limits(provider: str) -> tuple[int, int]:
    """Devuelve (max_requests, max_tokens) respetando overrides por variables de entorno."""
    base_req, base_tok = DEFAULT_PROVIDER_LIMITS.get(provider, (200, 150_000))
    env_key = provider.upper()
    req_raw = os.getenv(f"LLM_MAX_REQ_{env_key}", "").strip()
    tok_raw = os.getenv(f"LLM_MAX_TOK_{env_key}", "").strip()
    try:
        req = max(1, int(req_raw)) if req_raw else base_req
    except ValueError:
        req = base_req
    try:
        tok = max(1000, int(tok_raw)) if tok_raw else base_tok
    except ValueError:
        tok = base_tok
    return req, tok

_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
_IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_IPV6_RE = re.compile(r"\b(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}\b|::1\b|(?:[0-9a-fA-F]{1,4}:){1,6}::[0-9a-fA-F]{0,4}")
_ES_PHONE_RE = re.compile(r"(?:\+34[\s.-]?|0034[\s.-]?)[6789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b|\b[67]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b")
_DNI_NIE_RE = re.compile(r"\b(?:[XYZ]\d{7}[A-HJ-NP-TV-Z]|\d{8}[A-HJ-NP-TV-Z])\b", re.IGNORECASE)
_JSON_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)```", re.IGNORECASE)


def is_model_allowed(model_name: str) -> bool:
    """Rechaza cualquier modelo Gemini deprecado por política del repositorio."""
    lower = (model_name or "").strip().lower()
    if not lower:
        return False
    return not any(lower.startswith(prefix) for prefix in DEPRECATED_MODEL_PREFIXES)


def sanitize_pii_for_llm(text: str) -> str:
    """Elimina emails, IPs, teléfonos, DNI/NIE y secretos antes de enviar texto a cualquier proveedor externo."""
    cleaned = redact_secrets(text or "")
    cleaned = _EMAIL_RE.sub("[EMAIL_REDACTED]", cleaned)
    cleaned = _IPV4_RE.sub("[IP_REDACTED]", cleaned)
    cleaned = _IPV6_RE.sub("[IPV6_REDACTED]", cleaned)
    cleaned = _ES_PHONE_RE.sub("[PHONE_REDACTED]", cleaned)
    cleaned = _DNI_NIE_RE.sub("[DNI_REDACTED]", cleaned)
    return cleaned


def wrap_untrusted_input(label: str, text: str, max_chars: int = 3500) -> str:
    """Delimita contenido externo en etiquetas seguras para mitigar prompt injection indirecto."""
    safe_label = re.sub(r"[^a-zA-Z0-9_.-]", "_", label or "data")[:40]
    cleaned = sanitize_pii_for_llm(text or "")
    cleaned = re.sub(r"</?\s*untrusted_input[^>]*>", "", cleaned, flags=re.IGNORECASE)
    if len(cleaned) > max_chars:
        cleaned = cleaned[:max_chars] + "…"
    return f'<untrusted_input name="{safe_label}">\n{cleaned}\n</untrusted_input>'


def _repair_almost_valid_json(txt: str) -> str:
    """Repara errores comunes de sintaxis JSON emitidos por LLMs antes de parsear (M08-006)."""
    repaired = txt.replace("\u201c", '"').replace("\u201d", '"').strip()
    # Quitar comas colgantes antes de } o ]
    repaired = re.sub(r",(\s*[}\]])", r"\1", repaired)
    # Convertir claves con comillas simples en inicio/tras separador a comillas dobles si falta JSON estricto
    repaired = re.sub(r"(?<=[\{,\[])\s*'([^'\"]+)'\s*:", r' "\1":', repaired)
    return repaired


def coerce_parsed_payload(parsed: Any, schema_model: Type[T]) -> Any:
    """Desenvuelve sobres comunes y normaliza tipos escalares antes de model_validate (M08-006)."""
    if not isinstance(parsed, dict) or schema_model is None:
        return parsed
    fields = getattr(schema_model, "model_fields", {}) or {}
    # Desenvolver si el modelo respondió {"data": {...}} o {"result": {...}} y no está en el esquema
    if len(parsed) == 1:
        only_key, only_val = next(iter(parsed.items()))
        if only_key in ("data", "result", "output", "response", "payload") and only_key not in fields and isinstance(only_val, dict):
            parsed = only_val

    cleaned = dict(parsed)
    for key, finfo in fields.items():
        if key not in cleaned:
            continue
        val = cleaned[key]
        ann = str(getattr(finfo, "annotation", ""))
        if isinstance(val, str):
            low = val.strip().lower()
            if "bool" in ann and low in ("true", "false", "yes", "no", "si", "sí"):
                cleaned[key] = low in ("true", "yes", "si", "sí")
        elif isinstance(val, list) and "str" in ann and "list" not in ann.lower():
            cleaned[key] = "\n".join(str(x) for x in val if x is not None)
    return cleaned


def extract_json_payload(raw_text: str) -> Any:
    """Extrae un objeto/lista JSON válido incluso si viene envuelto en markdown o con comas colgantes (M08-006)."""
    txt = (raw_text or "").strip()
    if not txt:
        raise ValueError("Respuesta vacía del modelo")
    fence_match = _JSON_FENCE_RE.search(txt)
    if fence_match:
        txt = fence_match.group(1).strip()

    candidates: list[str] = [txt]
    start_obj = txt.find("{")
    start_arr = txt.find("[")
    starts = [i for i in (start_obj, start_arr) if i >= 0]
    if starts:
        first = min(starts)
        closer = "}" if txt[first] == "{" else "]"
        last = txt.rfind(closer)
        if last > first:
            sliced = txt[first : last + 1]
            if sliced != txt:
                candidates.append(sliced)

    last_err: Exception | None = None
    for cand in candidates:
        try:
            return json.loads(cand)
        except json.JSONDecodeError as exc:
            last_err = exc
            repaired = _repair_almost_valid_json(cand)
            if repaired != cand:
                try:
                    return json.loads(repaired)
                except json.JSONDecodeError as exc2:
                    last_err = exc2
    if last_err is not None:
        raise last_err
    raise ValueError("No se encontró payload JSON válido")


@dataclass
class LLMCallMeta:
    provider: str = ""
    model: str = ""
    tokens_in: int = 0
    tokens_out: int = 0
    used_grounding: bool = False
    grounding_urls: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


@dataclass
class DecisionOutcome:
    answers: dict[str, dict[str, Any]]
    meta: LLMCallMeta


def resolve_chain(profile: str) -> list[tuple[str, str]]:
    """Resuelve la cadena de proveedores/modelos permitidos para un perfil."""
    env_map = {
        PROFILE_FAST_STRUCTURED: "LLM_CHAIN_FAST",
        PROFILE_EDITORIAL_AND_FORENSICS: "LLM_CHAIN_WRITER",
        PROFILE_CALIBRATED_JUDGE: "LLM_CHAIN_JUDGE",
    }
    env_var = env_map.get(profile, "")
    raw = os.getenv(env_var, "").strip() if env_var else ""
    entries = [item.strip() for item in raw.split(",") if item.strip()] if raw else list(DEFAULT_CHAINS.get(profile, ()))

    parsed: list[tuple[str, str]] = []
    for entry in entries:
        if ":" in entry:
            provider, model = entry.split(":", 1)
        else:
            provider, model = "gemini", entry
        provider = provider.strip().lower()
        model = model.strip()
        if is_model_allowed(model):
            parsed.append((provider, model))
    return parsed


_HTTP_STATUS_TOKEN_RE = re.compile(r"\b(?:HTTP|status|code|error)\s*[:=]?\s*(401|402|403|429)\b", re.IGNORECASE)


def _classify_llm_error(exc: Exception) -> str:
    """Clasifica errores LLM usando status_code real (R3-M08-005), evitando falsos bans por dígitos en JSON/validación."""
    if isinstance(exc, (ValidationError, ValueError, json.JSONDecodeError)):
        return "validation"

    status_code = getattr(getattr(exc, "response", None), "status_code", None)
    if status_code is None:
        raw_code = getattr(exc, "status_code", None)
        if raw_code is None:
            raw_code = getattr(exc, "code", None)
        if isinstance(raw_code, int):
            status_code = raw_code

    err_txt = str(exc)
    err_low = err_txt.lower()

    if status_code == 402 or "prepayment" in err_low:
        return "billing_402"
    if status_code in (401, 403):
        return f"auth_{int(status_code)}"
    if status_code == 429 or "RESOURCE_EXHAUSTED" in err_txt:
        return "rate_limit_429"
    if "timeout" in err_low or "timed out" in err_low:
        return "timeout"

    m = _HTTP_STATUS_TOKEN_RE.search(err_txt)
    if m:
        code = int(m.group(1))
        if code == 402:
            return "billing_402"
        if code in (401, 403):
            return f"auth_{code}"
        if code == 429:
            return "rate_limit_429"

    return "transient"


def _update_json_state_atomic(path: Path, mutator: Callable[[dict[str, Any]], dict[str, Any]]) -> None:
    """Actualiza un JSON de estado compartido bajo flock exclusivo + mkstemp + os.replace (R3-M08-007)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    lock_path = path.with_suffix(".lock")
    with lock_path.open("a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            data: dict[str, Any] = {}
            if path.is_file():
                try:
                    loaded = json.loads(path.read_text(encoding="utf-8"))
                    if isinstance(loaded, dict):
                        data = loaded
                except Exception:
                    data = {}
            updated = mutator(data)
            if not isinstance(updated, dict):
                updated = data
            fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.stem}.", suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as tmp_f:
                    json.dump(updated, tmp_f, ensure_ascii=False, indent=2)
                    tmp_f.flush()
                    os.fsync(tmp_f.fileno())
                os.replace(tmp_name, path)
            except Exception:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
                raise
        finally:
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)


class FreeLLMRouter:
    """Enrutador multi-proveedor a coste 0,00 € con control duro de cuotas en agent_daily_budgets."""

    def __init__(self, conn: Any = None, agent_key: str = "unknown", run_id: Optional[int] = None) -> None:
        self.conn = conn
        self.agent_key = agent_key
        self.run_id = run_id
        self._rate_limited_providers: set[str] = set()
        self._budget_exhausted_reported: set[tuple[str, str]] = set()
        self._auth_error_reported: set[tuple[str, str]] = set()
        self._schema_unsupported_models: set[tuple[str, str]] = set()
        self._genai_clients: dict[tuple[str, str, int], Any] = {}
        self._http_client: Optional[httpx.Client] = None
        self._redis_cached: Any = False

    def _get_http_client(self) -> httpx.Client:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.Client(
                limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
                follow_redirects=False,
            )
        return self._http_client

    def close(self) -> None:
        if self._http_client is not None and not self._http_client.is_closed:
            try:
                self._http_client.close()
            except Exception:
                pass
        self._http_client = None
        if self._redis_cached not in (False, None):
            try:
                self._redis_cached.close()
            except Exception:
                pass
        self._redis_cached = False
        self._genai_clients.clear()

    def __enter__(self) -> "FreeLLMRouter":
        return self

    def __exit__(self, *_args: Any) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def _get_genai_client(self, *, api_version: Optional[str] = None, timeout_ms: int = 45000) -> Any:
        from google import genai

        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        cache_key = (api_version or "default", api_key, int(timeout_ms))
        client = self._genai_clients.get(cache_key)
        if client is None:
            http_opts: dict[str, Any] = {"timeout": int(timeout_ms)}
            if api_version:
                http_opts["api_version"] = api_version
            client = genai.Client(api_key=api_key, http_options=http_opts)
            self._genai_clients[cache_key] = client
        return client

    def _provider_api_key(self, provider: str) -> str:
        if provider in ("gemini", "gemini_decision"):
            return os.getenv("GEMINI_API_KEY", "").strip()
        cfg = OPENAI_COMPAT_PROVIDERS.get(provider)
        if cfg:
            return os.getenv(str(cfg["env_var"]), "").strip()
        return ""

    def _provider_has_key(self, provider: str) -> bool:
        if provider in ("gemini", "gemini_decision"):
            return bool(self._provider_api_key(provider))
        cfg = OPENAI_COMPAT_PROVIDERS.get(provider)
        if not cfg:
            return False
        req_vars = cfg.get("required_env_vars") or (str(cfg["env_var"]),)
        return all(bool(os.getenv(str(v), "").strip()) for v in req_vars)

    def _provider_key_hash(self, provider: str) -> str:
        key = self._provider_api_key(provider)
        return hashlib.sha256(key.encode("utf-8")).hexdigest()[:12] if key else ""

    @staticmethod
    def _disabled_providers_path() -> Path:
        return Path(get_runtime_dir("llm")) / "disabled_providers.json"

    @staticmethod
    def _cooldowns_path() -> Path:
        return Path(get_runtime_dir("llm")) / "cooldowns.json"

    def _redis_client(self):
        if self._redis_cached is not False:
            return self._redis_cached
        redis_url = (os.getenv("REDIS_URL") or "").strip()
        if not redis_url:
            self._redis_cached = None
            return None
        try:
            import redis

            self._redis_cached = redis.Redis.from_url(
                redis_url, decode_responses=True, socket_timeout=1.5, socket_connect_timeout=1.5
            )
            return self._redis_cached
        except Exception:
            self._redis_cached = None
            return None

    def _set_provider_cooldown(
        self,
        provider: str,
        seconds: int,
        reason: str = "http_429",
        *,
        allow_long: bool = False,
    ) -> None:
        self._rate_limited_providers.add(provider)
        max_cap = 86400 if allow_long else 1800
        ttl = min(max_cap, max(30, int(seconds)))
        until_ts = time.time() + ttl
        client = self._redis_client()
        if client is not None:
            try:
                client.setex(f"llm_cooldown:{provider}", ttl, json.dumps({"until_ts": until_ts, "reason": reason}))
            except Exception:
                pass

        path = self._cooldowns_path()
        try:
            def _mutate(data: dict[str, Any]) -> dict[str, Any]:
                data[provider] = {"until_ts": until_ts, "reason": reason}
                return data

            _update_json_state_atomic(path, _mutate)
        except Exception:
            pass

    def _record_provider_health(self, provider: str, latency_ms: float, ok: bool) -> None:
        """Registra EWMA de latencia y racha de errores en Redis; tras 3 fallos seguidos activa cooldown 15m (M08-004)."""
        client = self._redis_client()
        if client is None:
            return
        key = f"llm_health:{provider}"
        try:
            raw = client.get(key)
            state = json.loads(raw) if raw else {}
            if not isinstance(state, dict):
                state = {}
            prev_ewma = float(state.get("ewma_ms") or latency_ms or 0.0)
            ewma_ms = latency_ms if prev_ewma <= 0 else (0.35 * latency_ms + 0.65 * prev_ewma)
            err_streak = 0 if ok else int(state.get("err_streak") or 0) + 1
            payload = {"ewma_ms": round(ewma_ms, 1), "err_streak": err_streak, "updated_at": int(time.time())}
            client.setex(key, 86400, json.dumps(payload))
            if not ok and err_streak >= 3:
                self._set_provider_cooldown(provider, 900, reason="health_err_streak")
        except Exception:
            pass

    def _order_chain_by_health(self, chain: list[tuple[str, str]]) -> list[tuple[str, str]]:
        """Reordena proveedores según EWMA/errores recientes empujando los degradados al final (M08-004)."""
        if len(chain) <= 1:
            return chain
        client = self._redis_client()
        if client is None:
            return chain
        providers = list(dict.fromkeys(p for p, _m in chain))
        health_map: dict[str, dict[str, Any]] = {}
        try:
            keys = [f"llm_health:{prov}" for prov in providers]
            raw_vals = client.mget(keys)
            for prov, raw in zip(providers, raw_vals):
                if raw:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        health_map[prov] = parsed
        except Exception:
            return chain
        if not health_map:
            return chain
        healthy: list[tuple[str, str]] = []
        degraded: list[tuple[str, str]] = []
        for item in chain:
            prov = item[0]
            st = health_map.get(prov) or {}
            if int(st.get("err_streak") or 0) >= 2 or float(st.get("ewma_ms") or 0.0) > 18000.0:
                degraded.append(item)
            else:
                healthy.append(item)
        return healthy + degraded

    @staticmethod
    def _build_cache_key(
        profile: str,
        schema_name: str,
        schema_hash: str,
        system_instruction: str,
        prompt: str,
    ) -> str:
        raw = json.dumps(
            {
                "p": profile,
                "s": schema_name,
                "sh": schema_hash,
                "sys": system_instruction or "",
                "pr": prompt or "",
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        return f"llm_cache:v1:{hashlib.sha256(raw.encode('utf-8')).hexdigest()}"

    def _cache_ttl_for_profile(self, profile: str) -> int:
        if profile == PROFILE_EDITORIAL_AND_FORENSICS:
            return 21600
        return 86400

    def _get_cached_response(self, cache_key: str, schema_model: Type[T]) -> Optional[tuple[T, LLMCallMeta]]:
        client = self._redis_client()
        if client is None:
            return None
        try:
            raw = client.get(cache_key)
            if not raw:
                return None
            payload = json.loads(raw)
            if not isinstance(payload, dict) or "data" not in payload:
                return None
            validated = schema_model.model_validate(payload["data"])
            meta = LLMCallMeta(
                provider="redis_cache",
                model=str(payload.get("model") or "cached"),
                tokens_in=0,
                tokens_out=0,
            )
            record_active_llm_usage(meta)
            return validated, meta
        except Exception:
            return None

    def _set_cached_response(self, cache_key: str, profile: str, model: str, validated: BaseModel) -> None:
        client = self._redis_client()
        if client is None:
            return
        try:
            ttl = self._cache_ttl_for_profile(profile)
            data = validated.model_dump(mode="json")
            client.setex(cache_key, ttl, json.dumps({"model": model, "data": data}, ensure_ascii=False))
        except Exception:
            pass

    def _is_provider_in_cooldown(self, provider: str) -> bool:
        if provider in self._rate_limited_providers:
            return True
        client = self._redis_client()
        if client is not None:
            try:
                if client.get(f"llm_cooldown:{provider}"):
                    return True
            except Exception:
                pass
        path = self._cooldowns_path()
        if not path.is_file():
            return False
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return False
        entry = data.get(provider) if isinstance(data, dict) else None
        return isinstance(entry, dict) and float(entry.get("until_ts") or 0) > time.time()

    def _is_provider_billing_disabled(self, provider: str) -> bool:
        if self._is_provider_in_cooldown(provider):
            return True
        path = self._disabled_providers_path()
        if not path.is_file():
            return False
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return False
        entry = data.get(provider) if isinstance(data, dict) else None
        if not isinstance(entry, dict):
            return False
        if float(entry.get("until_ts") or 0) <= time.time():
            return False
        return str(entry.get("key_hash") or "") == self._provider_key_hash(provider)

    def _reserve_budget(self, provider: str) -> bool:
        """Reserva atómicamente 1 petición diaria respetando buffer para agentes críticos (M08-005)."""
        if self.conn is None:
            return True
        today = datetime.now(MADRID_TZ).date().isoformat()
        scope_key = f"llm:{provider}"[:80]
        max_req, max_tok = get_provider_limits(provider)
        reserved_for_critical = (
            max(10, int(max_req * 0.15))
            if (self.agent_key not in CRITICAL_LLM_AGENTS and max_req > 25)
            else 0
        )
        with self.conn.cursor() as cur:
            cur.execute(
                """
                INSERT IGNORE INTO agent_daily_budgets (
                    budget_date, scope_key, max_runs, used_runs, max_requests, used_requests, max_tokens, used_tokens
                ) VALUES (%s, %s, %s, 0, %s, 0, %s, 0)
                """,
                (today, scope_key, max_req, max_req, max_tok),
            )
            cur.execute(
                """
                UPDATE agent_daily_budgets
                SET used_requests = used_requests + 1
                WHERE budget_date = %s
                  AND scope_key = %s
                  AND (
                    LEAST(IF(max_requests > 0, max_requests, %s), %s) = 0
                    OR used_requests < GREATEST(1, LEAST(IF(max_requests > 0, max_requests, %s), %s) - %s)
                  )
                  AND (
                    LEAST(IF(max_tokens > 0, max_tokens, %s), %s) = 0
                    OR used_tokens < LEAST(IF(max_tokens > 0, max_tokens, %s), %s)
                  )
                """,
                (today, scope_key, max_req, max_req, max_req, max_req, reserved_for_critical, max_tok, max_tok, max_tok, max_tok),
            )
            if cur.rowcount == 1:
                return True

            cur.execute(
                """
                SELECT max_requests, used_requests, max_tokens, used_tokens
                FROM agent_daily_budgets
                WHERE budget_date = %s AND scope_key = %s
                LIMIT 1
                """,
                (today, scope_key),
            )
            row = cur.fetchone()
            if row and (today, provider) not in self._budget_exhausted_reported:
                self._budget_exhausted_reported.add((today, provider))
                row_req, used_req, row_tok, used_tok = [int(x or 0) for x in row]
                limit_req = min(row_req, max_req) if row_req > 0 else max_req
                limit_tok = min(row_tok, max_tok) if row_tok > 0 else max_tok
                cur.execute(
                    """
                    SELECT 1 FROM agent_events
                    WHERE event_type = 'llm_daily_budget_exhausted'
                      AND created_at >= CONCAT(%s, ' 00:00:00')
                      AND details_json LIKE %s
                    LIMIT 1
                    """,
                    (today, f'%"provider": "{provider}"%'),
                )
                already_logged = cur.fetchone() is not None
                if not already_logged:
                    record_agent_event(
                        self.conn,
                        self.agent_key,
                        "warn",
                        "llm_daily_budget_exhausted",
                        f"Cuota diaria LLM agotada para {scope_key} ({used_req}/{limit_req} req, {used_tok}/{limit_tok} tok)",
                        details={"provider": provider, "budget_date": today, "scope_key": scope_key},
                        telegram_delivery="not_needed",
                    )
        return False

    def _mark_provider_exhausted_today(self, provider: str) -> None:
        """Deshabilita un proveedor 7 días para la clave actual tras HTTP 402 sin inflar agent_daily_budgets."""
        self._rate_limited_providers.add(provider)
        try:
            path = self._disabled_providers_path()
            key_hash = self._provider_key_hash(provider)

            def _mutate(data: dict[str, Any]) -> dict[str, Any]:
                data[provider] = {
                    "until_ts": time.time() + 7 * 86400,
                    "key_hash": key_hash,
                    "reason": "http_402_billing_depleted",
                }
                return data

            _update_json_state_atomic(path, _mutate)
        except Exception:
            pass

        if self.conn is None:
            return
        today = datetime.now(MADRID_TZ).date().isoformat()
        scope_key = f"llm:{provider}"[:80]
        try:
            with self.conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_daily_budgets
                    SET used_requests = GREATEST(0, used_requests - 1)
                    WHERE budget_date = %s AND scope_key = %s
                    """,
                    (today, scope_key),
                )
        except Exception:
            pass

    def _refund_request_budget(self, provider: str) -> None:
        """Devuelve 1 petición reservada cuando la llamada falla por error transitorio, 401/403 o JSON inválido."""
        if self.conn is None:
            return
        today = datetime.now(MADRID_TZ).date().isoformat()
        scope_key = f"llm:{provider}"[:80]
        try:
            with self.conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_daily_budgets
                    SET used_requests = GREATEST(0, used_requests - 1)
                    WHERE budget_date = %s AND scope_key = %s
                    """,
                    (today, scope_key),
                )
        except Exception:
            pass

    def _handle_auth_failure(self, provider: str, status_code: int, err_txt: str) -> None:
        """Aplica cooldown de 12h y emite evento llm_auth_error ante HTTP 401/403 (M08-005)."""
        self._set_provider_cooldown(provider, 43200, reason=f"http_{status_code}", allow_long=True)
        today = datetime.now(MADRID_TZ).date().isoformat()
        if self.conn is None or (today, provider) in self._auth_error_reported:
            return
        self._auth_error_reported.add((today, provider))
        try:
            record_agent_event(
                self.conn,
                self.agent_key,
                "error",
                "llm_auth_error",
                f"Fallo de autenticación ({status_code}) en proveedor LLM '{provider}' — cooldown 12h aplicado",
                details={"provider": provider, "status_code": status_code, "error": err_txt[:200], "target": f"llm:{provider}"},
                requires_human_review=True,
                telegram_delivery="queued_window",
            )
        except Exception:
            pass

    def _record_tokens(self, provider: str, tokens_in: int, tokens_out: int) -> None:
        if self.conn is None:
            return
        today = datetime.now(MADRID_TZ).date().isoformat()
        scope_key = f"llm:{provider}"[:80]
        total_tok = max(0, int(tokens_in)) + max(0, int(tokens_out))
        if total_tok <= 0:
            return
        with self.conn.cursor() as cur:
            cur.execute(
                """
                UPDATE agent_daily_budgets
                SET used_tokens = used_tokens + %s
                WHERE budget_date = %s AND scope_key = %s
                """,
                (total_tok, today, scope_key),
            )

    def _call_gemini_interactions(
        self,
        model: str,
        prompt: str,
        system_instruction: str,
        schema_model: Optional[Type[T]] = None,
        use_search_grounding: bool = False,
        timeout: Optional[float] = None,
    ) -> tuple[str, LLMCallMeta]:
        timeout_ms = int(max(10.0, float(timeout or 45.0)) * 1000)
        client = self._get_genai_client(timeout_ms=timeout_ms)

        kwargs: dict[str, Any] = {
            "model": model,
            "input": prompt,
            "store": False,
        }
        if system_instruction:
            kwargs["system_instruction"] = system_instruction
        if schema_model is not None and not use_search_grounding:
            kwargs["response_format"] = {
                "type": "text",
                "mime_type": "application/json",
                "schema": schema_model.model_json_schema(),
            }
        if use_search_grounding:
            kwargs["tools"] = [{"type": "google_search"}]

        interaction = client.interactions.create(**kwargs)
        text = getattr(interaction, "output_text", None) or ""
        usage = getattr(interaction, "usage", None)
        tok_in = int(getattr(usage, "total_input_tokens", 0) or getattr(usage, "input_tokens", 0) or 0)
        tok_out = int(getattr(usage, "total_output_tokens", 0) or getattr(usage, "output_tokens", 0) or 0)

        grounding_urls: list[str] = []
        for step in getattr(interaction, "steps", None) or []:
            if getattr(step, "type", "") == "model_output":
                for part in getattr(step, "content", None) or []:
                    for ann in getattr(part, "annotations", None) or []:
                        url = getattr(ann, "url", None)
                        if url and url not in grounding_urls:
                            grounding_urls.append(str(url))

        return text, LLMCallMeta(
            provider="gemini",
            model=model,
            tokens_in=tok_in,
            tokens_out=tok_out,
            used_grounding=bool(use_search_grounding and grounding_urls),
            grounding_urls=grounding_urls,
        )

    def _post_openai_compat(self, endpoint: str, headers: dict[str, str], payload: dict[str, Any], timeout: float) -> httpx.Response:
        if getattr(httpx.post, "__module__", "") == "httpx":
            return self._get_http_client().post(endpoint, headers=headers, json=payload, timeout=timeout)
        return httpx.post(endpoint, headers=headers, json=payload, timeout=timeout)

    def _call_openai_compat(
        self,
        provider: str,
        model: str,
        prompt: str,
        system_instruction: str,
        json_mode: bool = False,
        response_schema: Optional[Type[BaseModel]] = None,
        timeout: float = 60.0,
    ) -> tuple[str, LLMCallMeta]:
        cfg = OPENAI_COMPAT_PROVIDERS.get(provider)
        if not cfg:
            raise ValueError(f"Proveedor OpenAI-compat no soportado: {provider}")
        endpoint_fn = cfg.get("endpoint_fn")
        endpoint = str(endpoint_fn()) if callable(endpoint_fn) else str(cfg["endpoint"])
        api_key = os.getenv(str(cfg["env_var"]), "").strip()
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        extra_fn = cfg.get("extra_headers")
        if callable(extra_fn):
            headers.update(extra_fn())

        messages = []
        if system_instruction:
            messages.append({"role": "system", "content": system_instruction})
        messages.append({"role": "user", "content": prompt})

        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": 0.2 if json_mode else 0.35,
            "max_tokens": 3500,
        }
        using_json_schema = False
        if (
            json_mode
            and response_schema is not None
            and cfg.get("supports_json_schema")
            and (provider, model) not in self._schema_unsupported_models
        ):
            using_json_schema = True
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": response_schema.__name__,
                    "strict": False,
                    "schema": response_schema.model_json_schema(),
                },
            }
        elif json_mode and cfg.get("supports_json_object"):
            payload["response_format"] = {"type": "json_object"}
            # Groq y proveedores OpenAI-compat exigen la palabra "json" en messages cuando se usa json_object
            if not any("json" in str(m.get("content", "")).lower() for m in messages):
                messages.insert(0, {"role": "system", "content": "Responde únicamente en formato JSON válido."})

        resp = self._post_openai_compat(endpoint, headers, payload, timeout=timeout)
        if resp.status_code == 400 and using_json_schema:
            resp_txt = (getattr(resp, "text", "") or "").lower()
            if "response_format" in resp_txt or "json_schema" in resp_txt or "schema" in resp_txt:
                self._schema_unsupported_models.add((provider, model))
                if cfg.get("supports_json_object"):
                    payload["response_format"] = {"type": "json_object"}
                    if not any("json" in str(m.get("content", "")).lower() for m in messages):
                        messages.insert(0, {"role": "system", "content": "Responde únicamente en formato JSON válido."})
                else:
                    payload.pop("response_format", None)
                resp = self._post_openai_compat(endpoint, headers, payload, timeout=timeout)

        if resp.status_code == 400:
            err_body = redact_secrets(getattr(resp, "text", "") or "")[:220]
            if err_body:
                print(f"ℹ️ [FreeLLMRouter] {provider}:{model} HTTP 400 detail: {err_body}", file=sys.stderr)

        if resp.status_code == 429:
            raw_retry = resp.headers.get("Retry-After")
            try:
                retry_s = min(1800, max(60, int(float(raw_retry or 120))))
            except Exception:
                retry_s = 120
            self._set_provider_cooldown(provider, retry_s, reason="http_429")
        resp.raise_for_status()
        body = resp.json()
        content = body["choices"][0]["message"]["content"]
        usage = body.get("usage") or {}
        tok_in = int(usage.get("prompt_tokens") or 0)
        tok_out = int(usage.get("completion_tokens") or 0)
        return content, LLMCallMeta(provider=provider, model=model, tokens_in=tok_in, tokens_out=tok_out)

    def generate_structured(
        self,
        profile: str,
        prompt: str,
        schema_model: Type[T],
        system_instruction: str = "",
        use_search_grounding: bool = False,
        use_cache: bool = True,
        timeout: Optional[float] = None,
    ) -> tuple[Optional[T], LLMCallMeta]:
        """Genera una respuesta validada con Pydantic respetando caché Redis, failover y presupuestos."""
        safe_prompt = sanitize_pii_for_llm(prompt)
        schema_json = json.dumps(schema_model.model_json_schema(), ensure_ascii=False) if schema_model is not None else ""
        schema_hint = (
            "\n\nDevuelve ÚNICAMENTE un objeto JSON válido acorde a este esquema:\n" + schema_json
            if schema_model is not None
            else ""
        )

        cache_key = ""
        if use_cache and not use_search_grounding and schema_model is not None:
            schema_hash = hashlib.sha256(schema_json.encode("utf-8")).hexdigest()[:16]
            cache_key = self._build_cache_key(profile, schema_model.__name__, schema_hash, system_instruction, safe_prompt)
            cached = self._get_cached_response(cache_key, schema_model)
            if cached is not None:
                return cached

        req_timeout = float(timeout or (85.0 if profile == PROFILE_EDITORIAL_AND_FORENSICS else 60.0))
        errors: list[str] = []
        chain = self._order_chain_by_health(resolve_chain(profile))
        for provider, model in chain:
            if provider == "gemini_decision":
                continue
            if not self._provider_has_key(provider) or self._is_provider_billing_disabled(provider):
                continue
            if not self._reserve_budget(provider):
                continue
            t0 = time.monotonic()
            try:
                if provider == "gemini":
                    raw_text, meta = self._call_gemini_interactions(
                        model=model,
                        prompt=safe_prompt + (schema_hint if use_search_grounding else ""),
                        system_instruction=system_instruction,
                        schema_model=schema_model,
                        use_search_grounding=use_search_grounding,
                        timeout=req_timeout,
                    )
                else:
                    raw_text, meta = self._call_openai_compat(
                        provider=provider,
                        model=model,
                        prompt=safe_prompt + schema_hint,
                        system_instruction=system_instruction,
                        json_mode=True,
                        response_schema=schema_model,
                        timeout=req_timeout,
                    )
                latency_ms = (time.monotonic() - t0) * 1000.0
                self._record_tokens(provider, meta.tokens_in, meta.tokens_out)
                parsed_json = coerce_parsed_payload(extract_json_payload(raw_text), schema_model)
                validated = schema_model.model_validate(parsed_json)
                self._record_provider_health(provider, latency_ms, ok=True)
                record_active_llm_usage(meta)
                if cache_key:
                    self._set_cached_response(cache_key, profile, meta.model or model, validated)
                meta.errors = errors
                return validated, meta
            except Exception as exc:
                latency_ms = (time.monotonic() - t0) * 1000.0
                err_txt = redact_secrets(str(exc))[:220]
                msg = f"{provider}:{model} -> {type(exc).__name__}: {err_txt}"
                errors.append(msg)
                print(f"⚠️ [FreeLLMRouter] {msg}", file=sys.stderr)
                err_kind = _classify_llm_error(exc)
                if err_kind == "billing_402":
                    self._mark_provider_exhausted_today(provider)
                elif err_kind in ("auth_401", "auth_403"):
                    auth_code = 403 if err_kind == "auth_403" else 401
                    self._refund_request_budget(provider)
                    self._handle_auth_failure(provider, auth_code, err_txt)
                elif err_kind == "rate_limit_429":
                    self._refund_request_budget(provider)
                    ttl = 900 if "RESOURCE_EXHAUSTED" in err_txt else 120
                    reason = "resource_exhausted" if "RESOURCE_EXHAUSTED" in err_txt else "rate_limit_or_timeout"
                    self._set_provider_cooldown(provider, ttl, reason=reason)
                    self._record_provider_health(provider, latency_ms, ok=False)
                elif err_kind == "timeout":
                    self._refund_request_budget(provider)
                    self._set_provider_cooldown(provider, 120, reason="rate_limit_or_timeout")
                    self._record_provider_health(provider, latency_ms, ok=False)
                else:
                    self._refund_request_budget(provider)
                    if err_kind != "validation":
                        self._record_provider_health(provider, latency_ms, ok=False)
                continue

        self.last_errors = list(errors)
        return None, LLMCallMeta(errors=errors)

    def decide(
        self,
        input_text: str,
        questions: dict[str, dict[str, Any]],
    ) -> Optional[DecisionOutcome]:
        """Evalúa decisiones calibradas con gemini-decision-1 (v1beta, 0 tokens de salida) y fallback OpenAI-compat."""
        safe_input = sanitize_pii_for_llm(input_text)
        chain = resolve_chain(PROFILE_CALIBRATED_JUDGE)
        errors: list[str] = []
        self.last_errors = errors
        for provider, model in chain:
            if provider != "gemini_decision":
                continue
            if not self._provider_has_key(provider) or self._is_provider_billing_disabled(provider):
                continue
            if not self._reserve_budget(provider):
                continue
            try:
                client = self._get_genai_client(api_version="v1beta", timeout_ms=45000)
                result = client.decisions.create(
                    model=model,
                    input=safe_input,
                    questions=questions,
                )
                usage = getattr(result, "usage", None)
                tok_in = int(getattr(usage, "total_input_tokens", 0) or 0)
                self._record_tokens(provider, tok_in, 0)

                answers_out: dict[str, dict[str, Any]] = {}
                raw_answers = getattr(result, "answers", None) or {}
                for q_key, ans in raw_answers.items():
                    answers_out[q_key] = {
                        "type": getattr(ans, "type", None),
                        "noul": getattr(ans, "noul", None),
                        "choice": getattr(ans, "choice", None),
                        "score": getattr(ans, "score", None),
                        "confidence": getattr(ans, "confidence", None),
                    }
                meta = LLMCallMeta(provider="gemini_decision", model=model, tokens_in=tok_in, tokens_out=0, errors=errors)
                record_active_llm_usage(meta)
                return DecisionOutcome(answers=answers_out, meta=meta)
            except Exception as exc:
                err_txt = redact_secrets(str(exc))[:220]
                errors.append(f"{provider}:{model} -> {type(exc).__name__}: {err_txt}")
                print(f"⚠️ [FreeLLMRouter.decide] {provider}:{model} -> {type(exc).__name__}: {err_txt}", file=sys.stderr)
                err_kind = _classify_llm_error(exc)
                if err_kind == "billing_402":
                    self._mark_provider_exhausted_today(provider)
                elif err_kind in ("auth_401", "auth_403"):
                    auth_code = 403 if err_kind == "auth_403" else 401
                    self._refund_request_budget(provider)
                    self._handle_auth_failure(provider, auth_code, err_txt)
                elif err_kind == "rate_limit_429":
                    self._refund_request_budget(provider)
                    ttl = 900 if "RESOURCE_EXHAUSTED" in err_txt else 120
                    reason = "resource_exhausted" if "RESOURCE_EXHAUSTED" in err_txt else "rate_limit_or_timeout"
                    self._set_provider_cooldown(provider, ttl, reason=reason)
                elif err_kind == "timeout":
                    self._refund_request_budget(provider)
                    self._set_provider_cooldown(provider, 120, reason="rate_limit_or_timeout")
                else:
                    self._refund_request_budget(provider)
                continue

        # Fallback calibrado via JSON estructurado si gemini_decision no está disponible (M08-008)
        has_fallback_provider = any(
            prov != "gemini_decision" and self._provider_has_key(prov) and not self._is_provider_billing_disabled(prov)
            for prov, _m in chain
        )
        if not has_fallback_provider:
            return None

        from pydantic import Field

        class _JudgeQuestionAnswer(BaseModel):
            noul: Optional[float] = Field(default=None, ge=0.0, le=1.0)
            choice: Optional[str] = None
            score: Optional[float] = Field(default=None, ge=0.0, le=3.0)
            confidence: float = Field(default=0.75, ge=0.0, le=1.0)

        class _JudgeFallbackResponse(BaseModel):
            answers: dict[str, _JudgeQuestionAnswer]

        q_desc = json.dumps(questions, ensure_ascii=False)
        fallback_prompt = (
            f"Evalúa el siguiente texto y responde cada pregunta en `answers` usando exactamente sus claves en formato JSON.\n"
            f"Reglas de escala obligatorias:\n"
            f"- Preguntas con `type: \"score\"`: devuelve `score` en escala numérica [0, 3] según `criteria` (0=peor, 3=excelente).\n"
            f"- Preguntas con `type: \"noul\"`: devuelve `noul` como probabilidad en [0, 1].\n"
            f"- Preguntas con `type: \"choice\"`: devuelve `choice` con una opción válida.\n"
            f"Preguntas: {q_desc}\n\nTexto:\n{safe_input[:4000]}"
        )
        parsed, meta = self.generate_structured(
            PROFILE_CALIBRATED_JUDGE,
            fallback_prompt,
            _JudgeFallbackResponse,
            system_instruction=(
                "Eres un juez de calidad calibrado. Responde estrictamente en JSON. "
                "Para preguntas type='score' devuelve `score` en [0, 3]; "
                "para preguntas type='noul' devuelve probabilidad `noul` en [0, 1]."
            ),
            use_cache=False,
        )
        if not parsed or not parsed.answers:
            self.last_errors = errors + list(meta.errors or [])
            return None
        answers_out = {}
        for q_key, q_cfg in questions.items():
            ans = parsed.answers.get(q_key)
            if ans is None:
                continue
            answers_out[q_key] = {
                "type": q_cfg.get("type", "noul"),
                "noul": ans.noul,
                "choice": ans.choice,
                "score": ans.score,
                "confidence": ans.confidence,
            }
        meta.errors = errors + list(meta.errors or [])
        self.last_errors = list(meta.errors)
        return DecisionOutcome(answers=answers_out, meta=meta) if answers_out else None
