"""Diagnóstico bajo demanda (solo lectura) para revisar errores y salud del servidor.

Uso:
    python -m agents.server_doctor --since 60m --format md|json

Códigos de salida:
    0 -> Todo sano (solo info o sin incidencias)
    1 -> Avisos (warn), sin errores críticos
    2 -> Errores o fallos críticos (error / critical_p0)
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Optional
from zoneinfo import ZoneInfo

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.db import build_agent_database_url, get_agents_db_connection, load_agent_environment
from agents.error_sentinel import (
    check_app_logs,
    check_journal_errors,
    check_mysql_health,
    check_nginx_5xx_rate,
    check_nginx_error_log,
    check_oom_kills,
    check_route_smoke,
    check_system_resources,
    redact_log_text,
)
from agents.maint_inspector import check_llm_budgets, check_services
from agents.watchdog import WatchdogAgent
from logic.runtime_paths import get_runtime_dir


MADRID_TZ = ZoneInfo("Europe/Madrid")
_SINCE_RE = re.compile(r"^(\d+)\s*([mhd])$", re.IGNORECASE)

RUNBOOK_REF = "docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md"

_RUNBOOK_HINTS: dict[str, str] = {
    "portal_outage_p0": f"Revisar sección '1. Caída de la Web / Next.js / Cloudflared' en {RUNBOOK_REF}",
    "portal_health_degraded": f"Revisar /api/health/deep y variables/Redis en {RUNBOOK_REF}",
    "route_smoke_failed": f"Comprobar Next.js local y logs de Nginx/portal-web ({RUNBOOK_REF})",
    "systemd_unit_failed": f"Ejecutar `systemctl status <unidad>` y `journalctl -u <unidad> -n 80` ({RUNBOOK_REF})",
    "pm2_process_down": f"Ejecutar `pm2 status` y `pm2 logs portal-trabajo --lines 80` ({RUNBOOK_REF})",
    "pm2_restart_loop": f"Revisar crash loop en PM2 y memoria disponible ({RUNBOOK_REF})",
    "oom_kill_detected": f"Inspeccionar procesos con más RSS (`ps aux --sort=-%mem | head`) y swap ({RUNBOOK_REF})",
    "memory_pressure": f"Revisar consumo de RAM de Next.js, MySQL y agentes ({RUNBOOK_REF})",
    "swap_pressure": f"Revisar procesos paginando en swap (`vmstat 1 5`) ({RUNBOOK_REF})",
    "disk_critical": f"Revisar sección '3. Disco lleno / Crecimiento de logs' en {RUNBOOK_REF}",
    "disk_warning": f"Revisar `du -xhd1 /var/log /var/lib/portal_empleo /var/backups` ({RUNBOOK_REF})",
    "mysql_unreachable": f"Revisar sección '2. Caída de MySQL 8' en {RUNBOOK_REF}",
    "mysql_connections_high": f"Revisar `SHOW PROCESSLIST` y conexiones abiertas de Next.js/agentes ({RUNBOOK_REF})",
    "redis_unreachable": f"Comprobar `systemctl status redis-server` y `REDIS_URL` ({RUNBOOK_REF})",
    "backup_missing_26h": f"Revisar sección '4. Fallo de Backup / Restauración R2' en {RUNBOOK_REF}",
    "app_error_spike": "Revisar las huellas de error más repetidas y la traza en PM2 / portal_empleo/*.log",
    "nginx_upstream_errors": "Comprobar timeouts/sockets entre Nginx y 127.0.0.1:3000",
    "http_5xx_rate_high": "Inspeccionar rutas 5xx recientes en Nginx access.log y error.log",
    "journal_errors": "Inspeccionar `journalctl -u <unidad> -p err -n 50`",
    "llm_router_degraded": "Revisar claves/cuotas de FreeLLMRouter y estado disabled_providers en runtime",
    "metrics_rollup_stale": "Ejecutar `python backend/build_seo_metrics.py` para refrescar seo_category_metrics",
}


def _parse_since_seconds(since: str) -> float:
    m = _SINCE_RE.match((since or "60m").strip())
    if not m:
        return 3600.0
    val = int(m.group(1))
    unit = m.group(2).lower()
    if unit == "m":
        return float(val * 60)
    if unit == "h":
        return float(val * 3600)
    if unit == "d":
        return float(val * 86400)
    return 3600.0


def _collect_llm_and_metrics_health(conn: Any, now: datetime) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Evalúa salud de FreeLLMRouter (presupuestos + proveedores deshabilitados/cooldowns) y frescura de metrics_rollup (M08-038)."""
    findings: list[dict[str, Any]] = []
    meta: dict[str, Any] = {
        "disabled_providers": [],
        "cooldown_providers": [],
        "budget_findings": 0,
        "seo_metrics_age_hours": None,
    }

    disabled_file = Path(get_runtime_dir("llm")) / "disabled_providers.json"
    if not disabled_file.is_file():
        disabled_file = Path(get_runtime_dir("forensics")) / "disabled_providers.json"
    if disabled_file.is_file():
        try:
            raw = json.loads(disabled_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                active_disabled = [k for k, v in raw.items() if isinstance(v, dict) and float(v.get("until_ts") or 0) > now.timestamp()]
                meta["disabled_providers"] = active_disabled
                if active_disabled:
                    findings.append({
                        "event_type": "llm_router_degraded",
                        "severity": "warn",
                        "component": "llm_router",
                        "title": f"Proveedores LLM deshabilitados temporalmente: {', '.join(active_disabled)}",
                        "details": {"disabled_providers": active_disabled},
                    })
        except Exception:
            pass

    # R3-M08-027: incluir cooldowns activos en cooldowns.json
    cooldowns_file = Path(get_runtime_dir("llm")) / "cooldowns.json"
    if cooldowns_file.is_file():
        try:
            raw_cd = json.loads(cooldowns_file.read_text(encoding="utf-8"))
            if isinstance(raw_cd, dict):
                active_cd = sorted(
                    k for k, v in raw_cd.items() if isinstance(v, dict) and float(v.get("until_ts") or 0) > now.timestamp()
                )
                meta["cooldown_providers"] = active_cd
                if active_cd:
                    findings.append({
                        "event_type": "llm_router_degraded",
                        "severity": "info",
                        "component": "llm_router:cooldown",
                        "title": f"Proveedores LLM en cooldown: {', '.join(active_cd)}",
                        "details": {"cooldown_providers": active_cd},
                    })
        except Exception:
            pass

    if conn is not None:
        try:
            b_findings, _b_meta = check_llm_budgets(conn)
            meta["budget_findings"] = len(b_findings)
            for bf in b_findings:
                findings.append({
                    "event_type": "llm_router_degraded",
                    "severity": str(bf.get("severity") or "warn"),
                    "component": str(bf.get("component") or "llm_budget"),
                    "title": str(bf.get("title") or "Cuota LLM cerca del límite"),
                    "details": dict(bf.get("details") or {}),
                })
        except Exception:
            pass

        try:
            with conn.cursor() as cur:
                cur.execute("SELECT TIMESTAMPDIFF(HOUR, MAX(updated_at), NOW()), COUNT(*) FROM seo_category_metrics")
                row = cur.fetchone()
            age_h = int(row[0]) if row and row[0] is not None else None
            total_rows = int(row[1] or 0) if row and len(row) > 1 else 0
            meta["seo_metrics_age_hours"] = age_h
            meta["seo_metrics_rows"] = total_rows
            is_stale = age_h is not None and age_h > 36
            if total_rows == 0 and not is_stale:
                with conn.cursor() as cur2:
                    cur2.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE")
                    jobs_row = cur2.fetchone()
                active_jobs = int(jobs_row[0] or 0) if jobs_row else 0
                is_stale = active_jobs > 0
            if is_stale:
                findings.append({
                    "event_type": "metrics_rollup_stale",
                    "severity": "warn",
                    "component": "seo_category_metrics",
                    "title": f"Rollup de métricas pSEO desactualizado ({age_h}h, filas={total_rows})",
                    "details": {"age_hours": age_h, "rows": total_rows},
                })
        except Exception:
            pass

    return findings, meta


def parse_since_to_journal(since: str) -> str:
    """Convierte '60m', '2h', '1d' a un argumento válido para journalctl --since."""
    raw = (since or "60m").strip()
    m = _SINCE_RE.match(raw)
    if not m:
        return "60 min ago"
    val = max(1, min(int(m.group(1)), 10080))
    unit = m.group(2).lower()
    if unit == "m":
        return f"{val} min ago"
    if unit == "h":
        return f"{val} hours ago"
    return f"{val} days ago"


def _area_status(findings: list[dict[str, Any]]) -> str:
    sevs = {str(f.get("severity") or "info") for f in findings}
    if "critical_p0" in sevs or "error" in sevs:
        return "red"
    if "warn" in sevs:
        return "yellow"
    return "green"


def _badge(status: str) -> str:
    if status == "red":
        return "🔴 CRÍTICO/ERROR"
    if status == "yellow":
        return "🟡 AVISO"
    return "🟢 OK"


def _safe_connect_readonly():
    try:
        load_agent_environment()
        conn = get_agents_db_connection(autocommit=True)
        return conn, None
    except Exception as exc:
        return None, redact_log_text(str(exc))[:180]


def _collect_agent_queue_summary(conn: Any) -> dict[str, Any]:
    if conn is None:
        return {"available": False}
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT agent_key, status, consecutive_failures FROM agent_registry WHERE is_enabled = 1 AND status IN ('error', 'paused')"
            )
            unhealthy = [
                {"agent_key": str(r[0]), "status": str(r[1]), "consecutive_failures": int(r[2] or 0)}
                for r in (cur.fetchall() or [])
            ]
            cur.execute(
                "SELECT COUNT(*) FROM agent_events WHERE requires_human_review = 1 AND review_status = 'pending'"
            )
            pending_row = cur.fetchone()
        return {
            "available": True,
            "unhealthy_agents": unhealthy,
            "pending_events": int(pending_row[0] or 0) if pending_row else 0,
        }
    except Exception as exc:
        return {"available": False, "error": redact_log_text(str(exc))[:140]}


def run_diagnosis(*, since: str = "60m") -> dict[str, Any]:
    """Ejecuta todas las comprobaciones en modo estrictamente de solo lectura."""
    import os

    journal_since = parse_since_to_journal(since)
    now = datetime.now(MADRID_TZ)
    areas: dict[str, dict[str, Any]] = {}
    all_findings: list[dict[str, Any]] = []

    conn, db_err = _safe_connect_readonly()
    try:
        if db_err is None:
            db_url = build_agent_database_url()
            if db_url:
                os.environ.setdefault("DATABASE_URL", db_url)

        wd = WatchdogAgent()

        # 1. Web y Túnel
        web_findings: list[dict[str, Any]] = []
        web_info = wd._check_local_web(retries=1, retry_delay=0.0)
        public_ok, public_detail = wd._check_public_url(retries=1, retry_delay=0.0)
        deep_status = str(web_info.get("deep_status") or "")
        deep_code = web_info.get("deep_http_code")
        deep_failed = (
            deep_status == "error"
            or deep_status.startswith("error:")
            or deep_status == "missing_secret"
            or (isinstance(deep_code, int) and deep_code >= 500 and deep_status != "degraded")
        )
        if not web_info.get("local_ok") or not public_ok or deep_failed:
            web_findings.append(
                {
                    "event_type": "portal_outage_p0",
                    "severity": "critical_p0",
                    "component": "web:outage",
                    "title": f"Web/Túnel inaccesible (local={web_info.get('local_ok')}, public={public_ok}/{public_detail}, deep={deep_status})",
                    "details": {"web": web_info, "public_ok": public_ok, "public_detail": public_detail},
                }
            )
        elif deep_status == "degraded":
            web_findings.append(
                {
                    "event_type": "portal_health_degraded",
                    "severity": "warn",
                    "component": "web:degraded",
                    "title": "Endpoint /api/health/deep reporta estado degraded",
                    "details": {"web": web_info},
                }
            )
        areas["web_and_tunnel"] = {
            "label": "Web y Túnel",
            "status": _area_status(web_findings),
            "findings": web_findings,
            "meta": {"web": web_info, "public_ok": public_ok, "public_detail": public_detail},
        }
        all_findings.extend(web_findings)

        # 2. Rutas críticas
        route_findings, route_meta = check_route_smoke()
        areas["routes"] = {
            "label": "Rutas Críticas",
            "status": _area_status(route_findings),
            "findings": route_findings,
            "meta": route_meta,
        }
        all_findings.extend(route_findings)

        # 3. Servicios systemd / PM2 (R3-M08-009: pasar conn read-only para delta de reinicios PM2)
        svc_findings, svc_meta = check_services(conn)
        areas["services"] = {
            "label": "Servicios (systemd / PM2)",
            "status": _area_status(svc_findings),
            "findings": svc_findings,
            "meta": svc_meta,
        }
        all_findings.extend(svc_findings)

        # 4. Logs (App / Nginx / Journal / OOM) — read-only tail_only=True con filtro temporal --since (R3-M08-027)
        since_sec = _parse_since_seconds(since)
        app_f, app_m = check_app_logs(tail_only=True, since_seconds=since_sec, now=now)
        ngx_err_f, ngx_err_m = check_nginx_error_log(tail_only=True)
        ngx_5xx_f, ngx_5xx_m = check_nginx_5xx_rate(tail_only=True)
        jrn_f, jrn_m = check_journal_errors(since=journal_since)
        oom_f, oom_m = check_oom_kills(since=journal_since)
        log_findings = [*app_f, *ngx_err_f, *ngx_5xx_f, *jrn_f, *oom_f]
        areas["logs"] = {
            "label": f"Logs y Kernel (ventana {since})",
            "status": _area_status(log_findings),
            "findings": log_findings,
            "meta": {
                "app_logs": app_m,
                "nginx_error": ngx_err_m,
                "nginx_5xx": ngx_5xx_m,
                "journal": jrn_m,
                "oom": oom_m,
            },
        }
        all_findings.extend(log_findings)

        # 5. Recursos del sistema
        res_findings, res_meta = check_system_resources()
        areas["resources"] = {
            "label": "Recursos (RAM / Swap / Load / Inodos)",
            "status": _area_status(res_findings),
            "findings": res_findings,
            "meta": res_meta,
        }
        all_findings.extend(res_findings)

        # 6. MySQL y Redis
        db_findings: list[dict[str, Any]] = []
        mysql_meta: dict[str, Any] = {}
        if conn is None:
            db_findings.append(
                {
                    "event_type": "mysql_unreachable",
                    "severity": "error",
                    "component": "mysql:connection",
                    "title": f"No se pudo conectar a MySQL ({db_err or 'sin credenciales'})",
                    "details": {"error": db_err},
                }
            )
        else:
            try:
                mysql_f, mysql_meta = check_mysql_health(conn, prev_aborted=None)
                db_findings.extend(mysql_f)
            except Exception as exc:
                db_findings.append(
                    {
                        "event_type": "mysql_unreachable",
                        "severity": "error",
                        "component": "mysql:query",
                        "title": f"Error consultando estado MySQL: {redact_log_text(str(exc))[:120]}",
                        "details": {},
                    }
                )
        redis_ok = wd._check_redis()
        if not redis_ok:
            db_findings.append(
                {
                    "event_type": "redis_unreachable",
                    "severity": "warn",
                    "component": "redis",
                    "title": "Redis (127.0.0.1:6379) no responde a PING",
                    "details": {},
                }
            )
        agent_queue_meta = _collect_agent_queue_summary(conn)
        llm_metrics_findings, llm_metrics_meta = _collect_llm_and_metrics_health(conn, now)
        areas["databases"] = {
            "label": "MySQL y Redis",
            "status": _area_status(db_findings),
            "findings": db_findings,
            "meta": {"mysql": mysql_meta, "redis_ok": redis_ok, "agents": agent_queue_meta},
        }
        all_findings.extend(db_findings)

        areas["ai_and_metrics"] = {
            "label": "FreeLLMRouter y Rollups pSEO",
            "status": _area_status(llm_metrics_findings),
            "findings": llm_metrics_findings,
            "meta": llm_metrics_meta,
        }
        all_findings.extend(llm_metrics_findings)

        # 7. Disco y Backups
        storage_findings: list[dict[str, Any]] = []
        disk_info = wd._check_disk()
        backup_info = wd._check_backups()
        if disk_info.get("used_pct", 0) >= 92.0:
            storage_findings.append(
                {
                    "event_type": "disk_critical",
                    "severity": "critical_p0",
                    "component": "disk",
                    "title": f"Disco raíz crítico al {disk_info['used_pct']}% ({disk_info['free_gb']} GB libres)",
                    "details": disk_info,
                }
            )
        elif disk_info.get("used_pct", 0) >= 85.0:
            storage_findings.append(
                {
                    "event_type": "disk_warning",
                    "severity": "warn",
                    "component": "disk",
                    "title": f"Disco raíz alto al {disk_info['used_pct']}% ({disk_info['free_gb']} GB libres)",
                    "details": disk_info,
                }
            )
        if not backup_info.get("local_age_ok"):
            storage_findings.append(
                {
                    "event_type": "backup_missing_26h",
                    "severity": "warn",
                    "component": "backups:local",
                    "title": "Sin backup MySQL cifrado local en las últimas 26h",
                    "details": backup_info,
                }
            )
        areas["storage_backups"] = {
            "label": "Disco y Backups R2",
            "status": _area_status(storage_findings),
            "findings": storage_findings,
            "meta": {"disk": disk_info, "backups": backup_info},
        }
        all_findings.extend(storage_findings)

        # Top 10 huellas de error (app_logs + nginx_error + journal, ya redactadas)
        combined_fps: list[dict[str, Any]] = list(app_m.get("top_fingerprints") or [])
        for extra_meta in (ngx_err_m, jrn_m):
            if isinstance(extra_meta, dict) and isinstance(extra_meta.get("top_fingerprints"), list):
                combined_fps.extend(extra_meta["top_fingerprints"])
        combined_fps.sort(key=lambda x: int(x.get("count") or 0) if isinstance(x, dict) else 0, reverse=True)
        top_fingerprints = combined_fps[:10]

        # Acciones sugeridas únicas
        suggestions: list[str] = []
        seen_ev: set[str] = set()
        for f in all_findings:
            ev_t = str(f.get("event_type") or "")
            if ev_t in seen_ev:
                continue
            seen_ev.add(ev_t)
            hint = _RUNBOOK_HINTS.get(ev_t)
            if hint:
                suggestions.append(f"- `{ev_t}`: {hint}")

        overall = _area_status(all_findings)
        exit_code = 2 if overall == "red" else (1 if overall == "yellow" else 0)

        return {
            "generated_at": now.isoformat(),
            "since": since,
            "overall_status": overall,
            "exit_code": exit_code,
            "areas": areas,
            "findings_count": len(all_findings),
            "top_fingerprints": top_fingerprints,
            "suggested_actions": suggestions,
            "runbook": RUNBOOK_REF,
        }
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def format_telegram_summary(report: dict[str, Any]) -> str:
    """Formatea un resumen HTML seguro (sin PII ni secretos) para `/diagnostico` en Telegram Admin."""
    import html

    overall = str(report.get("overall_status") or "green")
    badge = _badge(overall)
    since = html.escape(str(report.get("since") or "60m"))
    total = int(report.get("findings_count") or 0)
    lines: list[str] = [
        f"🩺 <b>Diagnóstico del Servidor — {html.escape(badge)}</b>",
        f"Ventana: <code>{since}</code> · Hallazgos: <b>{total}</b>",
        "",
    ]
    areas = report.get("areas") or {}
    for area in areas.values():
        label = html.escape(str(area.get("label") or ""))
        a_badge = html.escape(_badge(str(area.get("status") or "green")))
        lines.append(f"• <b>{label}:</b> {a_badge}")
        for f in (area.get("findings") or [])[:3]:
            sev = html.escape(str(f.get("severity") or "info"))
            ev = html.escape(str(f.get("event_type") or ""))
            ttl = html.escape(redact_log_text(str(f.get("title") or ""))[:140])
            lines.append(f"  - [{sev}] <code>{ev}</code>: {ttl}")

    top_fps = list(report.get("top_fingerprints") or [])[:5]
    if top_fps:
        lines.extend(["", "<b>Top huellas (redactadas):</b>"])
        for item in top_fps:
            fp = html.escape(str(item.get("fingerprint") or "")[:32])
            cnt = int(item.get("count") or 0)
            sample = html.escape(redact_log_text(str(item.get("sample") or ""))[:100])
            lines.append(f"  - <code>{fp}</code> (×{cnt}): {sample}")

    out = "\n".join(lines)
    if len(out) > 3800:
        out = out[:3780] + "\n…"
    return out


def format_markdown(report: dict[str, Any]) -> str:
    lines: list[str] = [
        f"# Diagnóstico del Servidor — {_badge(report['overall_status'])}",
        f"- **Fecha (Europe/Madrid):** {report['generated_at']}",
        f"- **Ventana logs/journal:** `{report['since']}`",
        f"- **Hallazgos totales:** {report['findings_count']}",
        "",
        "## Semáforo por Área",
    ]
    for area in report["areas"].values():
        lines.append(f"- **{area['label']}:** {_badge(area['status'])}")
        for f in area["findings"]:
            lines.append(f"  - [{f['severity']}] `{f['event_type']}`: {f['title']}")

    top_fps = report.get("top_fingerprints") or []
    if top_fps:
        lines.extend(["", "## Top Huellas de Error (redactadas)"])
        for item in top_fps[:10]:
            srcs = ", ".join(item.get("sources") or [])
            lines.append(
                f"- `{item['fingerprint']}` (×{item['count']} en {srcs}): `{item.get('sample', '')}`"
            )

    suggestions = report.get("suggested_actions") or []
    if suggestions:
        lines.extend(["", "## Acciones Sugeridas", *suggestions])
    else:
        lines.extend(["", "## Acciones Sugeridas", f"- Sin incidencias activas. Runbook de referencia: `{report['runbook']}`."])

    return "\n".join(lines)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Diagnóstico solo-lectura de salud y errores del servidor")
    parser.add_argument("--since", default="60m", help="Ventana temporal para journal/logs (ej. 15m, 60m, 2h, 1d)")
    parser.add_argument("--format", choices=["md", "json"], default="md", help="Formato de salida")
    args = parser.parse_args(argv)

    report = run_diagnosis(since=args.since)
    if args.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
    else:
        print(format_markdown(report))
    return int(report["exit_code"])


if __name__ == "__main__":
    raise SystemExit(main())
