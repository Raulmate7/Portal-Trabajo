"""Supervisor ligero 24/7 (portal-agents.service) que lanza los agentes como subprocesos aislados."""

from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime
import json
from pathlib import Path
from typing import Literal, Optional
from zoneinfo import ZoneInfo


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.db import get_agents_db_connection, load_agent_environment, record_agent_event

VALID_CLI_AGENTS: frozenset[str] = frozenset({
    "scout",
    "enricher",
    "freshness",
    "seo_writer",
    "quality_gate",
    "blog_pruner",
    "watchdog_maintainer",
    "maint_inspector",
    "error_sentinel",
    "messenger",
    "sec_perimeter",
    "sec_codeguard",
    "sec_threatwatch",
    "legal_sources",
    "legal_privacy",
    "legal_content",
})

CIRCUIT_BREAKER_THRESHOLD = 3
MAX_HEAVY_CONCURRENT = 2
MAX_LOADAVG_1M = 3.2
HEAVY_AGENTS: frozenset[str] = frozenset({
    "scout",
    "enricher",
    "freshness",
    "seo_writer",
    "sec_codeguard",
    "legal_sources",
    "legal_content",
    "metrics_rollup",
})


MADRID_TZ = ZoneInfo("Europe/Madrid")
TICK_SECONDS = 15


def sd_notify(message: str) -> None:
    """Notifica a systemd (READY=1, WATCHDOG=1) sin dependencias externas."""
    notify_socket = os.getenv("NOTIFY_SOCKET")
    if not notify_socket:
        return
    addr = "\0" + notify_socket[1:] if notify_socket.startswith("@") else notify_socket
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.connect(addr)
            sock.sendall(message.encode("utf-8"))
    except Exception:
        pass


@dataclass(frozen=True)
class AgentScheduleRule:
    agent_key: str
    timeout_sec: int
    every_minutes: int | None = None
    hours: tuple[int, ...] | None = None
    minute: int = 0
    weekdays: tuple[int, ...] | None = None
    weight: Literal["light", "heavy"] = "light"


SCHEDULE_RULES: tuple[AgentScheduleRule, ...] = (
    AgentScheduleRule("watchdog_maintainer", timeout_sec=180, every_minutes=15, weight="light"),
    AgentScheduleRule("maint_inspector", timeout_sec=240, hours=tuple(range(24)), minute=20, weight="light"),
    AgentScheduleRule("maint_inspector", timeout_sec=240, hours=tuple(range(24)), minute=50, weight="light"),
    AgentScheduleRule("error_sentinel", timeout_sec=180, hours=tuple(range(24)), minute=5, weight="light"),
    AgentScheduleRule("error_sentinel", timeout_sec=180, hours=tuple(range(24)), minute=35, weight="light"),
    AgentScheduleRule("scout", timeout_sec=900, hours=(2, 6, 10, 14, 18, 22), minute=7, weight="heavy"),
    AgentScheduleRule("enricher", timeout_sec=600, every_minutes=60, weight="heavy"),
    AgentScheduleRule("freshness", timeout_sec=420, hours=(4,), minute=0, weight="heavy"),
    AgentScheduleRule("seo_writer", timeout_sec=600, hours=(10,), minute=30, weekdays=(0, 2, 4), weight="heavy"),
    AgentScheduleRule("seo_writer", timeout_sec=600, hours=(11,), minute=0, weekdays=(3,), weight="heavy"),
    AgentScheduleRule("quality_gate", timeout_sec=420, every_minutes=30, weight="light"),
    AgentScheduleRule("blog_pruner", timeout_sec=420, hours=(5,), minute=0, weekdays=(6,), weight="light"),
    AgentScheduleRule("messenger", timeout_sec=300, every_minutes=1, weight="light"),
    AgentScheduleRule("sec_perimeter", timeout_sec=240, hours=tuple(range(24)), minute=10, weight="light"),
    AgentScheduleRule("sec_codeguard", timeout_sec=900, hours=(3,), minute=15, weight="heavy"),
    AgentScheduleRule("sec_threatwatch", timeout_sec=240, hours=tuple(range(24)), minute=40, weight="light"),
    AgentScheduleRule("legal_sources", timeout_sec=600, hours=(3,), minute=45, weight="heavy"),
    AgentScheduleRule("legal_privacy", timeout_sec=420, hours=(5,), minute=15, weight="light"),
    AgentScheduleRule("legal_content", timeout_sec=600, hours=(5,), minute=45, weight="heavy"),
)


class AgentOrchestrator:
    """Planifica y ejecuta subprocesos aislados por agente con nice -n 10 y timeout duro."""

    def __init__(self) -> None:
        load_agent_environment()
        self.running = True
        self.active_procs: dict[str, tuple[subprocess.Popen[str], float, int]] = {}
        self.pending_heavy_queue: deque[tuple[str, str, int, Optional[str], bool]] = deque()
        self.last_slot_dispatched: dict[str, str] = self._load_persisted_slots()
        self._last_messenger_dispatch_ts: float = 0.0
        self._tick_has_pending_messenger: bool = False
        venv_py = BACKEND_DIR / "venv" / "bin" / "python3"
        self.python_bin = str(venv_py) if venv_py.exists() else sys.executable

    def stop(self, *_args: object) -> None:
        self.running = False

    @staticmethod
    def _get_loadavg_1m() -> float:
        try:
            return float(os.getloadavg()[0])
        except (OSError, AttributeError, ValueError):
            return 0.0

    def _heavy_active_count(self) -> int:
        return sum(1 for key in self.active_procs if key in HEAVY_AGENTS)

    def _load_persisted_slots(self) -> dict[str, str]:
        """Carga slots ya despachados del día desde metrics_ingest_state (fail-open, M08-011)."""
        today_prefix = datetime.now(MADRID_TZ).strftime("%Y-%m-%d")
        conn = None
        try:
            conn = get_agents_db_connection(autocommit=True)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT state_value FROM metrics_ingest_state WHERE state_key = 'orchestrator_slots_v1' LIMIT 1"
                )
                row = cur.fetchone()
                raw = row[0] if row else None
                if isinstance(raw, str) and raw.strip():
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        return {
                            str(k): str(v)
                            for k, v in parsed.items()
                            if str(v).startswith(today_prefix)
                        }
        except Exception:
            return {}
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
        return {}

    def _persist_slots(self, now: datetime) -> None:
        """Guarda en metrics_ingest_state los slots horarios/diarios del día actual (<=500 chars)."""
        today_prefix = now.strftime("%Y-%m-%d")
        skip_prefixes = {
            f"{idx}:"
            for idx, r in enumerate(SCHEDULE_RULES)
            if r.every_minutes is not None and r.every_minutes < 30
        }
        compact: dict[str, str] = {}
        for k, v in self.last_slot_dispatched.items():
            if not str(v).startswith(today_prefix):
                continue
            if any(str(k).startswith(pfx) for pfx in skip_prefixes):
                continue
            compact[k] = v
        serialized = json.dumps(compact, ensure_ascii=False, separators=(",", ":"))
        while len(serialized) > 480 and compact:
            oldest_key = next(iter(compact))
            compact.pop(oldest_key, None)
            serialized = json.dumps(compact, ensure_ascii=False, separators=(",", ":"))
        conn = None
        try:
            conn = get_agents_db_connection(autocommit=True)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO metrics_ingest_state (state_key, state_value)
                    VALUES ('orchestrator_slots_v1', %s)
                    ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
                    """,
                    (serialized,),
                )
        except Exception:
            pass
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass

    def _slot_key(self, rule: AgentScheduleRule, now: datetime) -> str | None:
        if rule.weekdays is not None and now.weekday() not in rule.weekdays:
            return None
        if rule.every_minutes is not None:
            if rule.every_minutes == 1:
                return now.strftime("%Y-%m-%d %H:%M")
            bucket = (now.minute // rule.every_minutes) * rule.every_minutes
            return f"{now.strftime('%Y-%m-%d %H')}:{bucket:02d}"
        if rule.hours is not None and now.hour in rule.hours and rule.minute <= now.minute < rule.minute + 15:
            return f"{now.strftime('%Y-%m-%d')} {now.hour:02d}:{rule.minute:02d}"
        return None

    def _spawn_cmd(self, proc_key: str, cmd_args: list[str], timeout_sec: int) -> None:
        if proc_key in self.active_procs:
            return
        cmd = ["nice", "-n", "10", self.python_bin, *cmd_args]
        proc = subprocess.Popen(
            cmd,
            cwd=str(BACKEND_DIR),
            env=dict(os.environ),
            stdout=sys.stdout,
            stderr=sys.stderr,
            text=True,
            start_new_session=True,
        )
        self.active_procs[proc_key] = (proc, time.monotonic(), timeout_sec)

    @staticmethod
    def _signal_proc_group(proc: subprocess.Popen[str], sig: int) -> None:
        pid = getattr(proc, "pid", None)
        if isinstance(pid, int) and pid > 0:
            try:
                os.killpg(pid, sig)
                return
            except ProcessLookupError:
                return
            except Exception:
                pass
        try:
            if sig == signal.SIGKILL:
                proc.kill()
            elif sig == signal.SIGTERM:
                proc.terminate()
            else:
                proc.send_signal(sig)
        except Exception:
            pass

    def _spawn(self, agent_key: str, trigger: str, timeout_sec: int, *, force: bool = False) -> None:
        args = ["-m", "agents.cli", "--run", agent_key, "--trigger", trigger]
        if force:
            args.append("--force")
        self._spawn_cmd(
            agent_key,
            args,
            timeout_sec,
        )

    def _spawn_module(self, proc_key: str, module: str, args: list[str], timeout_sec: int) -> None:
        self._spawn_cmd(proc_key, ["-m", module, *args], timeout_sec)

    def _finalize_aborted_run(self, agent_key: str, reason: str, status: str = "timeout") -> None:
        """Cierra ejecuciones huérfanas en agent_runs, actualiza circuit breaker o alerta si metrics_rollup falla."""
        safe_status = status if status in ("timeout", "error") else "error"
        try:
            conn = get_agents_db_connection(autocommit=True)
        except Exception:
            return
        try:
            if agent_key == "metrics_rollup":
                record_agent_event(
                    conn,
                    "watchdog_maintainer",
                    "error",
                    "metrics_rollup_failed",
                    f"metrics_rollup falló: {reason[:160]}",
                    details={"component": "metrics_rollup", "reason": reason[:500]},
                    requires_human_review=True,
                    telegram_delivery="queued_window",
                )
                return

            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_runs
                    SET status = %s,
                        finished_at = NOW(3),
                        duration_ms = GREATEST(0, COALESCE(TIMESTAMPDIFF(MICROSECOND, started_at, NOW(3)) DIV 1000, 0)),
                        error_trace = COALESCE(error_trace, %s)
                    WHERE agent_key = %s
                      AND status = 'running'
                    """,
                    (safe_status, reason[:500], agent_key),
                )
                cur.execute(
                    """
                    UPDATE agent_registry
                    SET status = IF(COALESCE(consecutive_failures, 0) + 1 >= %s, 'paused', 'error'),
                        consecutive_failures = COALESCE(consecutive_failures, 0) + 1,
                        current_task = NULL,
                        lock_token = NULL,
                        lock_expires_at = NULL,
                        last_run_at = NOW(),
                        last_error_message = %s,
                        total_runs = total_runs + 1
                    WHERE agent_key = %s
                    """,
                    (CIRCUIT_BREAKER_THRESHOLD, reason[:500], agent_key),
                )
                cur.execute(
                    """
                    SELECT COALESCE(consecutive_failures, 0)
                    FROM agent_registry
                    WHERE agent_key = %s
                    LIMIT 1
                    """,
                    (agent_key,),
                )
                row = cur.fetchone()
                new_failures = int(row[0] or 0) if row else 1
                tripped = new_failures >= CIRCUIT_BREAKER_THRESHOLD

            if tripped:
                record_agent_event(
                    conn,
                    agent_key,
                    "critical_p0",
                    "circuit_breaker_tripped",
                    f"Circuit breaker activado en {agent_key} tras {new_failures} fallos/timeouts seguidos",
                    details={"component": agent_key, "consecutive_failures": new_failures, "reason": reason[:500]},
                    requires_human_review=True,
                    telegram_delivery="immediate",
                )
        except Exception:
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def _reap_finished(self) -> None:
        done_keys: list[str] = []
        for key, (proc, started, timeout_sec) in self.active_procs.items():
            ret = proc.poll()
            if ret is not None:
                done_keys.append(key)
                if ret < 0:
                    self._finalize_aborted_run(key, f"Subprocess killed by signal {-ret}", status="error")
                elif ret != 0 and key == "metrics_rollup":
                    self._finalize_aborted_run(key, f"Subprocess exited with code {ret}", status="error")
            elif (time.monotonic() - started) > timeout_sec:
                print(f"⏱️ Timeout duro ({timeout_sec}s) en subproceso '{key}'. Terminando grupo...")
                self._signal_proc_group(proc, signal.SIGTERM)
                timed_out_graceful = False
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    timed_out_graceful = True
                if timed_out_graceful or proc.poll() is None:
                    self._signal_proc_group(proc, signal.SIGKILL)
                    if timed_out_graceful:
                        try:
                            proc.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            pass
                done_keys.append(key)
                self._finalize_aborted_run(key, f"Hard timeout exceeded ({timeout_sec}s)", status="timeout")
        for k in done_keys:
            self.active_procs.pop(k, None)

    def _poll_manual_requests(self, *, check_messenger_pending: bool = False) -> None:
        """Lanza ejecuciones manuales (/admin/oficina) y eventos encadenados (event_run_requested, M08-019).

        Unifica en 1 única conexión por tick el chequeo opcional de cola Telegram de messenger (R3-M08-015),
        amplía LIMIT 50 con TTL 24h y evita head-of-line blocking de agentes ligeros por cola pesada.
        """
        if check_messenger_pending:
            self._tick_has_pending_messenger = False
        try:
            conn = get_agents_db_connection(autocommit=True)
        except Exception:
            return
        try:
            with conn.cursor() as cur:
                # Expirar solicitudes manuales atascadas > 24h (evita head-of-line eterno)
                cur.execute(
                    """
                    UPDATE agent_events
                    SET review_status = 'rejected'
                    WHERE event_type IN ('manual_run_requested', 'event_run_requested')
                      AND review_status = 'pending'
                      AND created_at < NOW() - INTERVAL 24 HOUR
                    """
                )
                cur.execute(
                    """
                    SELECT id, agent_key, event_type, details_json
                    FROM agent_events
                    WHERE event_type IN ('manual_run_requested', 'event_run_requested')
                      AND review_status = 'pending'
                    ORDER BY id ASC
                    LIMIT 50
                    """
                )
                rows = cur.fetchall()
                for row in rows:
                    ev_id = row[0]
                    ag_key = row[1]
                    ev_type = row[2] if len(row) > 2 else "manual_run_requested"
                    raw_det = row[3] if len(row) > 3 else None
                    det: dict = {}
                    if raw_det:
                        try:
                            det = json.loads(raw_det) if isinstance(raw_det, str) else dict(raw_det)
                        except Exception:
                            det = {}
                    key_str = str(ag_key or "").strip()
                    if key_str not in VALID_CLI_AGENTS:
                        cur.execute(
                            "UPDATE agent_events SET review_status = 'rejected' WHERE id = %s AND review_status = 'pending'",
                            (ev_id,),
                        )
                        continue
                    if key_str in self.active_procs:
                        continue
                    if key_str in HEAVY_AGENTS and (
                        self._heavy_active_count() >= MAX_HEAVY_CONCURRENT or self._get_loadavg_1m() > MAX_LOADAVG_1M
                    ):
                        continue
                    cur.execute(
                        "UPDATE agent_events SET review_status = 'approved' WHERE id = %s AND review_status = 'pending'",
                        (ev_id,),
                    )
                    if cur.rowcount:
                        rule_to = next((r.timeout_sec for r in SCHEDULE_RULES if r.agent_key == key_str), 600)
                        requested_trigger = str(det.get("trigger") or "").strip()
                        if requested_trigger in ("manual_admin", "manual_telegram", "event", "autofix_dryrun"):
                            trigger_mode = requested_trigger
                        else:
                            trigger_mode = "event" if str(ev_type) == "event_run_requested" else "manual_admin"
                        force_flag = bool(det.get("force", False))
                        if force_flag:
                            self._spawn(key_str, trigger_mode, rule_to, force=True)
                        else:
                            self._spawn(key_str, trigger_mode, rule_to)
                if check_messenger_pending:
                    cur.execute(
                        """
                        SELECT 1 FROM agent_events
                        WHERE telegram_delivery IN ('immediate', 'queued_window')
                          AND telegram_sent_at IS NULL
                        LIMIT 1
                        """
                    )
                    self._tick_has_pending_messenger = cur.fetchone() is not None
        except Exception:
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def _enqueue_or_spawn(
        self,
        proc_key: str,
        trigger: str,
        timeout_sec: int,
        module: Optional[str] = None,
        is_heavy: bool = False,
        *,
        force: bool = False,
    ) -> None:
        if not is_heavy:
            if module:
                self._spawn_module(proc_key, module, ["--once"], timeout_sec)
            elif force:
                self._spawn(proc_key, trigger, timeout_sec, force=True)
            else:
                self._spawn(proc_key, trigger, timeout_sec)
            return

        if proc_key in self.active_procs or any(item[0] == proc_key for item in self.pending_heavy_queue):
            return

        if self._heavy_active_count() < MAX_HEAVY_CONCURRENT and self._get_loadavg_1m() <= MAX_LOADAVG_1M:
            if module:
                self._spawn_module(proc_key, module, ["--once"], timeout_sec)
            elif force:
                self._spawn(proc_key, trigger, timeout_sec, force=True)
            else:
                self._spawn(proc_key, trigger, timeout_sec)
        else:
            self.pending_heavy_queue.append((proc_key, trigger, timeout_sec, module, force))

    def _flush_heavy_queue(self) -> None:
        while (
            self.pending_heavy_queue
            and self._heavy_active_count() < MAX_HEAVY_CONCURRENT
            and self._get_loadavg_1m() <= MAX_LOADAVG_1M
        ):
            item = self.pending_heavy_queue.popleft()
            proc_key, trigger, timeout_sec, module = item[0], item[1], item[2], item[3]
            force = bool(item[4]) if len(item) >= 5 else False
            if proc_key in self.active_procs:
                continue
            if module:
                self._spawn_module(proc_key, module, ["--once"], timeout_sec)
            elif force:
                self._spawn(proc_key, trigger, timeout_sec, force=True)
            else:
                self._spawn(proc_key, trigger, timeout_sec)

    def _needs_messenger_db_check(self, current: datetime) -> bool:
        if self._last_messenger_dispatch_ts <= 0:
            return False
        if current.hour == 8 and current.minute <= 15:
            return False
        idle_interval = max(60, int(os.getenv("MESSENGER_IDLE_INTERVAL_SEC", "180") or 180))
        if (time.monotonic() - self._last_messenger_dispatch_ts) >= idle_interval:
            return False
        return True

    def _should_dispatch_messenger(self, current: datetime, *, cached_pending: Optional[bool] = None) -> bool:
        """Reduce ejecuciones ociosas de messenger a cada ~3m salvo ventana activa o eventos pendientes (M08-012)."""
        if self._last_messenger_dispatch_ts <= 0:
            return True
        if current.hour == 8 and current.minute <= 15:
            return True
        idle_interval = max(60, int(os.getenv("MESSENGER_IDLE_INTERVAL_SEC", "180") or 180))
        if (time.monotonic() - self._last_messenger_dispatch_ts) >= idle_interval:
            return True
        if cached_pending is not None:
            return bool(cached_pending)
        conn = None
        try:
            conn = get_agents_db_connection(autocommit=True)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT 1 FROM agent_events
                    WHERE telegram_delivery IN ('immediate', 'queued_window')
                      AND telegram_sent_at IS NULL
                    LIMIT 1
                    """
                )
                return cur.fetchone() is not None
        except Exception:
            return False
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass

    def tick(self, now: datetime | None = None) -> None:
        self._reap_finished()
        self._flush_heavy_queue()
        current = now or datetime.now(MADRID_TZ)
        check_msg_in_poll = self._needs_messenger_db_check(current)
        self._poll_manual_requests(check_messenger_pending=check_msg_in_poll)
        dispatched_any = False

        for idx, rule in enumerate(SCHEDULE_RULES):
            slot = self._slot_key(rule, current)
            rule_key = f"{idx}:{rule.agent_key}"
            if slot and self.last_slot_dispatched.get(rule_key) != slot:
                if rule.agent_key == "messenger" and not self._should_dispatch_messenger(
                    current,
                    cached_pending=(self._tick_has_pending_messenger if check_msg_in_poll else None),
                ):
                    continue
                self.last_slot_dispatched[rule_key] = slot
                dispatched_any = True
                if rule.agent_key == "messenger":
                    self._last_messenger_dispatch_ts = time.monotonic()
                to_sec = rule.timeout_sec
                if rule.agent_key == "messenger" and current.hour == 8 and current.minute <= 10:
                    to_sec = 1200
                self._enqueue_or_spawn(
                    rule.agent_key,
                    "schedule",
                    to_sec,
                    is_heavy=(rule.weight == "heavy" or rule.agent_key in HEAVY_AGENTS),
                )

        # Rollup diario determinista de métricas sin PII (03:30 Europe/Madrid)
        if current.hour == 3 and 30 <= current.minute < 45:
            rollup_slot = current.strftime("%Y-%m-%d 03:30")
            if self.last_slot_dispatched.get("sys:metrics_rollup") != rollup_slot:
                self.last_slot_dispatched["sys:metrics_rollup"] = rollup_slot
                dispatched_any = True
                self._enqueue_or_spawn("metrics_rollup", "schedule", 300, module="agents.metrics_rollup", is_heavy=True)

        if dispatched_any:
            self._persist_slots(current)

    def run_forever(self) -> int:
        signal.signal(signal.SIGTERM, self.stop)
        signal.signal(signal.SIGINT, self.stop)
        sd_notify("READY=1")
        print("🧭 Supervisor 24/7 (portal-agents) iniciado.")

        while self.running:
            try:
                self.tick()
                sd_notify("WATCHDOG=1")
            except Exception as exc:
                print(f"⚠️ Error en bucle del supervisor: {exc}")
            time.sleep(TICK_SECONDS)

        for key, (proc, _st, _to) in list(self.active_procs.items()):
            print(f"🛑 Deteniendo subproceso '{key}'...")
            self._signal_proc_group(proc, signal.SIGTERM)
        for key, (proc, _st, _to) in list(self.active_procs.items()):
            try:
                ret = proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self._signal_proc_group(proc, signal.SIGKILL)
                proc.wait(timeout=2)
                ret = -9
            if ret != 0:
                self._finalize_aborted_run(key, f"Orchestrator shutdown (exit={ret})", status="error")
        return 0


if __name__ == "__main__":
    raise SystemExit(AgentOrchestrator().run_forever())
