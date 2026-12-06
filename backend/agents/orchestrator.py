"""Supervisor ligero 24/7 (portal-agents.service) que lanza los agentes como subprocesos aislados."""

from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.db import get_agents_db_connection, load_agent_environment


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


@dataclass
class AgentScheduleRule:
    agent_key: str
    timeout_sec: int
    every_minutes: int | None = None
    hours: tuple[int, ...] | None = None
    minute: int = 0
    weekdays: tuple[int, ...] | None = None


SCHEDULE_RULES: tuple[AgentScheduleRule, ...] = (
    AgentScheduleRule("watchdog_maintainer", timeout_sec=180, every_minutes=15),
    AgentScheduleRule("maint_inspector", timeout_sec=240, hours=tuple(range(24)), minute=20),
    AgentScheduleRule("maint_inspector", timeout_sec=240, hours=tuple(range(24)), minute=50),
    AgentScheduleRule("scout", timeout_sec=900, hours=(2, 6, 10, 14, 18, 22), minute=0),
    AgentScheduleRule("freshness", timeout_sec=420, hours=(4,), minute=0),
    AgentScheduleRule("seo_writer", timeout_sec=600, hours=(10,), minute=30, weekdays=(0, 2, 4)),
    AgentScheduleRule("seo_writer", timeout_sec=600, hours=(11,), minute=0, weekdays=(3,)),
    AgentScheduleRule("quality_gate", timeout_sec=420, every_minutes=30),
    AgentScheduleRule("blog_pruner", timeout_sec=420, hours=(5,), minute=0, weekdays=(6,)),
    AgentScheduleRule("messenger", timeout_sec=300, every_minutes=1),
    AgentScheduleRule("sec_perimeter", timeout_sec=240, hours=tuple(range(24)), minute=10),
    AgentScheduleRule("sec_codeguard", timeout_sec=900, hours=(3,), minute=15),
    AgentScheduleRule("sec_threatwatch", timeout_sec=240, hours=tuple(range(24)), minute=40),
    AgentScheduleRule("legal_sources", timeout_sec=600, hours=(3,), minute=45),
    AgentScheduleRule("legal_privacy", timeout_sec=420, hours=(5,), minute=15),
    AgentScheduleRule("legal_content", timeout_sec=600, hours=(5,), minute=45),
)


class AgentOrchestrator:
    """Planifica y ejecuta subprocesos aislados por agente con nice -n 10 y timeout duro."""

    def __init__(self) -> None:
        load_agent_environment()
        self.running = True
        self.active_procs: dict[str, tuple[subprocess.Popen[str], float, int]] = {}
        self.last_slot_dispatched: dict[str, str] = {}
        venv_py = BACKEND_DIR / "venv" / "bin" / "python3"
        self.python_bin = str(venv_py) if venv_py.exists() else sys.executable

    def stop(self, *_args: object) -> None:
        self.running = False

    def _slot_key(self, rule: AgentScheduleRule, now: datetime) -> str | None:
        if rule.weekdays is not None and now.weekday() not in rule.weekdays:
            return None
        if rule.every_minutes is not None:
            if rule.every_minutes == 1:
                return now.strftime("%Y-%m-%d %H:%M")
            bucket = (now.minute // rule.every_minutes) * rule.every_minutes
            return f"{now.strftime('%Y-%m-%d %H')}:{bucket:02d}"
        if rule.hours is not None and now.hour in rule.hours and now.minute >= rule.minute:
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
        )
        self.active_procs[proc_key] = (proc, time.monotonic(), timeout_sec)

    def _spawn(self, agent_key: str, trigger: str, timeout_sec: int) -> None:
        self._spawn_cmd(
            agent_key,
            ["-m", "agents.cli", "--run", agent_key, "--trigger", trigger],
            timeout_sec,
        )

    def _spawn_module(self, proc_key: str, module: str, args: list[str], timeout_sec: int) -> None:
        self._spawn_cmd(proc_key, ["-m", module, *args], timeout_sec)

    def _finalize_aborted_run(self, agent_key: str, reason: str, status: str = "timeout") -> None:
        """Cierra ejecuciones huérfanas en agent_runs y libera el lock cuando un subproceso muere por timeout o señal."""
        if agent_key == "metrics_rollup":
            return
        safe_status = status if status in ("timeout", "error") else "error"
        try:
            conn = get_agents_db_connection(autocommit=True)
        except Exception:
            return
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_runs
                    SET status = %s,
                        finished_at = NOW(3),
                        error_trace = COALESCE(error_trace, %s)
                    WHERE agent_key = %s
                      AND status = 'running'
                    """,
                    (safe_status, reason[:500], agent_key),
                )
                cur.execute(
                    """
                    UPDATE agent_registry
                    SET status = 'error',
                        current_task = NULL,
                        lock_token = NULL,
                        lock_expires_at = NULL,
                        last_run_at = NOW(),
                        last_error_message = %s
                    WHERE agent_key = %s
                      AND status = 'running'
                    """,
                    (reason[:500], agent_key),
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
                if key == "scout" and ret == 0:
                    # Disparar messenger tras scout para publicar nuevas ofertas si las hubiera
                    if "messenger" not in self.active_procs:
                        self._spawn("messenger", "event", 300)
                elif ret < 0:
                    self._finalize_aborted_run(key, f"Subprocess killed by signal {-ret}", status="error")
            elif (time.monotonic() - started) > timeout_sec:
                print(f"⏱️ Timeout duro ({timeout_sec}s) en subproceso '{key}'. Terminando...")
                proc.kill()
                proc.wait(timeout=5)
                done_keys.append(key)
                self._finalize_aborted_run(key, f"Hard timeout exceeded ({timeout_sec}s)", status="timeout")
        for k in done_keys:
            self.active_procs.pop(k, None)

    def _poll_manual_requests(self) -> None:
        """Lanza ejecuciones manuales solicitadas desde /admin/oficina sin exponer shell desde Next.js."""
        try:
            conn = get_agents_db_connection(autocommit=True)
        except Exception:
            return
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, agent_key
                    FROM agent_events
                    WHERE event_type = 'manual_run_requested'
                      AND review_status = 'pending'
                    ORDER BY id ASC
                    LIMIT 5
                    """
                )
                rows = cur.fetchall()
                for ev_id, ag_key in rows:
                    cur.execute(
                        "UPDATE agent_events SET review_status = 'approved' WHERE id = %s AND review_status = 'pending'",
                        (ev_id,),
                    )
                    if cur.rowcount:
                        rule_to = next((r.timeout_sec for r in SCHEDULE_RULES if r.agent_key == ag_key), 600)
                        self._spawn(str(ag_key), "manual_admin", rule_to)
        except Exception:
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def tick(self, now: datetime | None = None) -> None:
        self._reap_finished()
        self._poll_manual_requests()
        current = now or datetime.now(MADRID_TZ)
        for idx, rule in enumerate(SCHEDULE_RULES):
            slot = self._slot_key(rule, current)
            rule_key = f"{idx}:{rule.agent_key}"
            if slot and self.last_slot_dispatched.get(rule_key) != slot:
                self.last_slot_dispatched[rule_key] = slot
                self._spawn(rule.agent_key, "schedule", rule.timeout_sec)

        # Rollup diario determinista de métricas sin PII (03:30 Europe/Madrid)
        if current.hour == 3 and current.minute >= 30:
            rollup_slot = current.strftime("%Y-%m-%d 03:30")
            if self.last_slot_dispatched.get("sys:metrics_rollup") != rollup_slot:
                self.last_slot_dispatched["sys:metrics_rollup"] = rollup_slot
                self._spawn_module("metrics_rollup", "agents.metrics_rollup", ["--once"], 300)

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
            proc.terminate()
        for key, (proc, _st, _to) in list(self.active_procs.items()):
            try:
                ret = proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=2)
                ret = -9
            if ret != 0:
                self._finalize_aborted_run(key, f"Orchestrator shutdown (exit={ret})", status="error")
        return 0


if __name__ == "__main__":
    raise SystemExit(AgentOrchestrator().run_forever())
