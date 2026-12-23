"""
Tarea cron/semanal de retención y supresión de datos personales (Art. 5.1.e RGPD, LEG-019, SEC-2026-069).
Purga registros caducados/revocados y consolida analítica diaria de campañas en MySQL 8.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Optional


RETENTION_TASKS: list[tuple[str, str]] = [
    (
        "Purga de suscripciones no confirmadas > 30 días",
        "DELETE FROM subscribers WHERE confirmed_at IS NULL AND (is_active = FALSE OR status = 'pending_confirmation') AND created_at < NOW() - INTERVAL 30 DAY",
    ),
    (
        "Purga de reportes de reseñas resueltos > 12 meses",
        "DELETE FROM review_reports WHERE status IN ('resolved', 'resolved_hidden', 'dismissed') AND created_at < NOW() - INTERVAL 365 DAY",
    ),
    (
        "Purga de sesiones expiradas o revocadas > 30 días",
        "DELETE FROM user_sessions WHERE (revoked = TRUE AND created_at < NOW() - INTERVAL 30 DAY) OR expires_at < UNIX_TIMESTAMP() * 1000",
    ),
    (
        "Purga de tokens de recuperación caducados o usados > 30 días",
        "DELETE FROM user_password_resets WHERE (used_at IS NOT NULL AND created_at < NOW() - INTERVAL 30 DAY) OR expires_at < UNIX_TIMESTAMP() * 1000",
    ),
    (
        "Purga de verificaciones de correo caducadas o usadas > 30 días",
        "DELETE FROM user_email_verifications WHERE (used_at IS NOT NULL AND created_at < NOW() - INTERVAL 30 DAY) OR expires_at < UNIX_TIMESTAMP() * 1000",
    ),
    (
        "Purga de sesiones admin revocadas expiradas (SEC-2026-069)",
        "DELETE FROM revoked_admin_sessions WHERE expires_at < UNIX_TIMESTAMP() * 1000",
    ),
    (
        "Purga de magic tokens revocados expirados (SEC-2026-069 / BACK-026)",
        "DELETE FROM revoked_magic_tokens WHERE expires_at < UNIX_TIMESTAMP() * 1000",
    ),
    (
        "Purga de dispositivos 2FA admin revocados/caducados > 30 días",
        "DELETE FROM admin_trusted_devices WHERE expires_at < UNIX_TIMESTAMP() * 1000 OR (revoked = TRUE AND created_at < NOW() - INTERVAL 30 DAY)",
    ),
    (
        "Purga de supresiones antiguas por baja/rebote > 3 años (ADM-023)",
        "DELETE FROM email_suppression_list WHERE reason IN ('unsubscribe', 'bounced') AND created_at < NOW() - INTERVAL 1095 DAY",
    ),
    (
        "Purga de registros históricos de consentimiento > 5 años (ADM-023)",
        "DELETE FROM consent_audit_log WHERE created_at < NOW() - INTERVAL 1825 DAY",
    ),
    (
        "Purga de analítica cruda sin PII > 30 días (M09-003)",
        "DELETE FROM analytics_events_raw WHERE created_at < NOW() - INTERVAL 30 DAY",
    ),
    (
        "Purga de ejecuciones históricas de agentes > 90 días",
        "DELETE FROM agent_runs WHERE started_at < NOW() - INTERVAL 90 DAY",
    ),
    (
        "Purga de eventos de agentes resueltos > 90 días",
        "DELETE FROM agent_events WHERE review_status != 'pending' AND created_at < NOW() - INTERVAL 90 DAY",
    ),
    (
        "Purga de logs de auditoría admin > 365 días",
        "DELETE FROM admin_audit_logs WHERE created_at < NOW() - INTERVAL 365 DAY",
    ),
    (
        "Purga de tombstones de ofertas expiradas > 365 días",
        "DELETE FROM expired_jobs_tombstones WHERE expired_at < NOW() - INTERVAL 365 DAY",
    ),
    (
        "Purga de recordatorios de ofertas guardadas > 180 días",
        "DELETE FROM saved_jobs_reminders WHERE sent_at < NOW() - INTERVAL 180 DAY",
    ),
    (
        "Purga de recordatorios de racha > 180 días",
        "DELETE FROM streak_reminders WHERE sent_at < NOW() - INTERVAL 180 DAY",
    ),
    (
        "Purga de registros de entrega de email > 180 días",
        "DELETE FROM email_deliveries WHERE sent_at < NOW() - INTERVAL 180 DAY",
    ),
    (
        "Purga de leads premium no contratados > 24 meses",
        "DELETE FROM premium_leads WHERE status NOT IN ('contratado', 'hired', 'converted', 'paid') AND created_at < NOW() - INTERVAL 730 DAY",
    ),
    (
        "Purga de registros de descarga de informes > 12 meses",
        "DELETE FROM report_downloads WHERE last_downloaded_at < NOW() - INTERVAL 365 DAY",
    ),
    (
        "Purga de hallazgos de seguridad/legal cerrados > 12 meses",
        "DELETE FROM security_legal_findings WHERE status IN ('resolved', 'accepted_risk', 'false_positive') AND last_seen_at < NOW() - INTERVAL 365 DAY",
    ),
]


def _delete_in_chunks(
    cur: Any,
    conn: Any,
    sql: str,
    params: tuple[Any, ...] = (),
    chunk_size: int = 5000,
    max_batches: int = 50,
) -> tuple[int, bool]:
    """Ejecuta purgas DELETE acotadas en lotes LIMIT N devolviendo (eliminadas, truncado)."""
    trimmed = sql.strip().rstrip(";")
    if " limit " not in trimmed.lower():
        chunk_sql = f"{trimmed} LIMIT {int(chunk_size)}"
    else:
        chunk_sql = trimmed
    total = 0
    truncated = False
    for batch_idx in range(max_batches):
        cur.execute(chunk_sql, params)
        conn.commit()
        batch_deleted = int(cur.rowcount or 0)
        total += batch_deleted
        if batch_deleted < chunk_size:
            break
        if batch_idx == max_batches - 1:
            truncated = True
    return total, truncated


def run_retention_cleanup(conn: Optional[Any] = None) -> dict[str, int]:
    """Ejecuta todas las tareas de retención y limpieza de tokens en MySQL 8."""
    own_conn = False
    if conn is None:
        from agents.db import get_agents_db_connection

        conn = get_agents_db_connection()
        own_conn = True

    cur = conn.cursor()
    summary: dict[str, int] = {}
    errors: list[str] = []

    try:
        # R3-M09-005: Rollup y purga verdaderamente atómicos por día cerrado usando el reloj de MySQL (NOW())
        try:
            cur.execute("SELECT DATE(NOW() - INTERVAL 180 DAY)")
            cutoff_row = cur.fetchone()
            cutoff_date = cutoff_row[0] if cutoff_row else None
            agg_rows = 0
            del_rows = 0
            if cutoff_date is not None:
                cur.execute(
                    """
                    SELECT DISTINCT DATE(opened_at) AS d
                    FROM email_tracking
                    WHERE opened_at < %s
                    ORDER BY d ASC
                    LIMIT 60
                    """,
                    (cutoff_date,),
                )
                closed_days = [row[0] for row in (cur.fetchall() or []) if row and row[0] is not None]
                for day in closed_days:
                    next_day = day + timedelta(days=1)
                    try:
                        cur.execute(
                            """
                            INSERT INTO email_tracking_daily (campaign, summary_date, opens_count, clicks_count)
                            SELECT
                                TRIM(TRAILING ':click' FROM campaign) AS norm_campaign,
                                DATE(opened_at) AS summary_date,
                                SUM(CASE WHEN clicked_url IS NULL THEN 1 ELSE 0 END) AS opens_count,
                                SUM(CASE WHEN clicked_url IS NOT NULL THEN 1 ELSE 0 END) AS clicks_count
                            FROM email_tracking
                            WHERE opened_at >= %s AND opened_at < %s
                            GROUP BY TRIM(TRAILING ':click' FROM campaign), DATE(opened_at)
                            ON DUPLICATE KEY UPDATE
                                opens_count = GREATEST(opens_count, VALUES(opens_count)),
                                clicks_count = GREATEST(clicks_count, VALUES(clicks_count))
                            """,
                            (day, next_day),
                        )
                        day_agg = int(cur.rowcount or 0)
                        cur.execute(
                            "DELETE FROM email_tracking WHERE opened_at >= %s AND opened_at < %s",
                            (day, next_day),
                        )
                        day_del = int(cur.rowcount or 0)
                        conn.commit()
                        agg_rows += day_agg
                        del_rows += day_del
                    except Exception:
                        conn.rollback()
                        raise
            summary["Agregación diaria de email_tracking > 180 días en email_tracking_daily"] = agg_rows
            summary["Purga de eventos granulares de email_tracking > 180 días (FUNC-058)"] = del_rows
            print(f"✅ email_tracking > 180 días: {agg_rows} filas agregadas, {del_rows} eventos purgados (atómico por día).")
        except Exception as exc:
            conn.rollback()
            msg = f"email_tracking > 180 días (atómico): {str(exc)[:140]}"
            errors.append(msg)
            print(f"⚠️ {msg}")

        for label, sql in RETENTION_TASKS:
            try:
                count, truncated = _delete_in_chunks(cur, conn, sql)
                summary[label] = count
                suffix = " (TRUNCADO: quedan filas pendientes para siguiente ciclo)" if truncated else ""
                prefix = "⚠️" if truncated else "✅"
                print(f"{prefix} {label}: {count} filas procesadas{suffix}.")
            except Exception as exc:
                conn.rollback()
                msg = f"{label}: {str(exc)[:140]}"
                errors.append(msg)
                print(f"⚠️ {msg}")
        if errors and len(errors) == len(RETENTION_TASKS) + 1:
            raise RuntimeError("Todas las tareas RGPD fallaron: " + " | ".join(errors[:2]))
        return summary
    finally:
        cur.close()
        if own_conn:
            conn.close()


if __name__ == "__main__":
    run_retention_cleanup()
