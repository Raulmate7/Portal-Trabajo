"""Agente 15: Jefe de Mantenimiento (maint_inspector, observabilidad determinista 0 tokens)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Optional
from zoneinfo import ZoneInfo

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import _extract_event_scope, record_agent_event, resolve_pending_agent_events
from agents.orchestrator import SCHEDULE_RULES


MADRID_TZ = ZoneInfo("Europe/Madrid")

DEFAULT_SYSTEMD_UNITS: tuple[str, ...] = (
    "portal-web",
    "portal-agents",
    "nginx",
    "cloudflared",
    "mysql",
    "redis-server",
)

MANAGED_EVENT_TYPES: dict[str, tuple[str, ...]] = {
    "stale_agents": ("agent_stale", "agent_never_succeeded"),
    "chronic_failures": ("agent_failing_repeatedly",),
    "stuck_runs": ("agent_run_stuck",),
    "paused_long": ("agent_paused_long",),
    "inbox_aging": ("inbox_backlog_aging", "inbox_p0_unreviewed"),
    "flapping": ("issue_flapping",),
    "notification_queue": ("notification_queue_stuck",),
    "services": ("systemd_unit_failed", "pm2_process_down", "pm2_restart_loop"),
    "llm_budgets": ("llm_budget_near_limit",),
    "runtime_dir": ("runtime_dir_bloat",),
    "repo_tree": ("repo_tree_dirty",),
}


def _default_run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=5, check=False)


def _to_aware_dt(dt: Any, tz: Any = MADRID_TZ) -> Optional[datetime]:
    if not isinstance(dt, datetime):
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=tz)
    return dt.astimezone(tz)


def _resolve_db_tz(conn: Any, fallback_tz: Any = MADRID_TZ) -> Any:
    """Detecta el offset horario de la sesión MySQL para no confundir UTC con Europe/Madrid."""
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW())")
            row = cur.fetchone()
        if row and row[0] is not None:
            return timezone(timedelta(seconds=int(row[0])))
    except Exception:
        pass
    return fallback_tz


def _rule_gap_minutes(rule: Any) -> int:
    if getattr(rule, "every_minutes", None) is not None:
        return max(1, int(rule.every_minutes))

    hours = getattr(rule, "hours", None)
    if hours:
        hs = sorted({int(h) % 24 for h in hours})
        if len(hs) == 1:
            hours_gap = 24 * 60
        else:
            gaps = [hs[i + 1] - hs[i] for i in range(len(hs) - 1)]
            gaps.append(24 - hs[-1] + hs[0])
            hours_gap = max(gaps) * 60
    else:
        hours_gap = 24 * 60

    weekdays = getattr(rule, "weekdays", None)
    if weekdays:
        wds = sorted({int(w) % 7 for w in weekdays})
        if len(wds) == 1:
            day_gap = 7 * 1440
        else:
            day_gaps = [wds[i + 1] - wds[i] for i in range(len(wds) - 1)]
            day_gaps.append(7 - wds[-1] + wds[0])
            day_gap = max(day_gaps) * 1440
        return max(hours_gap, day_gap)

    return hours_gap


def compute_schedule_expectations() -> dict[str, tuple[float, int]]:
    """Devuelve {agent_key: (threshold_minutes, timeout_sec)} a partir de SCHEDULE_RULES."""
    by_agent: dict[str, list[Any]] = {}
    for rule in SCHEDULE_RULES:
        by_agent.setdefault(rule.agent_key, []).append(rule)

    expectations: dict[str, tuple[float, int]] = {}
    for agent_key, rules in by_agent.items():
        gap_min = min(_rule_gap_minutes(r) for r in rules)
        timeout_sec = max(int(getattr(r, "timeout_sec", 600)) for r in rules)
        threshold_min = (2.0 * gap_min) + (timeout_sec / 60.0) + 15.0
        expectations[agent_key] = (threshold_min, timeout_sec)

    # enricher se dispara por evento tras scout
    expectations.setdefault("enricher", (24.0 * 60.0, 600))
    return expectations


def check_stale_agents(
    conn: Any,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """1. Dead-man's switch por agente comparando last_success_at con su cadencia real."""
    current = now or datetime.now(MADRID_TZ)
    tz = current.tzinfo or MADRID_TZ
    db_tz = _resolve_db_tz(conn, tz)
    expectations = compute_schedule_expectations()

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, status, is_enabled, last_run_at, last_success_at, consecutive_failures
            FROM agent_registry
            """
        )
        rows = cur.fetchall()

    findings: list[dict[str, Any]] = []
    never_succeeded: list[str] = []
    checked_agents: list[str] = []
    pending_enrich_count: Optional[int] = None

    for row in rows:
        agent_key, status, is_enabled, last_run_at, last_success_at, consec = row
        key = str(agent_key)
        if key == "maint_inspector":
            continue
        if not bool(is_enabled) or status == "paused":
            continue

        checked_agents.append(key)
        last_ok = _to_aware_dt(last_success_at, db_tz)
        if last_ok is None:
            never_succeeded.append(key)
            last_run = _to_aware_dt(last_run_at, db_tz)
            consec_cnt = int(consec or 0)
            if last_run is not None or consec_cnt >= 2:
                findings.append(
                    {
                        "event_type": "agent_never_succeeded",
                        "severity": "warn",
                        "component": key,
                        "title": f"Agente habilitado nunca completó con éxito: {key} (fallos={consec_cnt})",
                        "details": {
                            "agent_key": key,
                            "consecutive_failures": consec_cnt,
                            "last_run_at": last_run.isoformat() if last_run else None,
                        },
                    }
                )
            continue

        elapsed_min = max(0.0, (current - last_ok).total_seconds() / 60.0)
        threshold_min = expectations.get(key, (24.0 * 60.0, 600))[0]

        if key == "watchdog_maintainer" and elapsed_min > 45.0:
            findings.append(
                {
                    "event_type": "agent_stale",
                    "severity": "critical_p0",
                    "component": key,
                    "title": f"Vigía silencioso: {key} sin éxito desde hace {int(elapsed_min)} min",
                    "details": {
                        "agent_key": key,
                        "elapsed_min": round(elapsed_min, 1),
                        "threshold_min": 45.0,
                    },
                }
            )
        elif elapsed_min > threshold_min:
            if key == "enricher":
                if pending_enrich_count is None:
                    try:
                        with conn.cursor() as cur:
                            cur.execute(
                                """
                                SELECT COUNT(*)
                                FROM jobs
                                WHERE is_active = 1
                                  AND (enriched_at IS NULL OR enrichment_version < 1)
                                """
                            )
                            row_enrich = cur.fetchone()
                            pending_enrich_count = int(row_enrich[0] or 0) if row_enrich else 1
                    except Exception:
                        pending_enrich_count = 1
                if pending_enrich_count == 0:
                    continue
                # Si ya agotó su presupuesto diario (0 € free tier), no emitir falsa alarma de agente silencioso
                try:
                    today_iso = current.date().isoformat()
                    with conn.cursor() as cur_b:
                        cur_b.execute(
                            "SELECT max_runs, used_runs FROM agent_daily_budgets WHERE budget_date = %s AND scope_key = %s LIMIT 1",
                            (today_iso, "agent:enricher"),
                        )
                        brow = cur_b.fetchone()
                    if brow and int(brow[0] or 0) > 0 and int(brow[1] or 0) >= int(brow[0] or 0):
                        continue
                except Exception:
                    pass
            findings.append(
                {
                    "event_type": "agent_stale",
                    "severity": "warn",
                    "component": key,
                    "title": f"Agente silencioso: {key} sin éxito desde hace {round(elapsed_min / 60.0, 1)}h",
                    "details": {
                        "agent_key": key,
                        "elapsed_min": round(elapsed_min, 1),
                        "threshold_min": round(threshold_min, 1),
                    },
                }
            )

    return findings, {
        "checked_agents": checked_agents,
        "never_succeeded": never_succeeded,
    }


def check_chronic_failures(conn: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """2. Detecta agentes con fallos consecutivos >=3 o tasa >50% de error/timeout en 24h."""
    chronic: dict[str, dict[str, Any]] = {}

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, consecutive_failures
            FROM agent_registry
            WHERE is_enabled = 1
              AND agent_key <> 'maint_inspector'
              AND consecutive_failures >= 3
            """
        )
        reg_rows = cur.fetchall()

        cur.execute(
            """
            SELECT agent_key,
                   COUNT(*) AS total_runs,
                   SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END) AS failed_runs
            FROM agent_runs
            WHERE started_at >= NOW() - INTERVAL 24 HOUR
              AND agent_key <> 'maint_inspector'
            GROUP BY agent_key
            HAVING COUNT(*) >= 4
               AND SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END) * 2 > COUNT(*)
            """
        )
        run_rows = cur.fetchall()

    for agent_key, consec in reg_rows:
        key = str(agent_key)
        chronic[key] = {"agent_key": key, "consecutive_failures": int(consec or 0)}

    for agent_key, total_runs, failed_runs in run_rows:
        key = str(agent_key)
        entry = chronic.setdefault(key, {"agent_key": key})
        entry["runs_24h"] = int(total_runs or 0)
        entry["failed_24h"] = int(failed_runs or 0)

    findings = [
        {
            "event_type": "agent_failing_repeatedly",
            "severity": "error",
            "component": key,
            "title": f"Fallos crónicos en {key}",
            "details": det,
        }
        for key, det in sorted(chronic.items())
    ]
    return findings, {"chronic_agents": sorted(chronic.keys())}


def check_stuck_runs(
    conn: Any,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """3. Detecta ejecuciones zombi en agent_runs que superan 2x su timeout."""
    current = now or datetime.now(MADRID_TZ)
    tz = current.tzinfo or MADRID_TZ
    db_tz = _resolve_db_tz(conn, tz)
    expectations = compute_schedule_expectations()

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, agent_key, started_at
            FROM agent_runs
            WHERE status = 'running'
            ORDER BY id DESC
            """
        )
        rows = cur.fetchall()

    findings: list[dict[str, Any]] = []
    seen_agents: set[str] = set()
    for run_id, agent_key, started_at in rows:
        key = str(agent_key)
        if key == "maint_inspector" or key in seen_agents:
            continue
        started_dt = _to_aware_dt(started_at, db_tz)
        if started_dt is None:
            continue
        timeout_sec = expectations.get(key, (0.0, 1200))[1]
        max_sec = 2 * timeout_sec
        elapsed_sec = (current - started_dt).total_seconds()
        if elapsed_sec > max_sec:
            seen_agents.add(key)
            findings.append(
                {
                    "event_type": "agent_run_stuck",
                    "severity": "error",
                    "component": key,
                    "title": f"Ejecución zombi en {key} (run #{run_id}, {int(elapsed_sec)}s)",
                    "details": {
                        "run_id": int(run_id),
                        "agent_key": key,
                        "elapsed_sec": int(elapsed_sec),
                        "limit_sec": max_sec,
                    },
                }
            )

    return findings, {"stuck_count": len(findings)}


def check_paused_long(
    conn: Any,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """4. Detecta agentes en estado paused (circuit breaker) durante más de 24h."""
    current = now or datetime.now(MADRID_TZ)
    tz = current.tzinfo or MADRID_TZ
    db_tz = _resolve_db_tz(conn, tz)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, last_run_at
            FROM agent_registry
            WHERE status = 'paused'
              AND is_enabled = 1
              AND agent_key <> 'maint_inspector'
            """
        )
        rows = cur.fetchall()

    findings: list[dict[str, Any]] = []
    for agent_key, last_run_at in rows:
        key = str(agent_key)
        last_dt = _to_aware_dt(last_run_at, db_tz)
        if last_dt is None:
            hours_paused: Optional[float] = None
            is_long = True
        else:
            hours_paused = (current - last_dt).total_seconds() / 3600.0
            is_long = hours_paused > 24.0

        if is_long:
            findings.append(
                {
                    "event_type": "agent_paused_long",
                    "severity": "warn",
                    "component": key,
                    "title": f"Circuit breaker olvidado en {key} (>24h pausado)",
                    "details": {
                        "agent_key": key,
                        "hours_paused": round(hours_paused, 1) if hours_paused is not None else None,
                    },
                }
            )

    return findings, {"paused_long_count": len(findings)}


def check_inbox_aging(
    conn: Any,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """5. Supervisa la bandeja pendiente de /admin/oficina (48h warn, 7d error, P0 >4h)."""
    current = now or datetime.now(MADRID_TZ)
    tz = current.tzinfo or MADRID_TZ
    db_tz = _resolve_db_tz(conn, tz)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, severity, created_at
            FROM agent_events
            WHERE requires_human_review = 1
              AND review_status = 'pending'
              AND agent_key <> 'maint_inspector'
            """
        )
        rows = cur.fetchall()

    over_48h = 0
    over_7d = 0
    p0_over_4h = 0
    by_agent_48h: Counter[str] = Counter()
    by_agent_p0: Counter[str] = Counter()
    age_buckets = {"lt_24h": 0, "h24_48": 0, "h48_7d": 0, "gt_7d": 0}

    for agent_key, severity, created_at in rows:
        key = str(agent_key)
        created_dt = _to_aware_dt(created_at, db_tz)
        if created_dt is None:
            continue
        age_h = max(0.0, (current - created_dt).total_seconds() / 3600.0)
        if age_h < 24.0:
            age_buckets["lt_24h"] += 1
        elif age_h <= 48.0:
            age_buckets["h24_48"] += 1
        elif age_h <= 24.0 * 7.0:
            age_buckets["h48_7d"] += 1
            over_48h += 1
            by_agent_48h[key] += 1
        else:
            age_buckets["gt_7d"] += 1
            over_48h += 1
            over_7d += 1
            by_agent_48h[key] += 1

        if str(severity) == "critical_p0" and age_h > 4.0:
            p0_over_4h += 1
            by_agent_p0[key] += 1

    findings: list[dict[str, Any]] = []
    if over_48h > 0:
        sev = "error" if over_7d > 0 else "warn"
        findings.append(
            {
                "event_type": "inbox_backlog_aging",
                "severity": sev,
                "component": "inbox",
                "title": f"Bandeja envejecida: {over_48h} eventos >48h ({over_7d} >7d)",
                "details": {
                    "over_48h": over_48h,
                    "over_7d": over_7d,
                    "by_agent": dict(by_agent_48h),
                },
            }
        )

    if p0_over_4h > 0:
        findings.append(
            {
                "event_type": "inbox_p0_unreviewed",
                "severity": "critical_p0",
                "component": "inbox_p0",
                "title": f"Hay {p0_over_4h} avisos critical_p0 sin revisar (>4h)",
                "details": {
                    "p0_over_4h": p0_over_4h,
                    "by_agent": dict(by_agent_p0),
                },
            }
        )

    return findings, {
        "pending_total": len(rows),
        "age_buckets": age_buckets,
        "over_48h": over_48h,
        "over_7d": over_7d,
        "p0_over_4h": p0_over_4h,
    }


FLAPPING_STALE_HOURS = 24.0
FLAPPING_RECOVERY_CLEAN_RUNS = 4


def _extract_scope_label(raw_details: Any) -> str:
    if not raw_details:
        return "general"
    try:
        det = json.loads(raw_details) if isinstance(raw_details, str) else dict(raw_details)
    except Exception:
        return "general"
    # Priorizar component/source exacto para compatibilidad con issue_flapping y dedup histórica (R3-M08-022)
    direct = det.get("component") or det.get("source")
    if direct is not None and str(direct).strip():
        return str(direct).strip()[:120] or "general"
    scope = _extract_event_scope(det)
    if scope:
        return str(scope).strip()[:120] or "general"
    return "general"


def check_flapping(
    conn: Any,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """6. Detecta incidencias recurrentes activas (>=3 veces en 7d sin estabilización posterior)."""
    current = now or datetime.now(MADRID_TZ)
    tz = current.tzinfo or MADRID_TZ
    db_tz = _resolve_db_tz(conn, tz)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, event_type, details_json, review_status, created_at, id
            FROM agent_events
            WHERE created_at >= NOW() - INTERVAL 7 DAY
              AND (
                (agent_key <> 'maint_inspector' AND severity IN ('warn', 'error', 'critical_p0'))
                OR (
                  agent_key = 'maint_inspector'
                  AND event_type = 'issue_flapping'
                  AND review_status IN ('approved', 'rejected')
                )
              )
            ORDER BY id DESC
            LIMIT 2000
            """
        )
        rows = cur.fetchall()

    resolved_marks: dict[str, tuple[Optional[int], Optional[datetime]]] = {}
    events_by_key: dict[tuple[str, str, str], list[tuple[str, datetime, Optional[int]]]] = {}

    for row in rows:
        if len(row) == 3:
            agent_key, event_type, raw_details = row
            review_status = "pending"
            created_at_dt = current
            ev_id: Optional[int] = None
        else:
            agent_key, event_type, raw_details, review_status, raw_created = row[:5]
            ev_id = int(row[5]) if len(row) >= 6 and row[5] is not None else None
            created_at_dt = _to_aware_dt(raw_created, db_tz) or current

        ag = str(agent_key)
        ev = str(event_type)
        if ag == "maint_inspector" and ev == "issue_flapping":
            comp = _extract_scope_label(raw_details)
            prev_id, prev_dt = resolved_marks.get(comp, (None, None))
            if ev_id is not None and (prev_id is None or ev_id > prev_id):
                resolved_marks[comp] = (ev_id, created_at_dt)
            elif ev_id is None and (prev_dt is None or created_at_dt > prev_dt):
                resolved_marks[comp] = (prev_id, created_at_dt)
            continue

        scope = _extract_scope_label(raw_details)
        events_by_key.setdefault((ag, ev, scope), []).append((str(review_status or "not_needed"), created_at_dt, ev_id))

    candidates: list[tuple[str, str, str, int, int, datetime]] = []
    for (ag, ev, scope), items in events_by_key.items():
        comp = f"{ag}:{ev}:{scope}"[:120]
        res_id, res_dt = resolved_marks.get(comp, (None, None))
        filtered: list[tuple[str, datetime]] = []
        for rev_st, dt, ev_id in items:
            if res_id is not None and ev_id is not None:
                if ev_id <= res_id:
                    continue
            elif res_dt is not None and dt <= res_dt:
                continue
            filtered.append((rev_st, dt))

        if len(filtered) < 3:
            continue
        pending_count = sum(1 for rev_st, _dt in filtered if rev_st == "pending")
        last_seen = max(dt for _rev_st, dt in filtered)
        candidates.append((ag, ev, scope, len(filtered), pending_count, last_seen))

    runs_by_agent: dict[str, list[tuple[str, datetime]]] = {}
    need_runs_agents = sorted({ag for ag, _ev, _sc, _cnt, pend, last_dt in candidates if pend == 0 and (current - last_dt).total_seconds() <= FLAPPING_STALE_HOURS * 3600.0})
    if need_runs_agents:
        placeholders = ", ".join(["%s"] * len(need_runs_agents))
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT agent_key, status, started_at
                FROM agent_runs
                WHERE agent_key IN ({placeholders})
                  AND started_at >= NOW() - INTERVAL 7 DAY
                  AND status IN ('success', 'partial', 'error', 'timeout')
                ORDER BY id DESC
                """,
                tuple(need_runs_agents),
            )
            run_rows = cur.fetchall()
        for r_row in run_rows:
            if len(r_row) < 3:
                continue
            r_ag, r_status, r_started = r_row[0], str(r_row[1]), _to_aware_dt(r_row[2], db_tz)
            if r_started is None:
                continue
            runs_by_agent.setdefault(str(r_ag), []).append((r_status, r_started))

    seclegal_open_counts: dict[tuple[str, str], int] = {}
    seclegal_pairs = sorted(
        {(ag, ev[len("seclegal_"):]) for ag, ev, _sc, _cnt, pend, _last in candidates if pend == 0 and ev.startswith("seclegal_")}
    )
    if seclegal_pairs:
        try:
            pair_set = set(seclegal_pairs)
            ag_list = sorted({ag for ag, _chk in seclegal_pairs})
            ph = ", ".join(["%s"] * len(ag_list))
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT agent_key, check_id, COUNT(*)
                    FROM security_legal_findings
                    WHERE status = 'open'
                      AND agent_key IN ({ph})
                    GROUP BY agent_key, check_id
                    """,
                    tuple(ag_list),
                )
                for row in cur.fetchall() or []:
                    pair = (str(row[0]), str(row[1]))
                    if pair in pair_set:
                        seclegal_open_counts[pair] = int(row[2] or 0)
            for pair in pair_set:
                seclegal_open_counts.setdefault(pair, 0)
        except Exception:
            seclegal_open_counts.clear()

    candidates.sort(key=lambda item: (-item[3], item[0], item[1], item[2]))
    findings: list[dict[str, Any]] = []
    top_recurring: list[dict[str, Any]] = []
    for ag, ev, scope, count, pending_count, last_seen in candidates:
        if pending_count == 0:
            age_hours = (current - last_seen).total_seconds() / 3600.0
            if age_hours > FLAPPING_STALE_HOURS:
                continue
            clean_after = 0
            for r_status, r_started in runs_by_agent.get(ag, []):
                if r_started <= last_seen:
                    break
                if r_status == "success":
                    clean_after += 1
                    if clean_after >= FLAPPING_RECOVERY_CLEAN_RUNS:
                        break
                else:
                    break
            if clean_after >= FLAPPING_RECOVERY_CLEAN_RUNS:
                continue
            if ev.startswith("seclegal_") and clean_after >= 1:
                open_rem = seclegal_open_counts.get((ag, ev[len("seclegal_"):]))
                if open_rem == 0:
                    continue

        comp = f"{ag}:{ev}:{scope}"[:120]
        findings.append(
            {
                "event_type": "issue_flapping",
                "severity": "warn",
                "component": comp,
                "title": f"Incidencia recurrente ({count}x/7d): {ag} · {ev}",
                "details": {
                    "agent_key": ag,
                    "source_event_type": ev,
                    "scope": scope,
                    "count_7d": count,
                    "pending_count": pending_count,
                },
            }
        )
        if len(top_recurring) < 5:
            top_recurring.append(
                {
                    "agent_key": ag,
                    "event_type": ev,
                    "scope": scope,
                    "count_7d": count,
                }
            )

    return findings, {"flapping_count": len(findings), "top_recurring": top_recurring}


def check_notification_queue(conn: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """7. Detecta avisos queued_window sin enviar desde hace >26h."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT COUNT(*)
            FROM agent_events
            WHERE agent_key <> 'maint_inspector'
              AND telegram_delivery = 'queued_window'
              AND telegram_sent_at IS NULL
              AND created_at < NOW() - INTERVAL 26 HOUR
            """
        )
        row = cur.fetchone()

    stuck_count = int(row[0] or 0) if row else 0
    findings: list[dict[str, Any]] = []
    if stuck_count > 0:
        findings.append(
            {
                "event_type": "notification_queue_stuck",
                "severity": "error",
                "component": "telegram_queue",
                "title": f"Cola Telegram atascada: {stuck_count} avisos >26h sin enviar",
                "details": {"stuck_count": stuck_count},
            }
        )
    return findings, {"stuck_count": stuck_count}


def check_services(
    conn: Any,
    run_cmd: Optional[Callable[[list[str]], subprocess.CompletedProcess[str]]] = None,
    which_fn: Callable[[str], Optional[str]] = shutil.which,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """8. Comprueba unidades systemd clave, unidades fallidas y procesos PM2 si está disponible."""
    runner = run_cmd or _default_run_cmd
    findings: list[dict[str, Any]] = []
    meta: dict[str, Any] = {"systemd": {}, "pm2": {}, "pm2_restarts": {}}

    if which_fn("systemctl") is None:
        meta["systemd"] = "unavailable"
    else:
        reported_units: set[str] = set()
        unit_states: dict[str, str] = {}
        for unit in DEFAULT_SYSTEMD_UNITS:
            proc = runner(["systemctl", "is-active", unit])
            state = (proc.stdout or "").strip() or (proc.stderr or "").strip() or f"rc_{proc.returncode}"
            unit_states[unit] = state
            if proc.returncode != 0 or state != "active":
                reported_units.add(unit)
                findings.append(
                    {
                        "event_type": "systemd_unit_failed",
                        "severity": "error",
                        "component": unit,
                        "title": f"Servicio systemd inactivo: {unit} ({state})",
                        "details": {"unit": unit, "state": state},
                    }
                )

        failed_proc = runner(["systemctl", "--failed", "--no-legend", "--plain"])
        if failed_proc.returncode == 0 and failed_proc.stdout:
            for line in failed_proc.stdout.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                unit_name = stripped.split()[0]
                norm = unit_name.removesuffix(".service")
                if unit_name in reported_units or norm in reported_units:
                    continue
                reported_units.add(unit_name)
                findings.append(
                    {
                        "event_type": "systemd_unit_failed",
                        "severity": "error",
                        "component": unit_name[:80],
                        "title": f"Unidad systemd en estado failed: {unit_name}",
                        "details": {"unit": unit_name, "state": "failed"},
                    }
                )
        meta["systemd"] = unit_states

    if which_fn("pm2") is None:
        meta["pm2"] = "unavailable"
    else:
        try:
            pm2_proc = runner(["pm2", "jlist"])
            if pm2_proc.returncode != 0:
                raise RuntimeError(f"pm2 rc={pm2_proc.returncode}")
            processes = json.loads(pm2_proc.stdout or "[]")
            if not isinstance(processes, list):
                raise ValueError("pm2 jlist non-list")

            prev_restarts: dict[str, int] = {}
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT metrics_json
                        FROM agent_runs
                        WHERE agent_key = 'maint_inspector'
                          AND status IN ('success', 'partial')
                        ORDER BY id DESC
                        LIMIT 1
                        """
                    )
                    prev_row = cur.fetchone()
                if prev_row and prev_row[0]:
                    prev_metrics = json.loads(prev_row[0]) if isinstance(prev_row[0], str) else dict(prev_row[0])
                    if isinstance(prev_metrics.get("pm2_restarts"), dict):
                        prev_restarts = {
                            str(k): int(v) for k, v in prev_metrics["pm2_restarts"].items()
                        }
            except Exception:
                prev_restarts = {}

            pm2_statuses: dict[str, str] = {}
            current_restarts: dict[str, int] = {}
            for item in processes:
                if not isinstance(item, dict):
                    continue
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                pm2_env = item.get("pm2_env") if isinstance(item.get("pm2_env"), dict) else {}
                proc_status = str(pm2_env.get("status") or "unknown")
                restarts = int(pm2_env.get("restart_time") or 0)
                pm2_statuses[name] = proc_status
                current_restarts[name] = restarts

                if proc_status != "online":
                    findings.append(
                        {
                            "event_type": "pm2_process_down",
                            "severity": "error",
                            "component": f"pm2:{name}",
                            "title": f"Proceso PM2 caído: {name} ({proc_status})",
                            "details": {"process": name, "status": proc_status},
                        }
                    )
                if name in prev_restarts and (restarts - prev_restarts[name]) > 3:
                    delta = restarts - prev_restarts[name]
                    findings.append(
                        {
                            "event_type": "pm2_restart_loop",
                            "severity": "warn",
                            "component": f"pm2:{name}",
                            "title": f"Reinicios en bucle PM2: {name} (+{delta})",
                            "details": {
                                "process": name,
                                "restart_delta": delta,
                                "restart_time": restarts,
                            },
                        }
                    )

            meta["pm2"] = pm2_statuses
            meta["pm2_restarts"] = current_restarts
        except Exception:
            meta["pm2"] = "unavailable"

    return findings, meta


def check_llm_budgets(conn: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """9. Detecta presupuestos diarios LLM o de ejecuciones al >=90%."""
    today_madrid = datetime.now(MADRID_TZ).date().isoformat()
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT scope_key, max_requests, used_requests, max_tokens, used_tokens
            FROM agent_daily_budgets
            WHERE budget_date = %s
              AND (
                (max_requests > 0 AND used_requests >= 0.9 * max_requests)
                OR (max_tokens > 0 AND used_tokens >= 0.9 * max_tokens)
              )
            """,
            (today_madrid,),
        )
        rows = cur.fetchall()

    # Leer proveedores ya deshabilitados en runtime para no inflar severidad 'error' (R3-M08-022)
    disabled_llm_scopes: set[str] = set()
    try:
        from logic.runtime_paths import get_runtime_dir

        dis_path = Path(get_runtime_dir("llm")) / "disabled_providers.json"
        if dis_path.is_file():
            dis_data = json.loads(dis_path.read_text(encoding="utf-8"))
            now_ts = datetime.now(timezone.utc).timestamp()
            if isinstance(dis_data, dict):
                for prov, meta in dis_data.items():
                    if isinstance(meta, dict) and float(meta.get("until_ts") or 0) > now_ts:
                        disabled_llm_scopes.add(f"llm:{prov}")
    except Exception:
        disabled_llm_scopes = set()

    findings: list[dict[str, Any]] = []
    exhausted_scopes: list[str] = []
    max_utilization = 0.0
    for scope_key, max_req, used_req, max_tok, used_tok in rows:
        scope = str(scope_key)
        m_req = int(max_req or 0)
        u_req = int(used_req or 0)
        m_tok = int(max_tok or 0)
        u_tok = int(used_tok or 0)
        if m_req <= 0 and m_tok <= 0:
            continue
        req_pct = (u_req / m_req * 100.0) if m_req > 0 else 0.0
        tok_pct = (u_tok / m_tok * 100.0) if m_tok > 0 else 0.0
        util_pct = round(max(req_pct, tok_pct), 1)
        max_utilization = max(max_utilization, util_pct)
        if util_pct >= 100.0:
            exhausted_scopes.append(scope)
        is_agent_scope = scope.startswith("agent:")
        is_known_disabled = scope in disabled_llm_scopes
        if is_agent_scope:
            sev = "info" if util_pct < 100.0 else "warn"
        elif is_known_disabled:
            sev = "info"
        else:
            sev = "error" if util_pct >= 100.0 else "warn"
        findings.append(
            {
                "event_type": "llm_budget_near_limit",
                "severity": sev,
                "component": scope,
                "title": f"Presupuesto diario al {util_pct:.0f}%: {scope}",
                "details": {
                    "scope_key": scope,
                    "used_requests": u_req,
                    "max_requests": m_req,
                    "used_tokens": u_tok,
                    "max_tokens": m_tok,
                    "utilization_pct": util_pct,
                    "known_disabled": is_known_disabled,
                },
            }
        )

    return findings, {
        "near_limit_count": len(findings),
        "exhausted_scopes": exhausted_scopes,
        "max_utilization_pct": max_utilization,
    }


def check_runtime_dir(
    runtime_dir: Optional[str | Path] = None,
    max_gb: Optional[float] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """10. Vigila el tamaño de PORTAL_RUNTIME_DIR para evitar crecimiento descontrolado."""
    path = Path(runtime_dir or os.getenv("PORTAL_RUNTIME_DIR", "/var/lib/portal_empleo/runtime"))
    if not path.is_dir():
        return [], {"status": "skipped_missing"}

    limit_gb = float(max_gb if max_gb is not None else os.getenv("MAINT_RUNTIME_MAX_GB", "5"))
    total_bytes = 0
    subdir_bytes: dict[str, int] = {}
    for root, _dirs, files in os.walk(path, onerror=lambda _e: None):
        for fname in files:
            fpath = os.path.join(root, fname)
            try:
                fsize = os.path.getsize(fpath)
            except OSError:
                continue
            total_bytes += fsize
            try:
                rel = os.path.relpath(fpath, path)
                top_dir = rel.split(os.sep, 1)[0] if os.sep in rel else "_root"
            except Exception:
                top_dir = "_root"
            subdir_bytes[top_dir] = subdir_bytes.get(top_dir, 0) + fsize

    by_subdir_mb = {
        k: round(v / (1024**2), 2)
        for k, v in sorted(subdir_bytes.items(), key=lambda kv: kv[1], reverse=True)[:5]
    }
    used_gb = round(total_bytes / (1024**3), 3)
    findings: list[dict[str, Any]] = []
    if total_bytes > limit_gb * (1024**3):
        findings.append(
            {
                "event_type": "runtime_dir_bloat",
                "severity": "warn",
                "component": "runtime_dir",
                "title": f"Carpeta runtime ocupa {used_gb} GB (límite {limit_gb} GB)",
                "details": {"used_gb": used_gb, "max_gb": limit_gb, "by_subdir_mb": by_subdir_mb},
            }
        )
    return findings, {"used_gb": used_gb, "max_gb": limit_gb, "by_subdir_mb": by_subdir_mb}


def check_repo_tree(
    run_cmd: Optional[Callable[[list[str]], subprocess.CompletedProcess[str]]] = None,
    repo_dir: Optional[str | Path] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """11. Comprobación de solo lectura de que el árbol Git no tiene archivos sueltos."""
    repo_path = Path(repo_dir or os.getenv("PORTAL_REPO_DIR", "/var/www/proyecto_empleo"))
    if not (repo_path / ".git").exists():
        return [], {"status": "skipped_no_git"}

    runner = run_cmd or _default_run_cmd
    proc = runner(["git", "-c", f"safe.directory={repo_path}", "-C", str(repo_path), "status", "--porcelain"])
    if proc.returncode != 0:
        return [], {"status": f"git_rc_{proc.returncode}"}

    dirty_paths: list[str] = []
    for raw_line in (proc.stdout or "").splitlines():
        if not raw_line.strip():
            continue
        entry = raw_line[3:].strip() if len(raw_line) > 3 else raw_line.strip()
        dirty_paths.append(entry[:120])

    findings: list[dict[str, Any]] = []
    if dirty_paths:
        findings.append(
            {
                "event_type": "repo_tree_dirty",
                "severity": "warn",
                "component": "repo_tree",
                "title": f"Árbol Git con {len(dirty_paths)} cambios sin commitear",
                "details": {
                    "dirty_count": len(dirty_paths),
                    "sample_paths": dirty_paths[:10],
                },
            }
        )
    return findings, {"dirty_count": len(dirty_paths)}


class MaintInspectorAgent(BaseAgentRunner):
    """Supervisa a los demás agentes, bandeja pendiente y servicios (solo informa)."""

    agent_key = "maint_inspector"
    lock_ttl_seconds = 300
    default_max_runs_per_day = 60

    def _collect_pending_events(self, conn: Any) -> dict[tuple[str, str], str]:
        pending: dict[tuple[str, str], str] = {}
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT event_type, details_json
                    FROM agent_events
                    WHERE agent_key = %s
                      AND requires_human_review = 1
                      AND review_status = 'pending'
                    """,
                    (self.agent_key,),
                )
                rows = cur.fetchall()
            for ev_type, raw_det in rows:
                scope = _extract_scope_label(raw_det)
                if scope != "general":
                    pending[(str(ev_type), scope)] = scope
        except Exception:
            pass
        return pending

    def _emit_daily_report_if_due(
        self,
        context: AgentContext,
        now: datetime,
        findings: list[dict[str, Any]],
        inbox_meta: dict[str, Any],
        flapping_meta: dict[str, Any],
    ) -> bool:
        is_manual = context.trigger_type in ("manual_admin", "manual_telegram")
        is_window = now.hour == 12 and 45 <= now.minute <= 59
        if not is_manual and not is_window:
            return False

        if not is_manual:
            try:
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT 1
                        FROM agent_events
                        WHERE agent_key = %s
                          AND event_type = 'maintenance_report_daily'
                          AND created_at >= CURDATE()
                        LIMIT 1
                        """,
                        (self.agent_key,),
                    )
                    if cur.fetchone():
                        return False
            except Exception:
                pass

        by_agent_sev: dict[str, str] = {}
        for f in findings:
            comp = str(f.get("component") or "")
            sev = str(f.get("severity") or "warn")
            if f["event_type"] in ("agent_stale", "agent_failing_repeatedly", "agent_run_stuck", "agent_paused_long"):
                prev = by_agent_sev.get(comp)
                if sev in ("error", "critical_p0") or prev is None:
                    by_agent_sev[comp] = sev

        green: list[str] = []
        yellow: list[str] = []
        red: list[str] = []
        try:
            with context.conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT agent_key, status
                    FROM agent_registry
                    WHERE is_enabled = 1 AND agent_key <> 'maint_inspector'
                    ORDER BY agent_key ASC
                    """
                )
                reg_rows = cur.fetchall()
            for ag_key, ag_status in reg_rows:
                k = str(ag_key)
                sev = by_agent_sev.get(k)
                if sev in ("error", "critical_p0") or ag_status == "error":
                    red.append(k)
                elif sev == "warn" or ag_status == "paused":
                    yellow.append(k)
                else:
                    green.append(k)
        except Exception:
            pass

        total_open = int(inbox_meta.get("pending_total") or 0)
        record_agent_event(
            context.conn,
            self.agent_key,
            "info",
            "maintenance_report_daily",
            f"Parte de mantenimiento: {total_open} incidencias abiertas",
            details={
                "open_by_age": inbox_meta.get("age_buckets", {}),
                "agents": {"green": green, "yellow": yellow, "red": red},
                "top_recurring": flapping_meta.get("top_recurring", [])[:5],
            },
            run_id=context.run_id,
            requires_human_review=False,
            telegram_delivery="queued_window",
        )
        return True

    def execute(self, context: AgentContext) -> AgentRunResult:
        now = datetime.now(MADRID_TZ)
        all_findings: list[dict[str, Any]] = []
        check_metrics: dict[str, Any] = {}
        succeeded_checks: set[str] = set()
        failed_checks = 0
        checks_total = 11

        check_calls: list[tuple[str, Callable[[], tuple[list[dict[str, Any]], dict[str, Any]]]]] = [
            ("stale_agents", lambda: check_stale_agents(context.conn, now=now)),
            ("chronic_failures", lambda: check_chronic_failures(context.conn)),
            ("stuck_runs", lambda: check_stuck_runs(context.conn, now=now)),
            ("paused_long", lambda: check_paused_long(context.conn, now=now)),
            ("inbox_aging", lambda: check_inbox_aging(context.conn, now=now)),
            ("flapping", lambda: check_flapping(context.conn, now=now)),
            ("notification_queue", lambda: check_notification_queue(context.conn)),
            ("services", lambda: check_services(context.conn)),
            ("llm_budgets", lambda: check_llm_budgets(context.conn)),
            ("runtime_dir", lambda: check_runtime_dir()),
            ("repo_tree", lambda: check_repo_tree()),
        ]

        for name, fn in check_calls:
            try:
                found, meta = fn()
                all_findings.extend(found)
                check_metrics[name] = meta
                succeeded_checks.add(name)
            except Exception as exc:
                failed_checks += 1
                check_metrics[name] = {"error": str(exc)[:140]}
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "maint_check_error",
                    f"Error en comprobación {name}: {str(exc)[:140]}",
                    details={"component": f"check:{name}"},
                    run_id=context.run_id,
                    requires_human_review=True,
                    telegram_delivery="queued_window",
                )

        # Registrar hallazgos (incluyendo warn con requires_human_review=True para deduplicar por component)
        active_pairs: set[tuple[str, str]] = set()
        for f in all_findings:
            ev_type = str(f["event_type"])
            comp = str(f["component"])
            sev = str(f["severity"])
            active_pairs.add((ev_type, comp))
            det = dict(f.get("details") or {})
            det["component"] = comp
            record_agent_event(
                context.conn,
                self.agent_key,
                sev,
                ev_type,
                str(f["title"]),
                details=det,
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="immediate" if sev == "critical_p0" else "queued_window",
            )

        # Auto-resolución de eventos previos ya sanados (solo de checks que ejecutaron sin error)
        allowed_resolve_types: set[str] = set()
        for chk_name in succeeded_checks:
            allowed_resolve_types.update(MANAGED_EVENT_TYPES.get(chk_name, ()))
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("maint_check_error",),
                target_name=f"check:{chk_name}",
            )

        # 1) Resolver eventos pendientes detectados en BD que ya no están activos
        pending_map = self._collect_pending_events(context.conn)
        resolved_targets: set[tuple[str, str]] = set()
        for ev_type, comp in pending_map:
            if ev_type in allowed_resolve_types and (ev_type, comp) not in active_pairs:
                resolve_pending_agent_events(
                    context.conn,
                    agent_key=self.agent_key,
                    event_types=(ev_type,),
                    target_name=comp,
                )
                resolved_targets.add((ev_type, comp))

        # 2) Resolver componentes fijos sanos explícitamente
        static_components: list[tuple[str, str, str]] = [
            ("inbox_aging", "inbox_backlog_aging", "inbox"),
            ("inbox_aging", "inbox_p0_unreviewed", "inbox_p0"),
            ("notification_queue", "notification_queue_stuck", "telegram_queue"),
            ("runtime_dir", "runtime_dir_bloat", "runtime_dir"),
            ("repo_tree", "repo_tree_dirty", "repo_tree"),
        ]
        for chk_name, ev_type, comp in static_components:
            if chk_name in succeeded_checks and (ev_type, comp) not in active_pairs and (ev_type, comp) not in resolved_targets:
                resolve_pending_agent_events(
                    context.conn,
                    agent_key=self.agent_key,
                    event_types=(ev_type,),
                    target_name=comp,
                )

        inbox_meta = check_metrics.get("inbox_aging") if isinstance(check_metrics.get("inbox_aging"), dict) else {}
        flapping_meta = check_metrics.get("flapping") if isinstance(check_metrics.get("flapping"), dict) else {}
        daily_sent = self._emit_daily_report_if_due(context, now, all_findings, inbox_meta, flapping_meta)

        has_severe = any(f["severity"] in ("error", "critical_p0") for f in all_findings) or failed_checks > 0
        services_meta = check_metrics.get("services") if isinstance(check_metrics.get("services"), dict) else {}

        return AgentRunResult(
            status="partial" if has_severe else "success",
            items_processed=checks_total,
            items_succeeded=checks_total - failed_checks,
            items_failed=failed_checks,
            metrics={
                "findings_count": len(all_findings),
                "daily_report_emitted": daily_sent,
                "pm2_restarts": services_meta.get("pm2_restarts", {}),
                "checks": check_metrics,
            },
        )
