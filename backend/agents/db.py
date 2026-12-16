"""Conexión MySQL de mínimo privilegio (portal_agents) y helpers de observabilidad."""

import json
import os
import time
from pathlib import Path
from typing import Any, Optional
import pymysql
from dotenv import load_dotenv


BACKEND_DIR = Path(__file__).resolve().parents[1]
AGENTS_ENV_PATH = Path(os.getenv("PORTAL_AGENTS_DB_ENV", "/etc/proyecto_empleo/agents_db.env"))


def load_agent_environment() -> None:
    """Carga variables desde backend/.env y /etc/proyecto_empleo/agents_db.env sin sobrescribir entorno explícito."""
    backend_env = BACKEND_DIR / ".env"
    if backend_env.is_file():
        load_dotenv(backend_env, override=False)
    if AGENTS_ENV_PATH.is_file():
        load_dotenv(AGENTS_ENV_PATH, override=False)
    load_dotenv(override=False)


def get_agents_db_connection(autocommit: bool = True) -> pymysql.connections.Connection:
    """Abre conexión PyMySQL priorizando credenciales dedicadas de portal_agents."""
    load_agent_environment()

    agents_user = os.getenv("AGENTS_MYSQL_USER", "").strip()
    agents_pass = os.getenv("AGENTS_MYSQL_PASSWORD", "").strip()
    agents_host = os.getenv("AGENTS_MYSQL_HOST", "127.0.0.1").strip() or "127.0.0.1"
    agents_port = int(os.getenv("AGENTS_MYSQL_PORT", "3306") or "3306")
    agents_db = os.getenv("AGENTS_MYSQL_DATABASE", "portal_empleo").strip() or "portal_empleo"

    if agents_user and agents_pass:
        return pymysql.connect(
            host=agents_host,
            port=agents_port,
            user=agents_user,
            password=agents_pass,
            database=agents_db,
            charset="utf8mb4",
            autocommit=autocommit,
            connect_timeout=5,
        )

    from db_helper import get_db_connection

    conn = get_db_connection()
    conn.autocommit(autocommit)
    return conn


def build_agent_database_url() -> Optional[str]:
    """Construye DATABASE_URL para scripts legados usando portal_agents si está disponible."""
    load_agent_environment()
    agents_user = os.getenv("AGENTS_MYSQL_USER", "").strip()
    agents_pass = os.getenv("AGENTS_MYSQL_PASSWORD", "").strip()
    if agents_user and agents_pass:
        import urllib.parse

        host = os.getenv("AGENTS_MYSQL_HOST", "127.0.0.1").strip() or "127.0.0.1"
        port = os.getenv("AGENTS_MYSQL_PORT", "3306").strip() or "3306"
        db = os.getenv("AGENTS_MYSQL_DATABASE", "portal_empleo").strip() or "portal_empleo"
        return (
            f"mysql://{urllib.parse.quote(agents_user, safe='')}"
            f":{urllib.parse.quote(agents_pass, safe='')}@{host}:{port}/{db}"
        )
    return os.getenv("DATABASE_URL")


def _extract_event_scope(details: Optional[dict[str, Any]]) -> Optional[str]:
    """Identifica el elemento concreto asociado a un evento revisable para evitar duplicados."""
    if not isinstance(details, dict):
        return None
    for prefix, keys in (
        ("finding", ("finding_id",)),
        ("job", ("job_id",)),
        ("target", ("target", "source", "component")),
        ("slug", ("slug",)),
        ("route", ("route",)),
        ("process", ("process",)),
        ("package", ("package",)),
        ("url", ("url",)),
    ):
        for k in keys:
            val = details.get(k)
            if val is not None and str(val).strip():
                return f"{prefix}:{str(val).strip()[:100]}"
    return None


def resolve_pending_agent_events(
    conn: Any,
    *,
    agent_key: Optional[str] = None,
    event_types: Optional[tuple[str, ...] | list[str]] = None,
    target_name: Optional[str] = None,
    job_id: Optional[str] = None,
    resolution: str = "approved",
    include_telegram_notified: bool = False,
) -> int:
    """Marca como revisados/completados los eventos pendientes y limpia Telegram cuando el problema se ha resuelto."""
    if conn is None:
        return 0
    safe_resolution = resolution if resolution in ("approved", "rejected") else "approved"
    if include_telegram_notified:
        clauses = ["((requires_human_review = 1 AND review_status = 'pending') OR telegram_message_id IS NOT NULL)"]
        select_cols = "id, details_json, review_status"
    else:
        clauses = ["requires_human_review = 1", "review_status = 'pending'"]
        select_cols = "id, details_json"
    params: list[Any] = []
    if agent_key:
        clauses.append("agent_key = %s")
        params.append(agent_key)
    if event_types:
        types_list = [str(t) for t in event_types if t]
        if types_list:
            placeholders = ", ".join(["%s"] * len(types_list))
            clauses.append(f"event_type IN ({placeholders})")
            params.extend(types_list)

    sql = f"SELECT {select_cols} FROM agent_events WHERE {' AND '.join(clauses)} ORDER BY id DESC LIMIT 500"
    with conn.cursor() as cur:
        cur.execute(sql, tuple(params))
        rows = cur.fetchall()

    if not rows:
        return 0

    matched_ids: list[int] = []
    pending_ids: list[int] = []
    for row in rows:
        ev_id = int(row[0])
        raw_det = row[1]
        rev_status = str(row[2]) if include_telegram_notified and len(row) >= 3 else "pending"
        if target_name is None and job_id is None:
            matched_ids.append(ev_id)
            if rev_status == "pending":
                pending_ids.append(ev_id)
            continue
        det: dict[str, Any] = {}
        if raw_det:
            try:
                det = json.loads(raw_det) if isinstance(raw_det, str) else dict(raw_det)
            except Exception:
                det = {}
        if target_name is not None and (
            det.get("target") == target_name
            or det.get("source") == target_name
            or det.get("component") == target_name
        ):
            matched_ids.append(ev_id)
            if rev_status == "pending":
                pending_ids.append(ev_id)
        elif job_id is not None and str(det.get("job_id") or "") == str(job_id):
            matched_ids.append(ev_id)
            if rev_status == "pending":
                pending_ids.append(ev_id)

    if not matched_ids:
        return 0

    if pending_ids:
        id_placeholders = ", ".join(["%s"] * len(pending_ids))
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE agent_events SET review_status = %s WHERE id IN ({id_placeholders})",
                (safe_resolution, *pending_ids),
            )
    cleanup_resolved_telegram_messages(conn, matched_ids)
    return len(matched_ids)


def cleanup_resolved_telegram_messages(conn: Any, event_ids: list[int] | tuple[int, ...]) -> int:
    """Elimina en Telegram los mensajes de incidencias resueltas si no quedan otras pendientes en el mismo mensaje."""
    clean_ids = [int(eid) for eid in event_ids if eid is not None]
    if conn is None or not clean_ids:
        return 0
    try:
        from logic.telegram_admin import delete_telegram_admin_message, get_telegram_token

        id_ph = ", ".join(["%s"] * len(clean_ids))
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT DISTINCT telegram_chat_id, telegram_message_id
                FROM agent_events
                WHERE id IN ({id_ph})
                  AND telegram_chat_id IS NOT NULL
                  AND telegram_message_id IS NOT NULL
                """,
                tuple(clean_ids),
            )
            refs = cur.fetchall() or []

        if not refs:
            return 0

        token = get_telegram_token()
        if not token:
            return 0
        deleted = 0
        for idx, (chat_id, raw_msg_id) in enumerate(refs):
            if not chat_id or raw_msg_id is None:
                continue
            msg_id = int(raw_msg_id)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COUNT(*)
                    FROM agent_events
                    WHERE telegram_chat_id = %s
                      AND telegram_message_id = %s
                      AND requires_human_review = 1
                      AND review_status = 'pending'
                    """,
                    (str(chat_id), msg_id),
                )
                row = cur.fetchone()
            still_pending = int(row[0] or 0) if row else 0
            if still_pending > 0:
                continue

            if idx > 0:
                time.sleep(0.05)
            deleted_ok = delete_telegram_admin_message(token, str(chat_id), msg_id)
            if not deleted_ok:
                continue
            deleted += 1

            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE agent_events
                    SET telegram_message_id = NULL
                    WHERE telegram_chat_id = %s
                      AND telegram_message_id = %s
                    """,
                    (str(chat_id), msg_id),
                )
        return deleted
    except Exception:
        return 0


def record_agent_event(
    conn: pymysql.connections.Connection,
    agent_key: str,
    severity: str,
    event_type: str,
    title: str,
    details: Optional[dict[str, Any]] = None,
    run_id: Optional[int] = None,
    requires_human_review: bool = False,
    telegram_delivery: str = "not_needed",
) -> Optional[int]:
    """Registra un evento operativo en agent_events sin PII ni duplicados pendientes en la bandeja."""
    safe_event_type = event_type[:80]
    if requires_human_review:
        new_scope = _extract_event_scope(details)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, details_json
                FROM agent_events
                WHERE agent_key = %s
                  AND event_type = %s
                  AND requires_human_review = 1
                  AND review_status = 'pending'
                ORDER BY id DESC
                LIMIT 500
                """,
                (agent_key, safe_event_type),
            )
            pending_rows = cur.fetchall()
        for _ev_id, raw_det in pending_rows:
            ex_det: Optional[dict[str, Any]] = None
            if raw_det:
                try:
                    ex_det = json.loads(raw_det) if isinstance(raw_det, str) else dict(raw_det)
                except Exception:
                    ex_det = None
            if new_scope is None or _extract_event_scope(ex_det) == new_scope:
                return None

    details_json = json.dumps(details, ensure_ascii=False, default=str) if details is not None else None
    review_status = "pending" if requires_human_review else "not_needed"
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO agent_events (
                run_id, agent_key, severity, event_type, title, details_json,
                requires_human_review, review_status, telegram_delivery
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                run_id,
                agent_key,
                severity,
                safe_event_type,
                title[:255],
                details_json,
                1 if requires_human_review else 0,
                review_status,
                telegram_delivery,
            ),
        )
        last_id = getattr(cur, "lastrowid", None)
        return int(last_id) if last_id else 1


def enqueue_agent_trigger(
    conn: Any,
    target_agent_key: str,
    source_agent_key: str,
    *,
    reason: str = "pipeline_handoff",
) -> bool:
    """Encola de forma idempotente un disparo 'event_run_requested' supervisado por AgentOrchestrator (M08-019)."""
    target = str(target_agent_key or "").strip()
    source = str(source_agent_key or "").strip() or "unknown"
    if not target:
        return False

    details_json = json.dumps(
        {"source_agent": source, "target": target, "reason": reason[:120]},
        ensure_ascii=False,
    )
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO agent_events (
                run_id, agent_key, severity, event_type, title, details_json,
                requires_human_review, review_status, telegram_delivery
            )
            SELECT NULL, %s, 'info', 'event_run_requested', %s, %s, 0, 'pending', 'not_needed'
            FROM DUAL
            WHERE NOT EXISTS (
                SELECT 1
                FROM agent_events
                WHERE agent_key = %s
                  AND event_type = 'event_run_requested'
                  AND review_status = 'pending'
            )
            """,
            (
                target,
                f"Disparo encadenado de {source} hacia {target}"[:255],
                details_json,
                target,
            ),
        )
        return bool(getattr(cur, "rowcount", 0))
