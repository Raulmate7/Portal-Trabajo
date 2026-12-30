"""Cola priorizada en MySQL para Google Indexing API (tope 200 req/día, reset America/Los_Angeles)."""

from __future__ import annotations

import hashlib
from datetime import datetime
from typing import Any
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import requests

PACIFIC_TZ = ZoneInfo("America/Los_Angeles")
DAILY_QUOTA_LIMIT = 200
_FORBIDDEN_SOURCES = frozenset({"himalayas", "remotive", "workingnomads"})


def get_pacific_date_str(now: datetime | None = None) -> str:
    dt = now.astimezone(PACIFIC_TZ) if now else datetime.now(PACIFIC_TZ)
    return dt.date().isoformat()


def is_queueable_job_url(url: str, source_key: str | None = None) -> bool:
    if source_key and str(source_key).strip().lower() in _FORBIDDEN_SOURCES:
        return False
    if not url:
        return False
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    if parsed.query or parsed.fragment:
        return False
    return parsed.path.startswith("/job/")


def compute_url_hash(url: str) -> str:
    return hashlib.sha256(url.strip().encode("utf-8")).hexdigest()


def enqueue_indexing_url(
    conn,
    url: str,
    action: str,
    priority: int = 3,
    job_id: str | None = None,
    source_key: str | None = None,
) -> bool:
    """Inserta una URL /job/* en google_indexing_queue evitando duplicados pendientes."""
    if action not in ("URL_DELETED", "URL_UPDATED"):
        return False
    if not is_queueable_job_url(url, source_key=source_key):
        return False

    clean_url = url.strip()[:768]
    url_hash = compute_url_hash(clean_url)
    prio = max(1, min(int(priority), 3))

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id FROM google_indexing_queue
                WHERE url_hash = %s AND action = %s AND status = 'pending'
                LIMIT 1
                """,
                (url_hash, action),
            )
            if cur.fetchone():
                return False
            cur.execute(
                """
                INSERT INTO google_indexing_queue (job_id, url, url_hash, action, priority, status)
                VALUES (%s, %s, %s, %s, %s, 'pending')
                """,
                (str(job_id)[:64] if job_id is not None else None, clean_url, url_hash, action, prio),
            )
        return True
    except Exception:
        return False


def get_remaining_daily_quota(conn, pacific_date: str | None = None) -> int:
    day = pacific_date or get_pacific_date_str()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COUNT(*) FROM google_indexing_log
                WHERE pacific_date = %s
                  AND action IN ('URL_DELETED', 'URL_UPDATED')
                  AND success = TRUE
                """,
                (day,),
            )
            row = cur.fetchone()
            used = int(row[0] if row else 0)
            return max(0, DAILY_QUOTA_LIMIT - used)
    except Exception:
        return DAILY_QUOTA_LIMIT


def drain_indexing_queue(
    conn,
    internal_index_url: str,
    cron_secret: str,
    *,
    max_batch: int = DAILY_QUOTA_LIMIT,
    post_fn: Any = None,
) -> dict[str, int]:
    """Drena google_indexing_queue por priority ASC respetando el tope 200/día (hora del Pacífico)."""
    remaining = min(max(0, int(max_batch)), get_remaining_daily_quota(conn))
    stats = {"remaining_start": remaining, "sent": 0, "failed": 0, "stopped_quota": 0}
    if remaining <= 0 or not cron_secret:
        return stats

    sender = post_fn or requests.post
    headers = {
        "Authorization": f"Bearer {cron_secret}",
        "Content-Type": "application/json",
    }

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, job_id, url, action
            FROM google_indexing_queue
            WHERE status = 'pending'
            ORDER BY priority ASC, created_at ASC, id ASC
            LIMIT %s
            """,
            (remaining,),
        )
        rows = cur.fetchall() or []

    for q_id, job_id, q_url, q_action in rows:
        try:
            resp = sender(
                internal_index_url,
                json={"url": q_url, "type": q_action},
                headers=headers,
                timeout=10,
            )
            status_code = int(getattr(resp, "status_code", 0) or 0)
            body_json: dict[str, Any] = {}
            try:
                ctype = str(resp.headers.get("content-type", ""))
                if ctype.startswith("application/json"):
                    body_json = resp.json() or {}
            except Exception:
                body_json = {}

            if status_code == 200:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE google_indexing_queue SET status = 'sent', attempts = attempts + 1, processed_at = NOW(), last_error = NULL WHERE id = %s",
                        (q_id,),
                    )
                    if q_action == "URL_UPDATED" and job_id:
                        cur.execute(
                            "UPDATE jobs SET google_indexed_at = NOW() WHERE id = %s",
                            (job_id,),
                        )
                conn.commit()
                stats["sent"] += 1
            elif status_code == 429 or body_json.get("skippedReason") == "quota_exhausted":
                stats["stopped_quota"] = 1
                break
            else:
                err_txt = str(getattr(resp, "text", "") or f"http_{status_code}")[:480]
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE google_indexing_queue SET status = 'failed', attempts = attempts + 1, processed_at = NOW(), last_error = %s WHERE id = %s",
                        (err_txt, q_id),
                    )
                conn.commit()
                stats["failed"] += 1
        except Exception as exc:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE google_indexing_queue SET status = 'failed', attempts = attempts + 1, processed_at = NOW(), last_error = %s WHERE id = %s",
                    (str(exc)[:480], q_id),
                )
            conn.commit()
            stats["failed"] += 1

    return stats
