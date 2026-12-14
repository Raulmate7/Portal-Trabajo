"""Router IA multi-proveedor a coste 0,00 € con presupuestos duros y defensa prompt-injection."""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Optional, Type, TypeVar
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel

from agents.db import record_agent_event
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir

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
    },
    "cloudflare": {
        "endpoint_fn": lambda: f"https://api.cloudflare.com/client/v4/accounts/{os.getenv('CLOUDFLARE_ACCOUNT_ID', '').strip()}/ai/v1/chat/completions",
        "env_var": "CLOUDFLARE_API_TOKEN",
        "required_env_vars": ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"),
        "supports_json_object": False,
    },
    "nvidia": {
        "endpoint": "https://integrate.api.nvidia.com/v1/chat/completions",
        "env_var": "NVIDIA_API_KEY",
        "supports_json_object": False,
    },
    "cerebras": {
        "endpoint": "https://api.cerebras.ai/v1/chat/completions",
        "env_var": "CEREBRAS_API_KEY",
        "supports_json_object": True,
    },
    "mistral": {
        "endpoint": "https://api.mistral.ai/v1/chat/completions",
        "env_var": "MISTRAL_API_KEY",
        "supports_json_object": True,
    },
    "sambanova": {
        "endpoint": "https://api.sambanova.ai/v1/chat/completions",
        "env_var": "SAMBANOVA_API_KEY",
        "supports_json_object": True,
    },
    "openrouter": {
        "endpoint": "https://openrouter.ai/api/v1/chat/completions",
        "env_var": "OPENROUTER_API_KEY",
        "supports_json_object": False,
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


def extract_json_payload(raw_text: str) -> Any:
    """Extrae un objeto/lista JSON válido incluso si viene envuelto en markdown."""
    txt = (raw_text or "").strip()
    if not txt:
        raise ValueError("Respuesta vacía del modelo")
    fence_match = _JSON_FENCE_RE.search(txt)
    if fence_match:
        txt = fence_match.group(1).strip()
    try:
        return json.loads(txt)
    except json.JSONDecodeError:
        start_obj = txt.find("{")
        start_arr = txt.find("[")
        starts = [i for i in (start_obj, start_arr) if i >= 0]
        if not starts:
            raise
        first = min(starts)
        closer = "}" if txt[first] == "{" else "]"
        last = txt.rfind(closer)
        if last > first:
            return json.loads(txt[first : last + 1])
        raise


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


class FreeLLMRouter:
    """Enrutador multi-proveedor a coste 0,00 € con control duro de cuotas en agent_daily_budgets."""

    def __init__(self, conn: Any = None, agent_key: str = "unknown") -> None:
        self.conn = conn
        self.agent_key = agent_key
        self._rate_limited_providers: set[str] = set()
        self._budget_exhausted_reported: set[tuple[str, str]] = set()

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

    def _is_provider_billing_disabled(self, provider: str) -> bool:
        if provider in self._rate_limited_providers:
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
        """Reserva atómicamente 1 petición diaria para el proveedor compartido entre perfiles."""
        if self.conn is None:
            return True
        today = datetime.now(MADRID_TZ).date().isoformat()
        scope_key = f"llm:{provider}"[:80]
        max_req, max_tok = get_provider_limits(provider)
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
                    OR used_requests < LEAST(IF(max_requests > 0, max_requests, %s), %s)
                  )
                  AND (
                    LEAST(IF(max_tokens > 0, max_tokens, %s), %s) = 0
                    OR used_tokens < LEAST(IF(max_tokens > 0, max_tokens, %s), %s)
                  )
                """,
                (today, scope_key, max_req, max_req, max_req, max_req, max_tok, max_tok, max_tok, max_tok),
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
            data: dict[str, Any] = {}
            if path.is_file():
                loaded = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    data = loaded
            data[provider] = {
                "until_ts": time.time() + 7 * 86400,
                "key_hash": self._provider_key_hash(provider),
                "reason": "http_402_billing_depleted",
            }
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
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
    ) -> tuple[str, LLMCallMeta]:
        from google import genai

        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        client = genai.Client(api_key=api_key, http_options={"timeout": 45000})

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

    def _call_openai_compat(
        self,
        provider: str,
        model: str,
        prompt: str,
        system_instruction: str,
        json_mode: bool = False,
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
        if json_mode and cfg.get("supports_json_object"):
            payload["response_format"] = {"type": "json_object"}

        resp = httpx.post(endpoint, headers=headers, json=payload, timeout=60.0)
        if resp.status_code == 429:
            self._rate_limited_providers.add(provider)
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
    ) -> tuple[Optional[T], LLMCallMeta]:
        """Genera una respuesta validada con Pydantic respetando failover y presupuestos."""
        safe_prompt = sanitize_pii_for_llm(prompt)
        if schema_model is not None:
            schema_hint = (
                "\n\nDevuelve ÚNICAMENTE un objeto JSON válido acorde a este esquema:\n"
                + json.dumps(schema_model.model_json_schema(), ensure_ascii=False)
            )
        else:
            schema_hint = ""

        errors: list[str] = []
        for provider, model in resolve_chain(profile):
            if provider == "gemini_decision":
                continue
            if not self._provider_has_key(provider) or self._is_provider_billing_disabled(provider):
                continue
            if not self._reserve_budget(provider):
                continue
            try:
                if provider == "gemini":
                    raw_text, meta = self._call_gemini_interactions(
                        model=model,
                        prompt=safe_prompt + (schema_hint if use_search_grounding else ""),
                        system_instruction=system_instruction,
                        schema_model=schema_model,
                        use_search_grounding=use_search_grounding,
                    )
                else:
                    raw_text, meta = self._call_openai_compat(
                        provider=provider,
                        model=model,
                        prompt=safe_prompt + schema_hint,
                        system_instruction=system_instruction,
                        json_mode=True,
                    )
                self._record_tokens(provider, meta.tokens_in, meta.tokens_out)
                parsed_json = extract_json_payload(raw_text)
                validated = schema_model.model_validate(parsed_json)
                meta.errors = errors
                return validated, meta
            except Exception as exc:
                err_txt = redact_secrets(str(exc))[:220]
                msg = f"{provider}:{model} -> {type(exc).__name__}: {err_txt}"
                errors.append(msg)
                print(f"⚠️ [FreeLLMRouter] {msg}", file=sys.stderr)
                if "402" in err_txt or "prepayment" in err_txt.lower():
                    self._mark_provider_exhausted_today(provider)
                elif "429" in err_txt or "RESOURCE_EXHAUSTED" in err_txt:
                    self._rate_limited_providers.add(provider)
                continue

        return None, LLMCallMeta(errors=errors)

    def decide(
        self,
        input_text: str,
        questions: dict[str, dict[str, Any]],
    ) -> Optional[DecisionOutcome]:
        """Evalúa decisiones calibradas con gemini-decision-1 (v1beta, 0 tokens de salida)."""
        safe_input = sanitize_pii_for_llm(input_text)
        for provider, model in resolve_chain(PROFILE_CALIBRATED_JUDGE):
            if provider != "gemini_decision":
                continue
            if not self._provider_has_key(provider) or self._is_provider_billing_disabled(provider):
                continue
            if not self._reserve_budget(provider):
                continue
            try:
                from google import genai

                api_key = os.getenv("GEMINI_API_KEY", "").strip()
                client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta", "timeout": 45000})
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
                return DecisionOutcome(
                    answers=answers_out,
                    meta=LLMCallMeta(provider="gemini_decision", model=model, tokens_in=tok_in, tokens_out=0),
                )
            except Exception as exc:
                err_txt = redact_secrets(str(exc))[:220]
                print(f"⚠️ [FreeLLMRouter.decide] {provider}:{model} -> {type(exc).__name__}: {err_txt}", file=sys.stderr)
                if "402" in err_txt or "prepayment" in err_txt.lower():
                    self._mark_provider_exhausted_today(provider)
                elif "429" in err_txt or "RESOURCE_EXHAUSTED" in err_txt:
                    self._rate_limited_providers.add(provider)
                continue
        return None
