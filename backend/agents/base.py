"""Contrato BaseAgentRunner: locks con TTL, presupuesto diario, métricas, XP y circuit breaker."""

from __future__ import annotations

import contextvars
import json
import math
import signal
import time
import traceback
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Optional
from zoneinfo import ZoneInfo

from agents.db import get_agents_db_connection, record_agent_event, resolve_pending_agent_events
from logic.privacy import redact_secrets

MADRID_TZ = ZoneInfo("Europe/Madrid")


CIRCUIT_BREAKER_THRESHOLD = 3


@dataclass
class AgentRunResult:
    status: str = "success"  # success | partial | error | timeout | skipped_budget
    items_processed: int = 0
    items_succeeded: int = 0
    items_failed: int = 0
    metrics: dict[str, Any] = field(default_factory=dict)
    xp_override: Optional[int] = None
    resting_status: str = "idle"  # idle | sleeping
    error_message: Optional[str] = None


class _GracefulTimeoutSignal(BaseException):
    """Excepción interna controlada al recibir SIGTERM para limpiar lock y cerrar conexión."""


_ACTIVE_AGENT_CONTEXT: contextvars.ContextVar[Optional["AgentContext"]] = contextvars.ContextVar(
    "active_agent_context",
    default=None,
)


def record_active_llm_usage(meta: Any) -> None:
    """Registra consumo LLM (tokens/proveedor/modelo) en el AgentContext activo (M08-017)."""
    ctx = _ACTIVE_AGENT_CONTEXT.get()
    if ctx is not None:
        ctx.record_llm_usage(meta)


@dataclass
class AgentContext:
    agent_key: str
    trigger_type: str
    run_id: Optional[int]
    conn: Any
    config: dict[str, Any] = field(default_factory=dict)
    source_filter: Optional[str] = None
    _lock_token: Optional[str] = field(default=None, repr=False)
    _lock_ttl_seconds: int = field(default=900, repr=False)
    stop_requested: bool = field(default=False, repr=False)
    llm_usage: dict[str, Any] = field(
        default_factory=lambda: {"provider": None, "model": None, "tokens_in": 0, "tokens_out": 0},
        repr=False,
    )

    def touch_lock(self, extra_seconds: Optional[int] = None) -> bool:
        """Extiende el TTL del lock en agent_registry durante lotes largos (M08-013)."""
        if self.conn is None or not self._lock_token:
            return False
        ttl = max(60, int(extra_seconds or self._lock_ttl_seconds or 900))
        try:
            self.conn = BaseAgentRunner._ensure_conn(self.conn)
            with self.conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_registry
                    SET lock_expires_at = DATE_ADD(NOW(), INTERVAL %s SECOND)
                    WHERE agent_key = %s AND lock_token = %s
                    """,
                    (ttl, self.agent_key, self._lock_token),
                )
            return True
        except Exception:
            return False

    def record_llm_usage(self, meta: Any) -> None:
        """Acumula provider, model y tokens consumidos para reflejarlos en agent_runs."""
        if meta is None:
            return
        if isinstance(meta, dict):
            provider = str(meta.get("provider") or "").strip()
            model = str(meta.get("model") or "").strip()
            tok_in = int(meta.get("tokens_in") or 0)
            tok_out = int(meta.get("tokens_out") or 0)
        else:
            provider = str(getattr(meta, "provider", "") or "").strip()
            model = str(getattr(meta, "model", "") or "").strip()
            tok_in = int(getattr(meta, "tokens_in", 0) or 0)
            tok_out = int(getattr(meta, "tokens_out", 0) or 0)
        if not provider and not model and tok_in == 0 and tok_out == 0:
            return
        if provider and provider != "redis_cache":
            self.llm_usage["provider"] = provider[:40]
            if model:
                self.llm_usage["model"] = model[:100]
        elif not self.llm_usage.get("provider") and provider:
            self.llm_usage["provider"] = provider[:40]
            if model:
                self.llm_usage["model"] = model[:100]
        self.llm_usage["tokens_in"] = int(self.llm_usage.get("tokens_in") or 0) + max(0, tok_in)
        self.llm_usage["tokens_out"] = int(self.llm_usage.get("tokens_out") or 0) + max(0, tok_out)


def compute_level(total_xp: int) -> int:
    """Calcula nivel progresivo determinista para /admin/oficina."""
    if total_xp <= 0:
        return 1
    return 1 + int(math.floor(math.sqrt(total_xp / 100.0)))


def compute_xp_gain(result: AgentRunResult) -> int:
    if result.xp_override is not None:
        return max(0, int(result.xp_override))
    if result.status in ("error", "timeout", "skipped_budget"):
        return 0
    base = 10 if result.status == "success" else 5
    return base + min(max(0, result.items_succeeded), 100)


class BaseAgentRunner:
    """Clase base para los agentes autónomos con aislamiento en BD, lock y circuit breaker."""

    agent_key: str = ""
    lock_ttl_seconds: int = 900
    default_max_runs_per_day: int = 50

    def execute(self, context: AgentContext) -> AgentRunResult:
        raise NotImplementedError("Cada agente debe implementar execute(context)")

    def run_lifecycle(
        self,
        trigger_type: str = "schedule",
        source_filter: Optional[str] = None,
        ignore_schedule_pause: bool = False,
    ) -> int:
        """Ejecuta el ciclo completo de vida del agente y devuelve exit code (0 OK, 1 fallo)."""
        if not self.agent_key:
            raise ValueError("agent_key no definido en la subclase de BaseAgentRunner")

        conn = get_agents_db_connection(autocommit=True)
        lock_token = uuid.uuid4().hex
        run_id: Optional[int] = None
        started = time.monotonic()

        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT is_enabled, status, consecutive_failures, total_xp, config_json
                    FROM agent_registry
                    WHERE agent_key = %s
                    LIMIT 1
                    """,
                    (self.agent_key,),
                )
                row = cur.fetchone()
                if not row:
                    print(f"❌ Agente '{self.agent_key}' no está registrado en agent_registry.")
                    return 1

                is_enabled, current_status, consecutive_failures, total_xp, raw_config = row
                if not bool(is_enabled):
                    print(f"⏸️ Agente '{self.agent_key}' deshabilitado por kill-switch (is_enabled=0). Omitido.")
                    return 0

                if current_status == "paused" and trigger_type == "schedule" and not ignore_schedule_pause:
                    print(f"🛑 Agente '{self.agent_key}' pausado por circuit breaker. Omitido en horario.")
                    return 0

                # Verificar presupuesto diario anti-bucle en agent_daily_budgets (zona Europe/Madrid)
                today = datetime.now(MADRID_TZ).date().isoformat()
                scope_key = f"agent:{self.agent_key}"
                cur.execute(
                    """
                    INSERT INTO agent_daily_budgets (budget_date, scope_key, max_runs, used_runs)
                    VALUES (%s, %s, %s, 0)
                    ON DUPLICATE KEY UPDATE max_runs = GREATEST(max_runs, VALUES(max_runs))
                    """,
                    (today, scope_key, self.default_max_runs_per_day),
                )
                cur.execute(
                    """
                    SELECT max_runs, used_runs
                    FROM agent_daily_budgets
                    WHERE budget_date = %s AND scope_key = %s
                    LIMIT 1
                    """,
                    (today, scope_key),
                )
                budget_row = cur.fetchone()
                if budget_row and int(budget_row[0]) > 0 and int(budget_row[1]) >= int(budget_row[0]):
                    print(f"🚫 Presupuesto diario alcanzado para {scope_key} ({budget_row[1]}/{budget_row[0]}).")
                    cur.execute(
                        """
                        INSERT INTO agent_runs (agent_key, trigger_type, finished_at, duration_ms, status)
                        VALUES (%s, %s, NOW(3), 0, 'skipped_budget')
                        """,
                        (self.agent_key, trigger_type),
                    )
                    record_agent_event(
                        conn,
                        self.agent_key,
                        "warn",
                        "daily_budget_reached",
                        f"{self.agent_key}: límite diario de ejecuciones alcanzado ({budget_row[1]}/{budget_row[0]})",
                        details={
                            "component": f"budget:{self.agent_key}",
                            "used_runs": int(budget_row[1]),
                            "max_runs": int(budget_row[0]),
                        },
                        requires_human_review=True,
                        telegram_delivery="queued_window",
                    )
                    return 0

                # Adquirir lock atómico con TTL
                cur.execute(
                    """
                    UPDATE agent_registry
                    SET lock_token = %s,
                        lock_expires_at = DATE_ADD(NOW(), INTERVAL %s SECOND),
                        status = 'running',
                        current_task = %s
                    WHERE agent_key = %s
                      AND (lock_token IS NULL OR lock_expires_at IS NULL OR lock_expires_at < NOW())
                    """,
                    (lock_token, self.lock_ttl_seconds, f"Ejecutando ({trigger_type})", self.agent_key),
                )
                if cur.rowcount == 0:
                    print(f"🔒 Lock activo en '{self.agent_key}'. Otra instancia sigue corriendo.")
                    return 0

                cur.execute(
                    """
                    UPDATE agent_daily_budgets
                    SET used_runs = used_runs + 1
                    WHERE budget_date = %s AND scope_key = %s
                    """,
                    (today, scope_key),
                )

                cur.execute(
                    """
                    UPDATE agent_runs
                    SET status = 'timeout',
                        finished_at = NOW(3),
                        error_trace = COALESCE(error_trace, 'Orphaned run closed automatically on next lock acquisition')
                    WHERE agent_key = %s
                      AND status = 'running'
                      AND started_at < DATE_SUB(NOW(), INTERVAL %s SECOND)
                    """,
                    (self.agent_key, max(60, self.lock_ttl_seconds * 2)),
                )

                cur.execute(
                    """
                    INSERT INTO agent_runs (agent_key, trigger_type, status)
                    VALUES (%s, %s, 'running')
                    """,
                    (self.agent_key, trigger_type),
                )
                run_id = cur.lastrowid

            config: dict[str, Any] = {}
            if raw_config:
                try:
                    config = json.loads(raw_config) if isinstance(raw_config, str) else dict(raw_config)
                except Exception:
                    config = {}

            ctx = AgentContext(
                agent_key=self.agent_key,
                trigger_type=trigger_type,
                run_id=run_id,
                conn=conn,
                config=config,
                source_filter=source_filter,
                _lock_token=lock_token,
                _lock_ttl_seconds=self.lock_ttl_seconds,
            )

            ctx_token = _ACTIVE_AGENT_CONTEXT.set(ctx)
            prev_sigterm = None
            sigterm_installed = False
            try:
                def _handle_sigterm(signum: int, _frame: Any) -> None:
                    ctx.stop_requested = True
                    raise _GracefulTimeoutSignal(f"SIGTERM ({signum}) recibido por {self.agent_key}")

                try:
                    prev_sigterm = signal.getsignal(signal.SIGTERM)
                    signal.signal(signal.SIGTERM, _handle_sigterm)
                    sigterm_installed = True
                except (ValueError, RuntimeError):
                    sigterm_installed = False

                try:
                    result = self.execute(ctx)
                except _GracefulTimeoutSignal as exc:
                    duration_ms = int((time.monotonic() - started) * 1000)
                    conn = self._ensure_conn(conn)
                    self._finalize_failure(
                        conn=conn,
                        run_id=run_id,
                        lock_token=lock_token,
                        duration_ms=duration_ms,
                        prev_failures=int(consecutive_failures or 0),
                        error_msg=redact_secrets(str(exc))[:500],
                        error_trace=redact_secrets(str(exc))[:2000],
                        llm_usage=ctx.llm_usage,
                    )
                    return 1
                except Exception as exc:
                    safe_trace = redact_secrets(traceback.format_exc())[-4000:]
                    safe_msg = redact_secrets(str(exc))[:500]
                    duration_ms = int((time.monotonic() - started) * 1000)
                    conn = self._ensure_conn(conn)
                    self._finalize_failure(
                        conn=conn,
                        run_id=run_id,
                        lock_token=lock_token,
                        duration_ms=duration_ms,
                        prev_failures=int(consecutive_failures or 0),
                        error_msg=safe_msg,
                        error_trace=safe_trace,
                        llm_usage=ctx.llm_usage,
                    )
                    return 1
            finally:
                _ACTIVE_AGENT_CONTEXT.reset(ctx_token)
                if sigterm_installed and prev_sigterm is not None:
                    try:
                        signal.signal(signal.SIGTERM, prev_sigterm)
                    except (ValueError, RuntimeError):
                        pass

            duration_ms = int((time.monotonic() - started) * 1000)
            conn = self._ensure_conn(conn)
            if result.status == "error":
                self._finalize_failure(
                    conn=conn,
                    run_id=run_id,
                    lock_token=lock_token,
                    duration_ms=duration_ms,
                    prev_failures=int(consecutive_failures or 0),
                    error_msg=redact_secrets(result.error_message or "Fallo reportado por agente")[:500],
                    error_trace=redact_secrets(result.error_message or "")[:2000],
                    result=result,
                    llm_usage=ctx.llm_usage,
                )
                return 1

            xp_gained = compute_xp_gain(result)
            new_total_xp = int(total_xp or 0) + xp_gained
            new_level = compute_level(new_total_xp)
            next_status = result.resting_status if result.resting_status in ("idle", "sleeping") else "idle"
            metrics_json = json.dumps(result.metrics, ensure_ascii=False, default=str) if result.metrics else None
            llm_provider = (ctx.llm_usage.get("provider") or None)
            llm_model = (ctx.llm_usage.get("model") or None)
            tokens_in = int(ctx.llm_usage.get("tokens_in") or 0)
            tokens_out = int(ctx.llm_usage.get("tokens_out") or 0)

            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_runs
                    SET finished_at = NOW(3),
                        duration_ms = %s,
                        status = %s,
                        items_processed = %s,
                        items_succeeded = %s,
                        items_failed = %s,
                        xp_gained = %s,
                        metrics_json = %s,
                        llm_provider = COALESCE(%s, llm_provider),
                        llm_model = COALESCE(%s, llm_model),
                        tokens_in = GREATEST(COALESCE(tokens_in, 0), %s),
                        tokens_out = GREATEST(COALESCE(tokens_out, 0), %s)
                    WHERE id = %s
                    """,
                    (
                        duration_ms,
                        result.status,
                        result.items_processed,
                        result.items_succeeded,
                        result.items_failed,
                        xp_gained,
                        metrics_json,
                        llm_provider,
                        llm_model,
                        tokens_in,
                        tokens_out,
                        run_id,
                    ),
                )
                cur.execute(
                    """
                    UPDATE agent_registry
                    SET status = %s,
                        current_task = NULL,
                        lock_token = NULL,
                        lock_expires_at = NULL,
                        last_run_at = NOW(),
                        last_success_at = NOW(),
                        last_error_message = NULL,
                        consecutive_failures = 0,
                        total_runs = total_runs + 1,
                        total_xp = %s,
                        level = %s
                    WHERE agent_key = %s AND lock_token = %s
                    """,
                    (next_status, new_total_xp, new_level, self.agent_key, lock_token),
                )

            resolve_pending_agent_events(
                conn,
                agent_key=self.agent_key,
                event_types=("circuit_breaker_tripped", "daily_budget_reached"),
            )
            resolve_pending_agent_events(
                conn,
                agent_key="watchdog_maintainer",
                event_types=("mode_a_pr_opened", "mode_a_postmortem_ready"),
                target_name=self.agent_key,
            )

            return 0
        finally:
            try:
                conn.close()
            except Exception:
                pass

    @staticmethod
    def _ensure_conn(conn: Any) -> Any:
        """Reconecta si la sesión MySQL caducó durante una ejecución prolongada."""
        if conn is not None:
            ping_fn = getattr(conn, "ping", None)
            if callable(ping_fn):
                try:
                    ping_fn(reconnect=True)
                    return conn
                except Exception:
                    pass
            else:
                return conn
        return get_agents_db_connection(autocommit=True)

    def _finalize_failure(
        self,
        conn: Any,
        run_id: Optional[int],
        lock_token: str,
        duration_ms: int,
        prev_failures: int,
        error_msg: str,
        error_trace: str,
        result: Optional[AgentRunResult] = None,
        llm_usage: Optional[dict[str, Any]] = None,
    ) -> None:
        conn = self._ensure_conn(conn)
        new_failures = prev_failures + 1
        tripped = new_failures >= CIRCUIT_BREAKER_THRESHOLD
        next_status = "paused" if tripped else "error"
        safe_error_msg = redact_secrets(error_msg or "")[:500]
        safe_error_trace = redact_secrets(error_trace or "")[-4000:]
        metrics_json = json.dumps(result.metrics, ensure_ascii=False, default=str) if (result and result.metrics) else None
        usage = llm_usage or {}
        llm_provider = usage.get("provider") or None
        llm_model = usage.get("model") or None
        tokens_in = int(usage.get("tokens_in") or 0)
        tokens_out = int(usage.get("tokens_out") or 0)

        with conn.cursor() as cur:
            if run_id is not None:
                cur.execute(
                    """
                    UPDATE agent_runs
                    SET finished_at = NOW(3),
                        duration_ms = %s,
                        status = 'error',
                        items_processed = %s,
                        items_succeeded = %s,
                        items_failed = %s,
                        metrics_json = %s,
                        llm_provider = COALESCE(%s, llm_provider),
                        llm_model = COALESCE(%s, llm_model),
                        tokens_in = GREATEST(COALESCE(tokens_in, 0), %s),
                        tokens_out = GREATEST(COALESCE(tokens_out, 0), %s),
                        error_trace = %s
                    WHERE id = %s
                    """,
                    (
                        duration_ms,
                        result.items_processed if result else 0,
                        result.items_succeeded if result else 0,
                        result.items_failed if result else 1,
                        metrics_json,
                        llm_provider,
                        llm_model,
                        tokens_in,
                        tokens_out,
                        safe_error_trace,
                        run_id,
                    ),
                )
            cur.execute(
                """
                UPDATE agent_registry
                SET status = %s,
                    current_task = NULL,
                    lock_token = NULL,
                    lock_expires_at = NULL,
                    last_run_at = NOW(),
                    last_error_message = %s,
                    consecutive_failures = %s,
                    total_runs = total_runs + 1
                WHERE agent_key = %s AND lock_token = %s
                """,
                (next_status, safe_error_msg, new_failures, self.agent_key, lock_token),
            )

        if tripped:
            record_agent_event(
                conn,
                self.agent_key,
                "error",
                "circuit_breaker_tripped",
                f"Circuit breaker activado en {self.agent_key} tras {new_failures} fallos consecutivos",
                details={"last_error": error_msg, "consecutive_failures": new_failures},
                run_id=run_id,
                requires_human_review=True,
                telegram_delivery="queued_window",
            )
        else:
            record_agent_event(
                conn,
                self.agent_key,
                "warn",
                "agent_run_failed",
                f"Fallo #{new_failures} en {self.agent_key}: {error_msg[:140]}",
                details={"last_error": error_msg, "consecutive_failures": new_failures},
                run_id=run_id,
                telegram_delivery="not_needed",
            )
