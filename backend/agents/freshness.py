"""Agente 3: Frescura (freshness) — 100 % Python asíncrono (0 tokens)."""

from __future__ import annotations

import asyncio
import os
import re
import time
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, record_agent_event
from agents.scout import trigger_internal_revalidate
from logic.privacy import DEFAULT_USER_AGENT
from logic.slug import get_job_slug
from logic.ssrf import async_safe_http_get, async_safe_http_head, is_safe_public_url

MADRID_TZ = ZoneInfo("Europe/Madrid")
DEFAULT_CHECK_BATCH = 250
MAX_CONCURRENT_CHECKS = 5
PER_DOMAIN_MIN_DELAY_SEC = 0.5
BOT_UA = DEFAULT_USER_AGENT
_SOFT_404_RE = re.compile(
    r"\b(?:job\s+(?:not\s+found|expired|closed|removed|no\s+longer\s+available)|"
    r"position\s+(?:closed|filled)|this\s+job\s+is\s+no\s+longer|"
    r"oferta\s+(?:cerrada|expirada|no\s+disponible|eliminada)|puesto\s+cubierto)\b",
    re.IGNORECASE,
)


def _is_soft_404_response(resp: Any) -> bool:
    final_url = str(getattr(resp, "url", "") or "").lower()
    if any(tok in final_url for tok in ("/404", "not-found", "job-expired", "oferta-cerrada")):
        return True
    txt = str(getattr(resp, "text", "") or "")[:4096]
    return bool(txt and _SOFT_404_RE.search(txt))


async def check_single_url_status(
    client: httpx.AsyncClient,
    url: str,
    domain_locks: dict[str, asyncio.Lock],
    domain_last_ts: dict[str, float],
    sem: asyncio.Semaphore | None = None,
) -> str:
    """Verifica el estado HTTP de una URL externa respetando anti-SSRF y rate-limit por dominio sin retener el semáforo global.

    Retorna: 'alive' | 'dead' | 'dead_soft_404' | 'unknown'.
    """
    if not is_safe_public_url(url, resolve_dns=True):
        return "unknown"

    domain = (urlparse(url).hostname or "").lower()
    lock = domain_locks.setdefault(domain, asyncio.Lock())
    async with lock:
        elapsed = time.monotonic() - domain_last_ts.get(domain, 0.0)
        if elapsed < PER_DOMAIN_MIN_DELAY_SEC:
            await asyncio.sleep(PER_DOMAIN_MIN_DELAY_SEC - elapsed)
        domain_last_ts[domain] = time.monotonic()

    async def _probe() -> str:
        try:
            resp = await async_safe_http_head(client, url, headers={"User-Agent": DEFAULT_USER_AGENT}, max_redirects=3)
            if resp.status_code in (404, 410):
                return "dead"
            if resp.status_code in (403, 405, 501):
                get_resp = await async_safe_http_get(
                    client,
                    url,
                    headers={"User-Agent": DEFAULT_USER_AGENT, "Range": "bytes=0-4095"},
                    max_redirects=3,
                )
                if get_resp.status_code in (404, 410):
                    return "dead"
                if 200 <= get_resp.status_code < 400:
                    return "dead_soft_404" if _is_soft_404_response(get_resp) else "alive"
                return "unknown"
            if 200 <= resp.status_code < 400:
                if _is_soft_404_response(resp):
                    return "dead_soft_404"
                return "alive"
            return "unknown"
        except Exception:
            return "unknown"

    if sem is not None:
        async with sem:
            return await _probe()
    return await _probe()


async def verify_urls_batch(rows: list[tuple[str, str]]) -> dict[str, str]:
    """Comprueba hasta 250 URLs concurrentemente (máx. 5 conexiones simultáneas)."""
    sem = asyncio.Semaphore(MAX_CONCURRENT_CHECKS)
    domain_locks: dict[str, asyncio.Lock] = {}
    domain_last_ts: dict[str, float] = {}
    results: dict[str, str] = {}

    limits = httpx.Limits(max_connections=MAX_CONCURRENT_CHECKS, max_keepalive_connections=MAX_CONCURRENT_CHECKS)
    timeout = httpx.Timeout(connect=4.0, read=6.0, write=4.0, pool=4.0)

    async with httpx.AsyncClient(timeout=timeout, limits=limits, follow_redirects=False) as client:

        async def _worker(job_id: str, url: str) -> None:
            results[job_id] = await check_single_url_status(client, url, domain_locks, domain_last_ts, sem=sem)

        await asyncio.gather(*(_worker(str(jid), str(u)) for jid, u in rows))

    return results


class FreshnessAgent(BaseAgentRunner):
    """Controla enlaces muertos (2x 404/410), expiración 45d, tombstones 301/410 y retención RGPD."""

    agent_key = "freshness"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 12

    def execute(self, context: AgentContext) -> AgentRunResult:
        db_url = build_agent_database_url()
        if db_url:
            os.environ["DATABASE_URL"] = db_url

        conn = context.conn
        batch_limit = int(context.config.get("check_batch_limit", DEFAULT_CHECK_BATCH))
        deactivated_dead = 0
        expired_45d = 0
        purged_total = 0
        checked_urls = 0
        rgpd_ran = False

        with conn.cursor() as cur:
            # 1. Expirar destacados vencidos
            cur.execute(
                """
                UPDATE jobs
                SET is_featured = 0
                WHERE is_featured = 1 AND featured_expires_at IS NOT NULL AND featured_expires_at < NOW()
                """
            )

            # 2. Expirar ofertas activas > 45 días en lotes paginados para evitar cola atrasada (AGT-010)
            now_madrid = datetime.now(MADRID_TZ).replace(tzinfo=None)
            expiration_limit = now_madrid - timedelta(days=45)
            frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
            expired_urls: list[str] = []
            while True:
                cur.execute(
                    """
                    SELECT id, title, title_es, company, location
                    FROM jobs
                    WHERE is_active = 1 AND created_at < %s
                    ORDER BY created_at ASC
                    LIMIT 500
                    """,
                    (expiration_limit,),
                )
                expired_rows = cur.fetchall()
                if not expired_rows:
                    break
                exp_ids = [r[0] for r in expired_rows]
                placeholders = ", ".join(["%s"] * len(exp_ids))
                cur.execute(
                    f"""
                    UPDATE jobs
                    SET is_active = 0,
                        expired_at = COALESCE(expired_at, NOW()),
                        archived_reason = COALESCE(archived_reason, 'expired_45d')
                    WHERE id IN ({placeholders})
                    """,
                    tuple(exp_ids),
                )
                expired_45d += len(exp_ids)
                expired_urls.extend(
                    f"{frontend_url}/job/{get_job_slug(r[0], r[1], location=r[4], company=r[3], title_es=r[2])}"
                    for r in expired_rows
                )
                if len(expired_rows) < 500:
                    break

            if expired_urls:
                try:
                    from logic.indexnow import submit_urls_to_indexnow

                    for idx in range(0, len(expired_urls), 1000):
                        submit_urls_to_indexnow(expired_urls[idx : idx + 1000], frontend_url, timeout=10)
                except Exception:
                    pass

            # 3. Chequeo asíncrono rotativo de enlaces (250/día empezando por los menos verificados)
            cur.execute(
                """
                SELECT id, url_source
                FROM jobs
                WHERE is_active = 1
                  AND url_source IS NOT NULL
                  AND url_source LIKE 'http%%'
                  AND created_at < NOW() - INTERVAL 3 DAY
                ORDER BY COALESCE(last_link_check_at, '1970-01-01 00:00:00') ASC, created_at ASC
                LIMIT %s
                """,
                (batch_limit,),
            )
            to_check = [(str(r[0]), str(r[1])) for r in cur.fetchall()]

        if to_check:
            context.touch_lock()
            checked_urls = len(to_check)
            outcomes = asyncio.run(verify_urls_batch(to_check))
            dead_http_ids = [jid for jid, st in outcomes.items() if st == "dead"]
            dead_soft_ids = [jid for jid, st in outcomes.items() if st == "dead_soft_404"]
            dead_ids = dead_http_ids + dead_soft_ids
            alive_ids = [jid for jid, st in outcomes.items() if st == "alive"]
            unknown_ids = [jid for jid, st in outcomes.items() if st == "unknown"]

            with conn.cursor() as cur:
                if alive_ids:
                    ph = ", ".join(["%s"] * len(alive_ids))
                    cur.execute(
                        f"UPDATE jobs SET link_fail_count = 0, last_link_check_at = NOW() WHERE id IN ({ph})",
                        tuple(alive_ids),
                    )
                if unknown_ids:
                    ph = ", ".join(["%s"] * len(unknown_ids))
                    cur.execute(
                        f"UPDATE jobs SET last_link_check_at = NOW() WHERE id IN ({ph})",
                        tuple(unknown_ids),
                    )
                if dead_http_ids:
                    ph = ", ".join(["%s"] * len(dead_http_ids))
                    cur.execute(
                        f"""
                        UPDATE jobs
                        SET link_fail_count = link_fail_count + 1,
                            last_link_check_at = NOW()
                        WHERE id IN ({ph})
                        """,
                        tuple(dead_http_ids),
                    )
                    # Regla estricta de 2 fallos consecutivos 404/410 -> inactiva
                    cur.execute(
                        f"""
                        UPDATE jobs
                        SET is_active = 0,
                            expired_at = COALESCE(expired_at, NOW()),
                            archived_reason = 'dead_link_2x_404'
                        WHERE id IN ({ph}) AND link_fail_count >= 2
                        """,
                        tuple(dead_http_ids),
                    )
                    deactivated_dead += cur.rowcount or 0
                if dead_soft_ids:
                    ph = ", ".join(["%s"] * len(dead_soft_ids))
                    cur.execute(
                        f"""
                        UPDATE jobs
                        SET link_fail_count = link_fail_count + 1,
                            last_link_check_at = NOW()
                        WHERE id IN ({ph})
                        """,
                        tuple(dead_soft_ids),
                    )
                    cur.execute(
                        f"""
                        UPDATE jobs
                        SET is_active = 0,
                            expired_at = COALESCE(expired_at, NOW()),
                            archived_reason = 'dead_soft_404'
                        WHERE id IN ({ph}) AND link_fail_count >= 2
                        """,
                        tuple(dead_soft_ids),
                    )
                    deactivated_dead += cur.rowcount or 0

        # 4. Tombstones (301/410) y purga por ciclo de vida (+30d / +40d guardadas) y borradores >48h
        context.touch_lock()
        with conn.cursor() as cur:
            now_local = datetime.now(MADRID_TZ).replace(tzinfo=None)
            abandoned_limit = now_local - timedelta(hours=48)
            cur.execute(
                """
                DELETE FROM jobs
                WHERE is_active = 0
                  AND (is_featured = 0 OR is_featured IS NULL)
                  AND plan IS NOT NULL AND plan != 'basico'
                  AND (moderation_status IS NULL OR moderation_status != 'auto_paid')
                  AND expired_at IS NULL
                  AND archived_reason IS NULL
                  AND created_at < %s
                  AND NOT EXISTS (
                      SELECT 1 FROM sponsored_jobs s
                      WHERE s.job_id = jobs.id AND s.status != 'pendiente'
                  )
                """,
                (abandoned_limit,),
            )
            purged_total += cur.rowcount or 0

            for sponsor_tbl in ("sponsored_jobs", "newsletter_sponsors"):
                cur.execute(
                    f"DELETE FROM {sponsor_tbl} WHERE status = 'pendiente' AND created_at < %s",
                    (abandoned_limit,),
                )
                purged_total += cur.rowcount or 0

            recirculation_cutoff = datetime.now() - timedelta(days=30)
            grace_cutoff = datetime.now() - timedelta(days=40)

            def _ensure_tombstones(rows_batch: list[tuple[Any, ...]]) -> list[Any]:
                tomb_inserts = []
                batch_ids = []
                for j_id, j_cat, j_city, imp_cnt, clk_cnt in rows_batch:
                    batch_ids.append(j_id)
                    has_equity = (imp_cnt or 0) >= 500 or (clk_cnt or 0) >= 50
                    if has_equity:
                        cat_slug = re.sub(r"[^a-z0-9]+", "-", (j_cat or "informatica-tecnologia").lower()).strip("-") or "informatica-tecnologia"
                        if j_city == "remoto":
                            redir = f"/trabajos/{cat_slug}-remoto"
                        elif j_city:
                            redir = f"/trabajos/{cat_slug}-en-{j_city}"
                        else:
                            redir = f"/trabajos/{cat_slug}"
                        tomb_inserts.append((str(j_id), "301", redir))
                    else:
                        tomb_inserts.append((str(j_id), "410", None))
                if tomb_inserts:
                    cur.executemany(
                        "INSERT IGNORE INTO expired_jobs_tombstones (job_id, action, redirect_path) VALUES (%s, %s, %s)",
                        tomb_inserts,
                    )
                return batch_ids

            # Lotes acotados: garantizar tombstone en expired_jobs_tombstones para CADA fila eliminada (AGT-002)
            while True:
                cur.execute(
                    """
                    SELECT j.id, j.category, j.normalized_city, j.impressions_count, j.clicks_count
                    FROM jobs j
                    WHERE j.is_active = 0
                      AND COALESCE(j.expired_at, j.created_at) < %s
                      AND (j.is_featured = 0 OR j.is_featured IS NULL)
                      AND NOT EXISTS (
                          SELECT 1 FROM user_saved_jobs usj
                          WHERE usj.job_id COLLATE utf8mb4_unicode_ci = CAST(j.id AS CHAR) COLLATE utf8mb4_unicode_ci
                      )
                    LIMIT 500
                    """,
                    (recirculation_cutoff,),
                )
                recirc_batch = cur.fetchall()
                if not recirc_batch:
                    break
                del_ids = _ensure_tombstones(recirc_batch)
                ph = ", ".join(["%s"] * len(del_ids))
                cur.execute(f"DELETE FROM jobs WHERE id IN ({ph})", tuple(del_ids))
                purged_total += cur.rowcount or 0
                if len(recirc_batch) < 500:
                    break

            while True:
                cur.execute(
                    """
                    SELECT id, category, normalized_city, impressions_count, clicks_count
                    FROM jobs
                    WHERE is_active = 0
                      AND COALESCE(expired_at, created_at) < %s
                      AND (is_featured = 0 OR is_featured IS NULL)
                    LIMIT 500
                    """,
                    (grace_cutoff,),
                )
                grace_batch = cur.fetchall()
                if not grace_batch:
                    break
                del_ids = _ensure_tombstones(grace_batch)
                ph = ", ".join(["%s"] * len(del_ids))
                cur.execute(f"DELETE FROM jobs WHERE id IN ({ph})", tuple(del_ids))
                purged_total += cur.rowcount or 0
                if len(grace_batch) < 500:
                    break

            cur.execute(
                """
                DELETE usj FROM user_saved_jobs usj
                LEFT JOIN jobs j
                  ON CAST(j.id AS CHAR) COLLATE utf8mb4_unicode_ci = usj.job_id COLLATE utf8mb4_unicode_ci
                WHERE j.id IS NULL
                """
            )
            purged_total += cur.rowcount or 0

        # 5. Ciclo semanal RGPD (domingos o disparo manual)
        if datetime.now(MADRID_TZ).weekday() == 6 or context.trigger_type in ("manual_admin", "manual_telegram"):
            try:
                import cleanup_retention

                cleanup_retention.run_retention_cleanup(conn=conn)
                rgpd_ran = True
            except Exception as rgpd_exc:
                record_agent_event(
                    conn,
                    self.agent_key,
                    "warn",
                    "rgpd_cleanup_failed",
                    f"Error en cleanup_retention: {str(rgpd_exc)[:140]}",
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        revalidated = False
        if deactivated_dead > 0 or expired_45d > 0 or purged_total > 0:
            revalidated = trigger_internal_revalidate()

        return AgentRunResult(
            status="success",
            items_processed=checked_urls + expired_45d,
            items_succeeded=deactivated_dead + expired_45d + purged_total,
            items_failed=0,
            metrics={
                "checked_urls": checked_urls,
                "deactivated_dead_2x404": deactivated_dead,
                "expired_45d": expired_45d,
                "purged_total": purged_total,
                "rgpd_retention_ran": rgpd_ran,
                "revalidated": revalidated,
            },
        )
