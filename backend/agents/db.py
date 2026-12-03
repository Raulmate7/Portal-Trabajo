"""Conexión MySQL de mínimo privilegio (portal_agents) y helpers de observabilidad."""

import json
import os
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
) -> None:
    """Registra un evento operativo en agent_events sin PII."""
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
                event_type[:80],
                title[:255],
                details_json,
                1 if requires_human_review else 0,
                review_status,
                telegram_delivery,
            ),
        )
