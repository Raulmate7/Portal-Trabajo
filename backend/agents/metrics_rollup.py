"""Agregador determinista de métricas sin PII/cookies (0 tokens, subproceso del orquestador)."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.db import get_agents_db_connection, load_agent_environment
from logic.runtime_paths import get_runtime_dir

MADRID_TZ = ZoneInfo("Europe/Madrid")


def _upsert_state(cur: Any, key: str, value: str) -> None:
    cur.execute(
        """
        INSERT INTO metrics_ingest_state (state_key, state_value)
        VALUES (%s, %s)
        ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
        """,
        (key, value),
    )


def rollup_daily_analytics(conn: Any) -> dict[str, int]:
    """Consolida analytics_events_raw en tablas diarias agregadas y purga crudos > 30 días."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO analytics_daily_pages (metric_date, path, route_group, views, unique_visitors, apply_clicks, cta_clicks)
            SELECT
                DATE(created_at) AS metric_date,
                path,
                MAX(route_group) AS route_group,
                SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS unique_visitors,
                SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks,
                SUM(CASE WHEN event_type = 'cta_click' THEN 1 ELSE 0 END) AS cta_clicks
            FROM analytics_events_raw
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 2 DAY)
            GROUP BY DATE(created_at), path
            ON DUPLICATE KEY UPDATE
                route_group = VALUES(route_group),
                views = VALUES(views),
                unique_visitors = VALUES(unique_visitors),
                apply_clicks = VALUES(apply_clicks),
                cta_clicks = VALUES(cta_clicks)
            """
        )
        pages_rows = int(cur.rowcount or 0)

        cur.execute(
            """
            INSERT INTO analytics_daily_sources (metric_date, source, medium, device_type, country_code, views, unique_visitors)
            SELECT
                DATE(created_at) AS metric_date,
                CASE WHEN utm_source != '' THEN utm_source ELSE referrer_host END AS source,
                utm_medium AS medium,
                device_type,
                country_code,
                COUNT(*) AS views,
                COUNT(DISTINCT visitor_day_hash) AS unique_visitors
            FROM analytics_events_raw
            WHERE event_type = 'pageview'
              AND created_at >= DATE_SUB(CURDATE(), INTERVAL 2 DAY)
            GROUP BY DATE(created_at), source, utm_medium, device_type, country_code
            ON DUPLICATE KEY UPDATE
                views = VALUES(views),
                unique_visitors = VALUES(unique_visitors)
            """
        )
        sources_rows = int(cur.rowcount or 0)

        cur.execute(
            """
            INSERT INTO analytics_daily_searches (metric_date, query_norm, searches_count, zero_results_count)
            SELECT
                DATE(created_at) AS metric_date,
                LEFT(COALESCE(entity_slug, ''), 160) AS query_norm,
                COUNT(*) AS searches_count,
                SUM(CASE WHEN search_zero_results THEN 1 ELSE 0 END) AS zero_results_count
            FROM analytics_events_raw
            WHERE event_type = 'search'
              AND entity_slug IS NOT NULL
              AND entity_slug != ''
              AND created_at >= DATE_SUB(CURDATE(), INTERVAL 2 DAY)
            GROUP BY DATE(created_at), query_norm
            ON DUPLICATE KEY UPDATE
                searches_count = VALUES(searches_count),
                zero_results_count = VALUES(zero_results_count)
            """
        )
        searches_rows = int(cur.rowcount or 0)

        cur.execute(
            "DELETE FROM analytics_events_raw WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)"
        )
        purged_raw = int(cur.rowcount or 0)

        now_iso = datetime.now(MADRID_TZ).isoformat()
        _upsert_state(cur, "last_rollup_at", now_iso)
        _upsert_state(cur, "last_rollup_status", "ok")

    conn.commit()
    return {
        "pages_rows": pages_rows,
        "sources_rows": sources_rows,
        "searches_rows": searches_rows,
        "purged_raw": purged_raw,
    }


def export_ai_snapshot(conn: Any) -> dict[str, Any]:
    """Exporta resumen agregado sin PII (JSON y Markdown) en runtime/metrics/ para consumo de IAs."""
    with conn.cursor() as cur:
        cur.execute("SELECT active_days, total_views, sum_daily_uniques, total_apply_clicks, total_cta_clicks FROM v_ai_overview_30d")
        ov = cur.fetchone() or (0, 0, 0, 0, 0)

        cur.execute("SELECT route_group, path, views_30d, uniques_30d, apply_clicks_30d FROM v_ai_top_pages_30d LIMIT 15")
        top_pages = [
            {
                "route_group": r[0],
                "path": r[1],
                "views_30d": int(r[2] or 0),
                "uniques_30d": int(r[3] or 0),
                "apply_clicks_30d": int(r[4] or 0),
            }
            for r in cur.fetchall()
        ]

        cur.execute("SELECT query_norm, searches_30d, zero_results_30d FROM v_ai_search_gaps_30d LIMIT 10")
        search_gaps = [
            {
                "query": r[0],
                "searches_30d": int(r[1] or 0),
                "zero_results_30d": int(r[2] or 0),
            }
            for r in cur.fetchall()
        ]

        cur.execute("SELECT month_ym, provider, product_line, status, currency, transactions_count, net_cents FROM v_ai_revenue_monthly LIMIT 12")
        revenue = [
            {
                "month": r[0],
                "provider": r[1],
                "product_line": r[2],
                "status": r[3],
                "currency": r[4],
                "transactions": int(r[5] or 0),
                "net_eur": round(int(r[6] or 0) / 100.0, 2),
            }
            for r in cur.fetchall()
        ]

    generated_at = datetime.now(MADRID_TZ).isoformat()
    payload = {
        "generated_at": generated_at,
        "pii_included": False,
        "overview_30d": {
            "active_days": int(ov[0] or 0),
            "total_views": int(ov[1] or 0),
            "sum_daily_uniques": int(ov[2] or 0),
            "total_apply_clicks": int(ov[3] or 0),
            "total_cta_clicks": int(ov[4] or 0),
        },
        "top_pages_30d": top_pages,
        "search_gaps_30d": search_gaps,
        "revenue_monthly": revenue,
    }

    metrics_dir = Path(get_runtime_dir("metrics"))
    (metrics_dir / "latest_summary.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    md_lines = [
        "# Resumen Privado de Métricas (Sin PII)",
        f"- Generado: `{generated_at}`",
        f"- Visitas 30d: **{payload['overview_30d']['total_views']}** · Clics en Aplicar: **{payload['overview_30d']['total_apply_clicks']}**",
        "",
        "## Top Páginas (30d)",
    ]
    if top_pages:
        for idx, p in enumerate(top_pages[:10], start=1):
            md_lines.append(f"{idx}. `{p['path']}` ({p['route_group']}) — {p['views_30d']} vistas, {p['apply_clicks_30d']} clics aplicar")
    else:
        md_lines.append("- Sin datos acumulados todavía (pendiente de activar colector M1/M2).")

    (metrics_dir / "latest_summary.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    return payload


def run_once() -> dict[str, Any]:
    load_agent_environment()
    conn = get_agents_db_connection(autocommit=False)
    try:
        rollup = rollup_daily_analytics(conn)
        snapshot = export_ai_snapshot(conn)
        return {"rollup": rollup, "overview_30d": snapshot["overview_30d"]}
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Rollup determinista de métricas sin PII")
    parser.add_argument("--once", action="store_true", help="Ejecuta rollup, purga 30d y snapshot para IAs")
    args = parser.parse_args(argv)
    if not args.once:
        parser.print_help()
        return 2
    res = run_once()
    print(json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
