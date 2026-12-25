"""Agente 7 (base Fase 2): Vigía (watchdog_maintainer en modo observabilidad 0 tokens)."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import requests

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, record_agent_event, resolve_pending_agent_events
from logic.ssrf import is_safe_public_url, safe_http_head


MADRID_TZ = ZoneInfo("Europe/Madrid")


class WatchdogAgent(BaseAgentRunner):
    """Monitoriza salud web, BD, Redis, túnel público, disco NVMe, backups R2 y SEO."""

    agent_key = "watchdog_maintainer"
    lock_ttl_seconds = 300
    default_max_runs_per_day = 120  # Cada 15 min = 96/día + manuales

    def _check_local_web(self, retries: int = 2, retry_delay: float = 4.0) -> dict[str, Any]:
        health_url = os.getenv("LOCAL_HEALTH_URL", "http://127.0.0.1:3000/api/health")
        deep_url = os.getenv("LOCAL_DEEP_HEALTH_URL", "http://127.0.0.1:3000/api/health/deep")
        secret = os.getenv("HEALTH_CHECK_SECRET") or os.getenv("CRON_SECRET") or ""

        local_ok = False
        last_local_err: str | None = None
        for attempt in range(max(1, retries)):
            try:
                r = requests.get(health_url, timeout=5)
                if r.status_code == 200:
                    local_ok = True
                    break
                last_local_err = f"http_{r.status_code}"
            except Exception as exc:
                last_local_err = str(exc)[:150]
            if attempt + 1 < retries:
                time.sleep(retry_delay)

        if not local_ok:
            return {"local_ok": False, "error": last_local_err or "health_unreachable"}

        deep_status = "unknown"
        db_latency_ms = None
        active_jobs = None
        deep_checks: dict[str, Any] = {}
        deep_http_code: int | None = None
        if secret:
            for attempt in range(max(1, retries)):
                try:
                    dr = requests.get(deep_url, headers={"x-health-secret": secret}, timeout=8)
                    deep_http_code = dr.status_code
                    payload = dr.json() if dr.content else {}
                    deep_status = str(payload.get("status") or f"http_{dr.status_code}")
                    db_latency_ms = payload.get("db_latency_ms")
                    active_jobs = payload.get("active_jobs")
                    deep_checks = {
                        k: payload.get(k)
                        for k in (
                            "redis_ok",
                            "stripe_config_ok",
                            "b2b_tax_config_ok",
                            "legal_config_ok",
                            "freshness_hours",
                        )
                        if k in payload
                    }
                    if deep_http_code < 500 or deep_status == "degraded":
                        break
                except Exception as exc:
                    deep_status = f"error:{str(exc)[:80]}"
                if attempt + 1 < retries:
                    time.sleep(retry_delay)
        elif os.getenv("NODE_ENV", "").strip().lower() == "production":
            deep_status = "missing_secret"

        return {
            "local_ok": local_ok,
            "deep_status": deep_status,
            "deep_http_code": deep_http_code,
            "db_latency_ms": db_latency_ms,
            "active_jobs": active_jobs,
            "deep_checks": deep_checks,
        }

    def _check_public_url(self, retries: int = 2, retry_delay: float = 4.0) -> tuple[bool, int | str]:
        public_url = os.getenv("PUBLIC_HEALTH_URL", "https://portalempleoit.com/api/health")
        last_detail: int | str = "unreachable"
        for attempt in range(max(1, retries)):
            try:
                r = requests.get(public_url, timeout=10)
                if r.status_code == 200:
                    return True, 200
                last_detail = r.status_code
            except Exception as exc:
                last_detail = str(exc)[:120]
            if attempt + 1 < retries:
                time.sleep(retry_delay)
        return False, last_detail

    def _check_redis(self) -> bool:
        try:
            redis_url = os.getenv("REDIS_URL", "").strip()
            if not redis_url:
                fe_env = Path(__file__).resolve().parents[2] / "frontend" / ".env.local"
                if fe_env.is_file() and os.access(fe_env, os.R_OK):
                    for line in fe_env.read_text(encoding="utf-8", errors="ignore").splitlines():
                        if line.startswith("REDIS_URL="):
                            redis_url = line.split("=", 1)[1].strip().strip("'\"")
                            break

            host = os.getenv("REDIS_HOST", "127.0.0.1")
            port = int(os.getenv("REDIS_PORT", "6379"))
            password = os.getenv("REDIS_PASSWORD", "").strip()

            # Preferir redis-py (soporta rediss://, ACL user:pass y RESP3, R3-M08-029)
            try:
                import redis as _redis_mod

                if redis_url:
                    client = _redis_mod.Redis.from_url(redis_url, socket_timeout=2.0, socket_connect_timeout=2.0)
                else:
                    client = _redis_mod.Redis(
                        host=host,
                        port=port,
                        password=(password or None),
                        socket_timeout=2.0,
                        socket_connect_timeout=2.0,
                    )
                try:
                    return bool(client.ping())
                finally:
                    try:
                        client.close()
                    except Exception:
                        pass
            except ImportError:
                pass

            import socket
            from urllib.parse import urlparse

            if redis_url:
                parsed = urlparse(redis_url)
                if parsed.hostname:
                    host = parsed.hostname
                if parsed.port:
                    port = parsed.port
                if parsed.password and not password:
                    password = parsed.password

            with socket.create_connection((host, port), timeout=2) as sock:
                if password:
                    pw_bytes = password.encode("utf-8")
                    auth_cmd = b"*2\r\n$4\r\nAUTH\r\n$" + str(len(pw_bytes)).encode("ascii") + b"\r\n" + pw_bytes + b"\r\n"
                    sock.sendall(auth_cmd)
                    auth_resp = sock.recv(64)
                    if not auth_resp.startswith(b"+OK"):
                        return False
                sock.sendall(b"PING\r\n")
                resp = sock.recv(32)
                return b"PONG" in resp
        except Exception:
            return False

    def _check_disk(self) -> dict[str, Any]:
        usage = shutil.disk_usage("/")
        used_pct = round((usage.used / usage.total) * 100, 1) if usage.total else 0.0
        free_gb = round(usage.free / (1024**3), 2)
        return {"used_pct": used_pct, "free_gb": free_gb}

    def _check_backups(self) -> dict[str, Any]:
        backup_dir = Path(os.getenv("BACKUP_DIR", "/var/backups/proyecto_empleo/mysql"))
        rclone_cfg = Path(os.getenv("RCLONE_CONFIG", "/etc/proyecto_empleo/rclone.conf"))
        remote_dest = os.getenv("BACKUP_REMOTE_DEST", "r2:portal-empleo-backups/mysql").strip()

        local_ok = False
        latest_local = None
        cutoff = time.time() - (26 * 3600)

        if backup_dir.is_dir() and os.access(backup_dir, os.R_OK | os.X_OK):
            try:
                age_files = sorted(
                    list(backup_dir.glob("*.sql.gz.age")) + list(backup_dir.glob("*.sql.gz.gpg")),
                    key=lambda p: p.stat().st_mtime,
                    reverse=True,
                )
                if age_files:
                    latest_local = age_files[0].name
                    local_ok = age_files[0].stat().st_mtime >= cutoff
            except PermissionError:
                pass

        r2_ok = None
        status_file = Path(os.getenv("BACKUP_STATUS_FILE", "/var/lib/portal_empleo/backup_status.json"))
        if status_file.is_file():
            try:
                st_data = json.loads(status_file.read_text(encoding="utf-8"))
                ts_epoch = float(st_data.get("ts_epoch") or 0)
                st_file = str(st_data.get("file") or "")
                if ts_epoch >= cutoff:
                    if not local_ok and st_file.endswith((".age", ".gpg")):
                        local_ok = True
                        latest_local = latest_local or st_file
                    if st_data.get("r2_synced") is True:
                        r2_ok = True
                else:
                    r2_ok = False
            except Exception:
                pass

        if r2_ok is None and rclone_cfg.is_file() and os.access(rclone_cfg, os.R_OK) and remote_dest:
            try:
                proc = subprocess.run(
                    ["rclone", "lsf", "--config", str(rclone_cfg), "--max-age", "26h", remote_dest],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if proc.returncode == 0:
                    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip().endswith((".age", ".gpg"))]
                    r2_ok = len(lines) > 0
                else:
                    r2_ok = False
            except Exception:
                r2_ok = False

        return {"local_age_ok": local_ok, "latest_local": latest_local, "r2_26h_ok": r2_ok}

    def execute(self, context: AgentContext) -> AgentRunResult:
        db_url = build_agent_database_url()
        if db_url:
            os.environ["DATABASE_URL"] = db_url

        checks_done = 0
        checks_failed = 0

        web_info = self._check_local_web()
        checks_done += 1

        public_ok, public_detail = self._check_public_url()
        checks_done += 1

        redis_ok = self._check_redis()
        checks_done += 1

        disk_info = self._check_disk()
        checks_done += 1

        backup_info = self._check_backups()
        checks_done += 1

        # P0: Caída web local, pública o /api/health/deep en error real (distinguir 'degraded' de caída P0)
        deep_status_val = str(web_info.get("deep_status") or "")
        deep_code = web_info.get("deep_http_code")
        deep_failed = (
            deep_status_val == "error"
            or deep_status_val.startswith("error:")
            or deep_status_val == "missing_secret"
            or (isinstance(deep_code, int) and deep_code >= 500 and deep_status_val != "degraded")
        )
        if not web_info.get("local_ok") or not public_ok or deep_failed:
            checks_failed += 1
            if web_info.get("local_ok") and not public_ok and not deep_failed:
                p0_cause = "cloudflare_tunnel_or_edge"
                p0_title = "CAÍDA TUNNEL P0: web local OK pero portalempleoit.com inaccesible (cloudflared)"
                p0_runbook = "Comprobar `sudo systemctl status cloudflared` y logs del túnel; Next.js local responde OK."
            elif not web_info.get("local_ok"):
                p0_cause = "local_nextjs_or_nginx_down"
                p0_title = "CAÍDA P0: Next.js/Nginx local no responde en ecosierraserver"
                p0_runbook = "Comprobar `pm2 status` y `sudo systemctl status portal-web nginx`."
            else:
                p0_cause = "deep_health_failed"
                p0_title = "CAÍDA P0: /api/health/deep fallando (MySQL o checks críticos)"
                p0_runbook = "Comprobar `sudo systemctl status mysql` y respuesta de `/api/health/deep`."
            ev_id = record_agent_event(
                context.conn,
                self.agent_key,
                "critical_p0",
                "portal_outage_p0",
                p0_title,
                details={
                    "web": web_info,
                    "public_ok": public_ok,
                    "public_detail": public_detail,
                    "cause": p0_cause,
                    "runbook_hint": p0_runbook,
                },
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="immediate",
            )
            self._maybe_direct_p0_notify(context.conn, ev_id, p0_title, p0_runbook)
        elif deep_status_val == "degraded":
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("portal_outage_p0",),
            )
            checks_failed += 1
            deep_checks = web_info.get("deep_checks") or {}
            failed_flags = [
                k for k in ("redis_ok", "stripe_config_ok", "b2b_tax_config_ok", "legal_config_ok")
                if deep_checks.get(k) is False
            ]
            if isinstance(deep_checks.get("freshness_hours"), (int, float)) and deep_checks["freshness_hours"] > 48:
                failed_flags.append(f"freshness_hours={deep_checks['freshness_hours']}")
            flags_label = ", ".join(failed_flags) if failed_flags else "revisar /api/health/deep"
            record_agent_event(
                context.conn,
                self.agent_key,
                "warn",
                "portal_health_degraded",
                f"Salud degradada en /api/health/deep ({flags_label})",
                details={"web": web_info, "failed_flags": failed_flags},
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="queued_window",
            )
        else:
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("portal_outage_p0", "portal_health_degraded"),
            )

        if not redis_ok:
            checks_failed += 1
            record_agent_event(
                context.conn,
                self.agent_key,
                "warn",
                "redis_unreachable",
                "Redis (127.0.0.1:6379) no responde a PING",
                details={"component": "redis"},
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="queued_window",
            )
        else:
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("redis_unreachable",),
            )

        if disk_info["used_pct"] >= 92.0:
            checks_failed += 1
            disk_title = f"Disco raíz al {disk_info['used_pct']}% ({disk_info['free_gb']} GB libres)"
            ev_id = record_agent_event(
                context.conn,
                self.agent_key,
                "critical_p0",
                "disk_critical",
                disk_title,
                details=disk_info,
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="immediate",
            )
            self._maybe_direct_p0_notify(context.conn, ev_id, disk_title, "Revisar espacio en /var/log y /var/backups.")
        else:
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("disk_critical",),
            )
            if disk_info["used_pct"] >= 80.0:
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "disk_warning",
                    f"Disco raíz al {disk_info['used_pct']}% ({disk_info['free_gb']} GB libres)",
                    details=disk_info,
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        # Chequeo de backups R2/local solo alerta en horario diurno o fallo explícito
        if backup_info["local_age_ok"] is False or backup_info["r2_26h_ok"] is False:
            checks_failed += 1
            record_agent_event(
                context.conn,
                self.agent_key,
                "error",
                "backup_missing_26h",
                "Falta backup MySQL cifrado reciente (<26h) en local o Cloudflare R2",
                details=backup_info,
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="queued_window",
            )
        else:
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("backup_missing_26h",),
            )

        # Auditoría diaria SEO/schemas (06:30 o disparo manual)
        seo_audit_ran = False
        now_madrid = datetime.now(MADRID_TZ)
        if context.trigger_type in ("manual_admin", "manual_telegram") or (now_madrid.hour == 6 and 25 <= now_madrid.minute <= 45):
            try:
                import monitor_search_console

                seo_res = monitor_search_console.monitor_gsc_and_indexation(notify_telegram=False)
                seo_audit_ran = True
                seo_warns = int((seo_res or {}).get("warn_count") or 0)
                seo_errs = int((seo_res or {}).get("error_count") or 0)
                if seo_warns > 0 or seo_errs > 0:
                    checks_failed += seo_errs
                    record_agent_event(
                        context.conn,
                        self.agent_key,
                        "error" if seo_errs > 0 else "warn",
                        "seo_monitor_warnings",
                        f"Monitor SEO: {seo_warns} advertencias y {seo_errs} errores en schemas/sitemaps",
                        details=seo_res if isinstance(seo_res, dict) else {},
                        run_id=context.run_id,
                        telegram_delivery="queued_window",
                    )
                else:
                    resolve_pending_agent_events(
                        context.conn,
                        agent_key=self.agent_key,
                        event_types=("seo_monitor_warnings", "seo_monitor_failed"),
                        include_telegram_notified=True,
                    )
            except Exception as seo_exc:
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "seo_monitor_failed",
                    f"Fallo en monitor_search_console: {str(seo_exc)[:140]}",
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        # M03-049: Auditoría semanal SSRF-safe de URLs de afiliados (domingos 07:00-07:25 Madrid o manual)
        affiliate_audit_ran = False
        if context.trigger_type in ("manual_admin", "manual_telegram") or (
            now_madrid.weekday() == 6 and now_madrid.hour == 7 and 0 <= now_madrid.minute <= 25
        ):
            try:
                affiliate_audit_ran = True
                broken_affiliates = self._check_affiliate_links()
                if broken_affiliates:
                    record_agent_event(
                        context.conn,
                        self.agent_key,
                        "warn",
                        "broken_affiliate_links",
                        f"Detectados {len(broken_affiliates)} enlaces de afiliado rotos (404/410)",
                        details={"broken": broken_affiliates[:15]},
                        run_id=context.run_id,
                        telegram_delivery="queued_window",
                    )
                else:
                    resolve_pending_agent_events(
                        context.conn,
                        agent_key=self.agent_key,
                        event_types=("broken_affiliate_links",),
                        include_telegram_notified=True,
                    )
            except Exception as aff_exc:
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "affiliate_audit_failed",
                    f"Fallo comprobando enlaces de afiliados: {str(aff_exc)[:140]}",
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        # Mantenimiento: solo observación y aviso por defecto (sin parches/PRs automáticos).
        # Únicamente ejecuta Modo B/A si es dry-run manual o AUTO_MAINTENANCE_ENABLED=true.
        maintenance_summary: dict[str, Any] = {"mode": "report_only"}
        auto_maint = os.getenv("AUTO_MAINTENANCE_ENABLED", "false").lower() == "true"
        if context.trigger_type == "autofix_dryrun" or auto_maint:
            try:
                from agents.maintainer import run_maintenance_cycle

                maintenance_summary = run_maintenance_cycle(
                    context.conn,
                    trigger_type=context.trigger_type,
                    source_filter=context.source_filter,
                )
            except Exception as maint_exc:
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "maintainer_cycle_error",
                    f"Error en ciclo Modo B/A: {str(maint_exc)[:140]}",
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )
        else:
            try:
                from agents.maintainer import detect_failing_scrapers

                failing = detect_failing_scrapers(context.conn)
                failing_sources = {s for s, _ in failing}
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT DISTINCT JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.source'))
                        FROM agent_events
                        WHERE agent_key = %s
                          AND event_type = 'scraper_failing_2x'
                          AND ((requires_human_review = 1 AND review_status = 'pending') OR telegram_message_id IS NOT NULL)
                        """,
                        (self.agent_key,),
                    )
                    prev_rows = cur.fetchall() or []
                for row in prev_rows:
                    src_name = str(row[0] or "").strip() if row else ""
                    if src_name and src_name not in failing_sources:
                        resolve_pending_agent_events(
                            context.conn,
                            agent_key=self.agent_key,
                            event_types=("scraper_failing_2x",),
                            target_name=src_name,
                            include_telegram_notified=True,
                        )
                for source_name, reason in failing:
                    record_agent_event(
                        context.conn,
                        self.agent_key,
                        "error",
                        "scraper_failing_2x",
                        f"Scraper {source_name} falló 2 veces seguidas ({reason[:100]})",
                        details={"source": source_name, "reason": reason},
                        run_id=context.run_id,
                        requires_human_review=True,
                        telegram_delivery="queued_window",
                    )
                maintenance_summary["failing_scrapers"] = [s for s, _ in failing]
            except Exception as detect_exc:
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "maintainer_detect_error",
                    f"Error comprobando scrapers: {str(detect_exc)[:140]}",
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        return AgentRunResult(
            status="success" if checks_failed == 0 else "partial",
            items_processed=checks_done,
            items_succeeded=checks_done - checks_failed,
            items_failed=checks_failed,
            metrics={
                "web": web_info,
                "public_ok": public_ok,
                "public_detail": public_detail,
                "redis_ok": redis_ok,
                "disk": disk_info,
                "backups": backup_info,
                "seo_audit_ran": seo_audit_ran,
                "affiliate_audit_ran": affiliate_audit_ran,
                "maintenance": maintenance_summary,
            },
        )

    def _maybe_direct_p0_notify(self, conn: Any, ev_id: Any, title: str, runbook_hint: str) -> None:
        """Fail-safe R3-M08-003: envía alerta P0 directa si messenger está pausado o bloqueado >60s."""
        if not ev_id:
            return
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT status, TIMESTAMPDIFF(SECOND, last_started_at, NOW())
                    FROM agent_registry
                    WHERE agent_key = 'messenger'
                    LIMIT 1
                    """
                )
                row = cur.fetchone()
            if not row:
                return
            m_status = str(row[0] or "").lower()
            running_sec = int(row[1] or 0) if row[1] is not None else 0
            messenger_blocked = (m_status == "paused") or (m_status == "running" and running_sec > 60)
            if not messenger_blocked:
                return

            import html
            from logic.telegram_admin import notify_telegram_topic

            msg = (
                f"🚨 <b>ALERTA P0 DIRECTA [{html.escape(self.agent_key)}]</b>\n"
                f"{html.escape(str(title))}\n"
                f"<i>{html.escape(str(runbook_hint))}</i>"
            )
            sent = notify_telegram_topic("security", msg)
            if sent:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE agent_events SET telegram_delivery = 'sent_immediate', telegram_sent_at = NOW() WHERE id = %s",
                        (ev_id,),
                    )
        except Exception:
            pass

    def _check_affiliate_links(self, *, time_budget_sec: float = 40.0) -> list[dict[str, Any]]:
        """Verifica con safe_http_head las URLs estáticas de afiliados en frontend/lib/affiliates.ts (acotado <=40s)."""
        from concurrent.futures import ThreadPoolExecutor, as_completed

        affiliates_path = Path(__file__).resolve().parents[2] / "frontend" / "lib" / "affiliates.ts"
        if not affiliates_path.exists():
            return []
        raw_text = affiliates_path.read_text(encoding="utf-8", errors="ignore")
        urls = sorted(
            u.rstrip(",);.]")
            for u in set(re.findall(r"https://[^\s'\"`]+", raw_text))
            if "${" not in u
        )[:40]
        safe_urls = [u for u in urls if is_safe_public_url(u)]
        if not safe_urls:
            return []

        def _probe(url: str) -> dict[str, Any] | None:
            try:
                resp = safe_http_head(url, timeout=3.5)
                if resp.status_code in (404, 410):
                    return {"url": url, "status": resp.status_code}
            except Exception:
                return None
            return None

        broken: list[dict[str, Any]] = []
        pool = ThreadPoolExecutor(max_workers=3)
        timed_out = False
        try:
            futs = [pool.submit(_probe, u) for u in safe_urls]
            try:
                for fut in as_completed(futs, timeout=time_budget_sec):
                    item = fut.result()
                    if item is not None:
                        broken.append(item)
            except TimeoutError:
                timed_out = True
                for f in futs:
                    if not f.done():
                        f.cancel()
        finally:
            pool.shutdown(wait=not timed_out, cancel_futures=timed_out)
        return broken
