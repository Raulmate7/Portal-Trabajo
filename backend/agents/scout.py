"""Agente 1: Rastreo (scout) — 100 % Python determinista (0 tokens)."""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Callable

import requests

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, enqueue_agent_trigger, record_agent_event, resolve_pending_agent_events


BACKEND_DIR = Path(__file__).resolve().parents[1]


def trigger_internal_revalidate(paths: list[str] | None = None) -> bool:
    """Solicita revalidación ISR inmediata en localhost Next.js cuando está disponible."""
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if not cron_secret:
        return False
    local_url = os.getenv("INTERNAL_REVALIDATE_URL", "http://127.0.0.1:3000/api/internal/revalidate")
    payload = {"paths": paths or ["/", "/trabajos/informatica-tecnologia", "/sitemap.xml", "/sitemaps/jobs-today.xml"]}
    try:
        resp = requests.post(
            local_url,
            json=payload,
            headers={
                "Authorization": f"Bearer {cron_secret}",
                "x-cron-secret": cron_secret,
                "Content-Type": "application/json",
            },
            timeout=5,
        )
        return resp.status_code == 200
    except Exception:
        return False


class ScoutAgent(BaseAgentRunner):
    """Ejecuta fuentes de empleo aisladas con timeout, dedup, Indexing y revalidación ISR."""

    agent_key = "scout"
    lock_ttl_seconds = 900
    default_max_runs_per_day = 12

    def _run_tecnoempleo_bounded(self, env: dict[str, str], max_pages: int = 5, timeout_sec: int = 180) -> tuple[bool, str]:
        self._last_tecnoempleo_raw_count = 0
        self._last_tecnoempleo_tdm_blocked = False
        self._last_tecnoempleo_diag = ""
        scrapy_bin = str(BACKEND_DIR / "venv" / "bin" / "scrapy")
        if not os.path.exists(scrapy_bin):
            scrapy_bin = "scrapy"
        env_copy = dict(env)
        env_copy["TECNOEMPLEO_MAX_PAGES"] = str(max_pages)
        # Evita PermissionError en ProtectHome=read-only de systemd (Scrapy remote_control / tldextract)
        env_copy["HOME"] = "/tmp"
        env_copy["XDG_CACHE_HOME"] = "/tmp"
        env_copy["XDG_STATE_HOME"] = "/tmp"
        env_copy["TLDEXTRACT_CACHE"] = "/tmp/tldextract_cache"
        try:
            proc = subprocess.run(
                [
                    scrapy_bin,
                    "crawl",
                    "job_spider",
                    "-s",
                    f"CLOSESPIDER_TIMEOUT={max(60, timeout_sec - 30)}",
                    "-s",
                    "DOWNLOAD_TIMEOUT=15",
                    "-s",
                    "LOG_LEVEL=WARNING",
                ],
                cwd=str(BACKEND_DIR),
                env=env_copy,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
                check=False,
            )
            stdout_text = proc.stdout or ""
            stderr_text = proc.stderr or ""
            m_raw = re.search(r"TECNOEMPLEO_RAW_COUNT=(\d+)", stdout_text)
            if m_raw:
                self._last_tecnoempleo_raw_count = int(m_raw.group(1))
            if "TECNOEMPLEO_TDM_BLOCKED=1" in stdout_text:
                self._last_tecnoempleo_tdm_blocked = True
            m_http = re.search(r"TECNOEMPLEO_HTTP_STATUS=([^\s]+)", stdout_text)
            m_reason = re.search(r"TECNOEMPLEO_FINISH_REASON=([^\s]+)", stdout_text)
            diag_parts = []
            if m_http:
                diag_parts.append(f"http={m_http.group(1)}")
            if m_reason:
                diag_parts.append(f"reason={m_reason.group(1)}")
            if not m_raw and stderr_text.strip():
                diag_parts.append(f"stderr={stderr_text.strip()[-180:]}")
            self._last_tecnoempleo_diag = " ".join(diag_parts)[:240]
            if proc.returncode == 0:
                return True, "ok"
            return False, (stderr_text or stdout_text or f"exit {proc.returncode}")[-300:]
        except subprocess.TimeoutExpired:
            return False, f"timeout>{timeout_sec}s"
        except FileNotFoundError:
            return False, "scrapy_not_found"
        except Exception as exc:
            return False, str(exc)[:200]

    def _run_python_source(self, source_name: str, fn: Callable[[], list]) -> tuple[int, str | None]:
        import main as main_mod

        try:
            jobs = fn() or []
            before = len(jobs)
            if not jobs and source_name == "RemoteOK":
                # remoteok.py ya informa si el feed estuvo sano (0 para España) o falló
                return 0, None
            main_mod.save_jobs(jobs, source_name)
            return before, None
        except Exception as exc:
            return 0, str(exc)[:200]

    def execute(self, context: AgentContext) -> AgentRunResult:
        db_url = build_agent_database_url()
        if db_url:
            os.environ["DATABASE_URL"] = db_url
        os.environ.setdefault("SKIP_SYNC_TRANSLATION", "true")

        from scrapers.ats_boards import get_ats_board_jobs
        from scrapers.himalayas import get_himalayas_jobs
        from scrapers.jobfluent import get_jobfluent_jobs
        from scrapers.pythonorg import get_pythonorg_jobs
        from scrapers.remoteok import get_remoteok_jobs, pop_last_remoteok_report
        from scrapers.remotive import get_remotive_jobs
        from scrapers.wwr import get_wwr_jobs
        import scraper_infoempleo

        with context.conn.cursor() as cur:
            cur.execute("SELECT NOW(), (SELECT COUNT(*) FROM jobs WHERE is_active = TRUE)")
            start_row = cur.fetchone()
            run_started_at = start_row[0]
            active_before = int(start_row[1] or 0)

        source_map: dict[str, Callable[[], list]] = {
            "JobFluent": get_jobfluent_jobs,
            "RemoteOK": get_remoteok_jobs,
            "WeWorkRemotely": get_wwr_jobs,
            "Remotive": get_remotive_jobs,
            "Himalayas": get_himalayas_jobs,
            "Python.org": get_pythonorg_jobs,
            "ATS Boards": get_ats_board_jobs,
        }

        sources_ok: list[str] = []
        sources_failed: dict[str, str] = {}
        source_counts: dict[str, int] = {}
        source_statuses: dict[str, str] = {}
        source_raw_counts: dict[str, int] = {}
        source_durations_ms: dict[str, int] = {}
        fetched_total = 0

        filtered_items = [
            (name, fn)
            for name, fn in source_map.items()
            if not (context.source_filter and context.source_filter.lower() != name.lower())
        ]

        def _timed_python_source(item_name: str, item_fn: Callable[[], list]) -> tuple[str, int, str | None, int, dict | None]:
            t0 = time.monotonic()
            cnt, err_msg = self._run_python_source(item_name, item_fn)
            dur_ms = int((time.monotonic() - t0) * 1000)
            rep = pop_last_remoteok_report() if item_name == "RemoteOK" else None
            return item_name, cnt, err_msg, dur_ms, rep

        context.touch_lock()
        python_timeout_sec = max(1, int(context.config.get("python_sources_timeout_sec", 180)))
        pool = ThreadPoolExecutor(max_workers=min(3, max(1, len(filtered_items))))
        timed_out_pool = False
        try:
            future_to_name = {pool.submit(_timed_python_source, name, fn): name for name, fn in filtered_items}
            try:
                for fut in as_completed(future_to_name, timeout=python_timeout_sec):
                    name = future_to_name[fut]
                    try:
                        name, count, err, dur_ms, report = fut.result(timeout=5)
                    except Exception as fut_exc:
                        sources_failed[name] = str(fut_exc)[:200]
                        continue
                    source_durations_ms[name] = dur_ms
                    if name == "RemoteOK" and report:
                        source_raw_counts[name] = int(report.get("raw_count") or 0)
                        rep_status = str(report.get("status") or "")
                        if rep_status == "error" and not err:
                            err = str(report.get("error") or "remoteok_error")[:200]
                        elif rep_status in ("ok_filtered_empty", "blocked_tdm"):
                            source_statuses[name] = rep_status
                    source_counts[name] = count
                    if err:
                        sources_failed[name] = err
                    else:
                        sources_ok.append(name)
                        fetched_total += count
            except TimeoutError:
                timed_out_pool = True
                for fut, pending_name in future_to_name.items():
                    if not fut.done():
                        fut.cancel()
                        sources_failed[pending_name] = f"timeout_{python_timeout_sec}s"
        finally:
            pool.shutdown(wait=not timed_out_pool, cancel_futures=timed_out_pool)

        context.touch_lock()
        if not context.source_filter or context.source_filter.lower() == "stratos":
            t0 = time.monotonic()
            try:
                rep_stratos = scraper_infoempleo.scrape_stratos()
                if isinstance(rep_stratos, dict):
                    s_count = int(rep_stratos.get("count") or 0)
                    s_status = str(rep_stratos.get("status") or "")
                    source_counts["Stratos"] = s_count
                    if s_status == "error":
                        sources_failed["Stratos"] = str(rep_stratos.get("error") or "stratos_error")[:200]
                    else:
                        if s_status:
                            source_statuses["Stratos"] = s_status
                        sources_ok.append("Stratos")
                        fetched_total += s_count
                else:
                    sources_ok.append("Stratos")
            except Exception as exc:
                sources_failed["Stratos"] = str(exc)[:200]
            source_durations_ms["Stratos"] = int((time.monotonic() - t0) * 1000)

        context.touch_lock()
        if not context.source_filter or context.source_filter.lower() == "tecnoempleo":
            t0 = time.monotonic()
            max_pages = int(context.config.get("tecnoempleo_max_pages", 5))
            ok_tec, err_tec = self._run_tecnoempleo_bounded(dict(os.environ), max_pages=max_pages, timeout_sec=180)
            source_durations_ms["Tecnoempleo"] = int((time.monotonic() - t0) * 1000)
            if ok_tec:
                try:
                    with context.conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT COUNT(*) FROM jobs
                            WHERE created_at >= %s
                              AND (
                                description_snippet LIKE '[Fuente: Tecnoempleo]%%'
                                OR url_source LIKE 'https://www.tecnoempleo.com/%%'
                              )
                            """,
                            (run_started_at,),
                        )
                        tec_count = int(cur.fetchone()[0] or 0)
                except Exception:
                    tec_count = 0
                source_counts["Tecnoempleo"] = tec_count
                raw_tec = int(getattr(self, "_last_tecnoempleo_raw_count", 0) or 0)
                if raw_tec > 0:
                    source_raw_counts["Tecnoempleo"] = raw_tec
                elif bool(getattr(self, "_last_tecnoempleo_tdm_blocked", False)):
                    source_statuses["Tecnoempleo"] = "blocked_tdm"
                else:
                    diag_tec = str(getattr(self, "_last_tecnoempleo_diag", "") or "").strip()
                    if diag_tec:
                        source_statuses["Tecnoempleo_diag"] = diag_tec
                fetched_total += tec_count
                sources_ok.append("Tecnoempleo")
            else:
                sources_failed["Tecnoempleo"] = err_tec

        with context.conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE")
            active_after = int(cur.fetchone()[0] or 0)
            cur.execute(
                """
                SELECT COUNT(*) FROM jobs
                WHERE is_active = TRUE AND moderation_status = 'auto_scraper'
                  AND created_at >= %s
                """,
                (run_started_at,),
            )
            inserted_recent = int(cur.fetchone()[0] or 0)

        new_jobs = max(0, active_after - active_before, inserted_recent)

        revalidated = False
        indexed = False
        enriched_triggered = False
        if new_jobs > 0:
            try:
                import index_new_jobs

                index_new_jobs.index_new_jobs()
                indexed = True
            except Exception as idx_exc:
                sources_failed["indexing"] = str(idx_exc)[:150]
            if context.trigger_type != "autofix_dryrun":
                try:
                    enqueue_agent_trigger(context.conn, "enricher", self.agent_key, reason="scout_completed")
                    enriched_triggered = True
                except Exception:
                    enriched_triggered = False
            # Evitar revalidación ISR duplicada si enricher ya revalidará al terminar (R3-M08-021)
            if not enriched_triggered:
                revalidated = trigger_internal_revalidate()

        if sources_failed:
            record_agent_event(
                context.conn,
                self.agent_key,
                "warn",
                "scout_partial_source_failure",
                f"Scout completado con fallos en {len(sources_failed)} fuente(s)",
                details={"sources_failed": sources_failed, "sources_ok": sources_ok},
                run_id=context.run_id,
                telegram_delivery="queued_window" if not sources_ok else "not_needed",
            )

        for ok_source in sources_ok:
            is_healthy_empty = (
                source_statuses.get(ok_source) in ("ok_filtered_empty", "blocked_tdm")
                or int(source_raw_counts.get(ok_source) or 0) > 0
            )
            if ok_source in source_counts and source_counts[ok_source] <= 0 and not is_healthy_empty:
                continue
            resolve_pending_agent_events(
                context.conn,
                agent_key="watchdog_maintainer",
                event_types=(
                    "scraper_failing_2x",
                    "mode_a_pr_opened",
                    "mode_a_postmortem_ready",
                    "mode_b_proposal_ready",
                    "mode_b_auto_rollback",
                ),
                target_name=ok_source,
            )

        status = "success" if sources_ok and not sources_failed else ("partial" if sources_ok else "error")
        return AgentRunResult(
            status=status,
            items_processed=fetched_total,
            items_succeeded=new_jobs,
            items_failed=len(sources_failed),
            metrics={
                "sources_ok": sources_ok,
                "sources_failed": sources_failed,
                "source_counts": source_counts,
                "source_statuses": source_statuses,
                "source_raw_counts": source_raw_counts,
                "source_durations_ms": source_durations_ms,
                "active_before": active_before,
                "active_after": active_after,
                "new_jobs": new_jobs,
                "indexed": indexed,
                "revalidated": revalidated,
            },
            error_message="; ".join(f"{k}:{v}" for k, v in sources_failed.items()) if status == "error" else None,
        )
