"""Agregador determinista de métricas sin PII/cookies (0 tokens, subproceso del orquestador)."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import secrets
import socket
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse, urlsplit
from zoneinfo import ZoneInfo

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import get_agents_db_connection, load_agent_environment
from logic.runtime_paths import get_runtime_dir

MADRID_TZ = ZoneInfo("Europe/Madrid")

_NGINX_LINE_RE = re.compile(
    r'^(\S+) \S+ \S+ \[([^\]]+)\] "([A-Z]+) ([^ ]+) [^"]*" (\d{3}) \S+ "([^"]*)" "([^"]*)"'
)
_BOT_UA_RE = re.compile(
    r"bot|crawl|spider|slurp|bingpreview|headless|playwright|puppeteer|selenium|webdriver|phantomjs|"
    r"curl|wget|python-requests|python-urllib|python/|httpx|aiohttp|go-http-client|node-fetch|undici|axios|got/|"
    r"okhttp|java/|libwww-perl|scrapy|lighthouse|pagespeed|semrush|ahrefs|mj12bot|dotbot|yandex|baiduspider|"
    r"facebookexternalhit|facebook|meta-externalagent|twitterbot|discordbot|telegrambot|slackbot|whatsapp|"
    r"applebot|amazonbot|gptbot|claudebot|oai-searchbot|perplexity|bytespider|petalbot|redditbot|linkedinbot|"
    r"pinterest|uptimerobot|pingdom|statuscake|hetrix|datadog|newrelic|postman|insomnia",
    re.IGNORECASE,
)
_STATIC_EXT_RE = re.compile(
    r"\.(?:css|js|mjs|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|xml|txt|json|pdf)$",
    re.IGNORECASE,
)
_EXCLUDED_PREFIXES = ("/admin", "/api/", "/_next/", "/redirect/", "/sitemaps/")
_EXCLUDED_EXACT = {"/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/feed.xml", "/favicon.ico"}
_MONETIZATION_PATHS = {
    "/publicar-oferta",
    "/precios",
    "/informe-mercado-it",
    "/talento-premium",
    "/publicidad",
    "/afiliados-empresa",
}


def _upsert_state(cur: Any, key: str, value: str) -> None:
    cur.execute(
        """
        INSERT INTO metrics_ingest_state (state_key, state_value)
        VALUES (%s, %s)
        ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
        """,
        (key, value),
    )


def _normalize_path(raw_path: str) -> str:
    clean = (raw_path or "/").split("?", 1)[0].split("#", 1)[0].strip()
    if not clean.startswith("/"):
        return "/"
    while "//" in clean:
        clean = clean.replace("//", "/")
    if len(clean) > 1 and clean.endswith("/"):
        clean = clean.rstrip("/") or "/"
    return clean[:255]


def _is_excluded_path(path: str) -> bool:
    low = path.lower()
    if low in _EXCLUDED_EXACT:
        return True
    if any(low.startswith(p) for p in _EXCLUDED_PREFIXES):
        return True
    if low.endswith("/opengraph-image") or low.endswith("/twitter-image"):
        return True
    if _STATIC_EXT_RE.search(low):
        return True
    return False


def _classify_route_group(path: str) -> str:
    low = path.lower()
    if low in ("/", "/en"):
        return "home"
    if low.startswith("/job/") or low.startswith("/ofertas/"):
        return "job"
    if low.startswith("/blog/") or low.startswith("/noticias/") or low in ("/blog", "/noticias", "/tendencias"):
        return "editorial"
    if low.startswith("/trabajo/") or low.startswith("/trabajo-") or low.startswith("/trabajos/") or low.startswith("/empleo-tech/"):
        return "pseo_jobs"
    if low == "/salarios" or low.startswith("/salarios/"):
        return "salaries"
    if low == "/glosario" or low.startswith("/glosario/"):
        return "glossary"
    if any(low.startswith(p) for p in ("/comparar", "/convertirse", "/entrevistas", "/certificaciones", "/test-nivel")):
        return "resources"
    if low in _MONETIZATION_PATHS:
        return "monetization"
    return "other"


def _classify_device(ua: str) -> str:
    low = (ua or "").lower()
    if not low:
        return "unknown"
    if any(k in low for k in ("ipad", "tablet", "playbook", "silk")) or ("android" in low and "mobile" not in low):
        return "tablet"
    if any(k in low for k in ("mobi", "iphone", "ipod", "windows phone")):
        return "mobile"
    if any(k in low for k in ("windows", "macintosh", "linux", "x11", "cros")):
        return "desktop"
    return "unknown"


def _normalize_referrer(raw_ref: str) -> str:
    if not raw_ref or raw_ref == "-":
        return "direct"
    try:
        host = (urlparse(raw_ref).hostname or "").lower().removeprefix("www.")
    except Exception:
        return "direct"
    if not host or host == "portalempleoit.com" or host.endswith(".portalempleoit.com"):
        return "direct"
    if host == "google.com" or host.startswith("google.") or host.endswith(".google.com"):
        return "google"
    if "bing.com" in host:
        return "bing"
    if host in ("t.co", "x.com") or host.endswith("twitter.com"):
        return "x"
    if "linkedin.com" in host or host == "lnkd.in":
        return "linkedin"
    if host == "t.me" or "telegram." in host:
        return "telegram"
    return host[:120]


def _normalize_search_query(raw_q: str) -> str | None:
    q = re.sub(r"\s+", " ", (raw_q or "").lower()).strip()[:160]
    if len(q) < 2 or "@" in q or q.startswith("http://") or q.startswith("https://"):
        return None
    return q


def _iter_nginx_lines(log_dir: Path):
    if not log_dir.is_dir():
        return
    files = sorted(log_dir.glob("access.log*"))
    for fp in files:
        if not fp.is_file():
            continue
        try:
            if fp.suffix == ".gz":
                with gzip.open(fp, "rt", encoding="utf-8", errors="ignore") as fh:
                    yield from fh
            else:
                with fp.open("r", encoding="utf-8", errors="ignore") as fh:
                    yield from fh
        except OSError:
            continue


def backfill_nginx_logs(
    conn: Any,
    days: int = 14,
    log_dir: str = "/var/log/nginx",
    force: bool = False,
) -> dict[str, Any]:
    """Importa de forma idempotente y sin PII los últimos N días de access.log de Nginx."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT state_value FROM metrics_ingest_state WHERE state_key = 'nginx_backfill_v1_done' LIMIT 1"
        )
        row = cur.fetchone()
        if row and row[0] and not force:
            return {"skipped": True, "reason": "already_done", "done_at": row[0]}

    now_madrid = datetime.now(MADRID_TZ)
    cutoff = now_madrid - timedelta(days=days)
    ephemeral_salt = secrets.token_hex(16)

    page_counts: dict[tuple[str, str], dict[str, Any]] = {}
    source_counts: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    search_counts: dict[tuple[str, str], int] = defaultdict(int)
    parsed_lines = 0

    for line in _iter_nginx_lines(Path(log_dir)):
        m = _NGINX_LINE_RE.match(line)
        if not m:
            continue
        ip, ts_raw, method, target, status, ref_raw, ua = m.groups()
        if method != "GET" or status not in ("200", "304"):
            continue
        if len(ua.strip()) < 10 or _BOT_UA_RE.search(ua):
            continue

        try:
            dt = datetime.strptime(ts_raw, "%d/%b/%Y:%H:%M:%S %z").astimezone(MADRID_TZ)
        except ValueError:
            continue
        if dt < cutoff:
            continue

        split = urlsplit(target)
        path = _normalize_path(split.path)
        if _is_excluded_path(path):
            continue

        qs = parse_qs(split.query, keep_blank_values=False)
        # Ignorar prefetches internos de Next.js App Router (?_rsc=...) que no son visitas reales
        if "_rsc" in qs:
            continue

        parsed_lines += 1
        date_str = dt.strftime("%Y-%m-%d")
        route_group = _classify_route_group(path)
        visitor_hash = hashlib.sha256(f"{ip}|{ua[:160]}|{date_str}|{ephemeral_salt}".encode("utf-8")).hexdigest()

        pkey = (date_str, path)
        if pkey not in page_counts:
            page_counts[pkey] = {"route_group": route_group, "views": 0, "uniques": set()}
        page_counts[pkey]["views"] += 1
        page_counts[pkey]["uniques"].add(visitor_hash)

        utm_source = re.sub(r"[^a-z0-9._-]", "", (qs.get("utm_source", [""])[0] or "").lower())[:80]
        utm_medium = re.sub(r"[^a-z0-9._-]", "", (qs.get("utm_medium", [""])[0] or "").lower())[:80]
        source = utm_source or _normalize_referrer(ref_raw)
        device = _classify_device(ua)

        skey = (date_str, source, utm_medium, device)
        if skey not in source_counts:
            source_counts[skey] = {"views": 0, "uniques": set()}
        source_counts[skey]["views"] += 1
        source_counts[skey]["uniques"].add(visitor_hash)

        if "q" in qs and qs["q"]:
            q_norm = _normalize_search_query(qs["q"][0])
            if q_norm:
                search_counts[(date_str, q_norm)] += 1

    with conn.cursor() as cur:
        for (date_str, path), info in page_counts.items():
            cur.execute(
                """
                INSERT INTO analytics_daily_pages (metric_date, path, route_group, views, unique_visitors)
                VALUES (%s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    route_group = VALUES(route_group),
                    views = GREATEST(views, VALUES(views)),
                    unique_visitors = GREATEST(unique_visitors, VALUES(unique_visitors))
                """,
                (date_str, path, info["route_group"], info["views"], len(info["uniques"])),
            )

        for (date_str, source, medium, device), info in source_counts.items():
            cur.execute(
                """
                INSERT INTO analytics_daily_sources (metric_date, source, medium, device_type, country_code, views, unique_visitors)
                VALUES (%s, %s, %s, %s, 'XX', %s, %s)
                ON DUPLICATE KEY UPDATE
                    views = GREATEST(views, VALUES(views)),
                    unique_visitors = GREATEST(unique_visitors, VALUES(unique_visitors))
                """,
                (date_str, source, medium, device, info["views"], len(info["uniques"])),
            )

        for (date_str, q_norm), cnt in search_counts.items():
            cur.execute(
                """
                INSERT INTO analytics_daily_searches (metric_date, query_norm, searches_count, zero_results_count)
                VALUES (%s, %s, %s, 0)
                ON DUPLICATE KEY UPDATE
                    searches_count = GREATEST(searches_count, VALUES(searches_count))
                """,
                (date_str, q_norm, cnt),
            )

        _upsert_state(cur, "nginx_backfill_v1_done", now_madrid.isoformat())

    conn.commit()
    return {
        "skipped": False,
        "parsed_requests": parsed_lines,
        "daily_page_rows": len(page_counts),
        "daily_source_rows": len(source_counts),
        "daily_search_rows": len(search_counts),
    }


def rollup_daily_analytics(conn: Any) -> dict[str, int]:
    """Consolida analytics_events_raw en tablas diarias agregadas y purga crudos > 30 días."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO analytics_daily_pages (metric_date, path, route_group, views, unique_visitors, apply_clicks, cta_clicks, ad_impressions, checkout_starts)
            SELECT
                DATE(created_at) AS metric_date,
                path,
                MAX(route_group) AS route_group,
                SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS unique_visitors,
                SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks,
                SUM(CASE WHEN event_type = 'cta_click' THEN 1 ELSE 0 END) AS cta_clicks,
                SUM(CASE WHEN event_type = 'ad_impression' THEN 1 ELSE 0 END) AS ad_impressions,
                SUM(CASE WHEN event_type = 'checkout_start' THEN 1 ELSE 0 END) AS checkout_starts
            FROM analytics_events_raw
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 2 DAY)
            GROUP BY DATE(created_at), path
            ON DUPLICATE KEY UPDATE
                route_group = VALUES(route_group),
                views = GREATEST(views, VALUES(views)),
                unique_visitors = GREATEST(unique_visitors, VALUES(unique_visitors)),
                apply_clicks = VALUES(apply_clicks),
                cta_clicks = VALUES(cta_clicks),
                ad_impressions = VALUES(ad_impressions),
                checkout_starts = GREATEST(checkout_starts, VALUES(checkout_starts))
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
                views = GREATEST(views, VALUES(views)),
                unique_visitors = GREATEST(unique_visitors, VALUES(unique_visitors))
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
                searches_count = GREATEST(searches_count, VALUES(searches_count)),
                zero_results_count = VALUES(zero_results_count)
            """
        )
        searches_rows = int(cur.rowcount or 0)

        purged_raw = 0
        for _ in range(40):
            cur.execute(
                "DELETE FROM analytics_events_raw WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) LIMIT 5000"
            )
            deleted_batch = int(cur.rowcount or 0)
            purged_raw += deleted_batch
            conn.commit()
            if deleted_batch < 5000:
                break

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

        catalog_health: dict[str, Any] = {}
        try:
            cur.execute(
                """
                SELECT COUNT(*),
                       SUM(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR) THEN 1 ELSE 0 END),
                       SUM(CASE WHEN salary_min IS NOT NULL OR salary_max IS NOT NULL THEN 1 ELSE 0 END),
                       SUM(CASE WHEN enriched_at IS NOT NULL THEN 1 ELSE 0 END)
                FROM jobs
                WHERE is_active = 1
                """
            )
            cat_row = cur.fetchone()
            if cat_row and cat_row[0] is not None:
                active_total = int(cat_row[0] or 0)
                with_sal = int(cat_row[2] or 0)
                enriched = int(cat_row[3] or 0)
                catalog_health = {
                    "active_jobs": active_total,
                    "jobs_last_24h": int(cat_row[1] or 0),
                    "salary_coverage_pct": round((with_sal / active_total) * 100, 1) if active_total else 0.0,
                    "enriched_coverage_pct": round((enriched / active_total) * 100, 1) if active_total else 0.0,
                }
        except Exception:
            catalog_health = {}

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
        "catalog_health": catalog_health,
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


def recompute_clean_analytics(conn: Any, days: int = 365) -> dict[str, Any]:
    """Limpia agregados diarios (vía UPDATE compatible con portal_agents) y reconstruye solo desde analytics_events_raw."""
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE analytics_daily_pages SET views = 0, unique_visitors = 0, apply_clicks = 0, cta_clicks = 0, ad_impressions = 0 WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL %s DAY)",
            (days,),
        )
        cur.execute(
            "UPDATE analytics_daily_sources SET views = 0, unique_visitors = 0 WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL %s DAY)",
            (days,),
        )
        cur.execute(
            "UPDATE analytics_daily_searches SET searches_count = 0, zero_results_count = 0 WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL %s DAY)",
            (days,),
        )
        cur.execute(
            """
            INSERT INTO analytics_daily_pages (metric_date, path, route_group, views, unique_visitors, apply_clicks, cta_clicks, ad_impressions)
            SELECT
                DATE(created_at) AS metric_date,
                path,
                MAX(route_group) AS route_group,
                SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS unique_visitors,
                SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks,
                SUM(CASE WHEN event_type = 'cta_click' THEN 1 ELSE 0 END) AS cta_clicks,
                SUM(CASE WHEN event_type = 'ad_impression' THEN 1 ELSE 0 END) AS ad_impressions
            FROM analytics_events_raw
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL %s DAY)
            GROUP BY DATE(created_at), path
            ON DUPLICATE KEY UPDATE
                route_group = VALUES(route_group),
                views = VALUES(views),
                unique_visitors = VALUES(unique_visitors),
                apply_clicks = VALUES(apply_clicks),
                cta_clicks = VALUES(cta_clicks),
                ad_impressions = VALUES(ad_impressions)
            """,
            (days,),
        )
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
              AND created_at >= DATE_SUB(CURDATE(), INTERVAL %s DAY)
            GROUP BY DATE(created_at), source, utm_medium, device_type, country_code
            ON DUPLICATE KEY UPDATE
                views = VALUES(views),
                unique_visitors = VALUES(unique_visitors)
            """,
            (days,),
        )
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
              AND created_at >= DATE_SUB(CURDATE(), INTERVAL %s DAY)
            GROUP BY DATE(created_at), query_norm
            ON DUPLICATE KEY UPDATE
                searches_count = VALUES(searches_count),
                zero_results_count = VALUES(zero_results_count)
            """,
            (days,),
        )
    conn.commit()
    snapshot = export_ai_snapshot(conn)
    return {"recomputed_days": days, "source": "analytics_events_raw_only", "overview_30d": snapshot["overview_30d"]}


def _redis_exec(redis_url: str, command: list[str]) -> Any:
    """Cliente RESP2 mínimo con stdlib para volcado batch de impresiones Redis -> MySQL."""
    parsed = urlparse(redis_url)
    host = parsed.hostname or "127.0.0.1"
    port = int(parsed.port or 6379)
    with socket.create_connection((host, port), timeout=1.5) as sock:
        sock.settimeout(1.5)
        f = sock.makefile("rwb")

        def send(parts: list[str]) -> Any:
            buf = [f"*{len(parts)}\r\n".encode("utf-8")]
            for p in parts:
                b = str(p).encode("utf-8")
                buf.append(f"${len(b)}\r\n".encode("utf-8") + b + b"\r\n")
            f.write(b"".join(buf))
            f.flush()
            return read_resp()

        def read_resp() -> Any:
            line = f.readline()
            if not line:
                return None
            prefix = line[:1]
            payload = line[1:-2]
            if prefix == b"+":
                return payload.decode("utf-8", errors="replace")
            if prefix == b":":
                return int(payload)
            if prefix == b"-":
                raise RuntimeError(payload.decode("utf-8", errors="replace"))
            if prefix == b"$":
                size = int(payload)
                if size == -1:
                    return None
                data = f.read(size)
                f.read(2)
                return data.decode("utf-8", errors="replace")
            if prefix == b"*":
                count = int(payload)
                if count == -1:
                    return None
                return [read_resp() for _ in range(count)]
            return None

        if parsed.password:
            send(["AUTH", *( [parsed.username, parsed.password] if parsed.username else [parsed.password] )])
        return send(command)


def flush_redis_job_impressions(conn: Any) -> int:
    """Vuelca incrementos Redis `analytics:job_impressions` a `jobs.impressions_count` sin pérdida ante fallos (R3-M10-009)."""
    import logging

    logger = logging.getLogger("portal.metrics_rollup")
    redis_url = (os.getenv("REDIS_URL") or "").strip()
    if not redis_url:
        return 0

    keys_to_flush: list[str] = []
    # 1. Recuperar claves previas pendientes con SCAN (nunca KEYS)
    try:
        cursor = "0"
        for _ in range(50):
            scan_res = _redis_exec(redis_url, ["SCAN", cursor, "MATCH", "analytics:job_impressions:flushing:*", "COUNT", "50"])
            if not isinstance(scan_res, list) or len(scan_res) < 2:
                break
            cursor = str(scan_res[0] or "0")
            batch = scan_res[1] if isinstance(scan_res[1], list) else []
            for k in batch:
                if k and k not in keys_to_flush:
                    keys_to_flush.append(str(k))
            if cursor == "0":
                break
    except Exception as scan_err:
        logger.warning("No se pudo escanear claves flushing pendientes de impresiones: %s", scan_err)

    # 2. Renombrar la clave activa actual con TTL de seguridad de 24h
    tmp_key = f"analytics:job_impressions:flushing:{int(datetime.now().timestamp())}"
    try:
        _redis_exec(redis_url, ["RENAME", "analytics:job_impressions", tmp_key])
        _redis_exec(redis_url, ["EXPIRE", tmp_key, "86400"])
        if tmp_key not in keys_to_flush:
            keys_to_flush.append(tmp_key)
    except RuntimeError as exc:
        if "no such key" not in str(exc).lower():
            logger.warning("Error renombrando analytics:job_impressions: %s", exc)
    except Exception as exc:
        logger.warning("Error preparando flush de impresiones Redis: %s", exc)

    total_flushed = 0
    for key in keys_to_flush:
        updates: list[tuple[int, int]] = []
        try:
            raw = _redis_exec(redis_url, ["HGETALL", key]) or []
            for idx in range(0, len(raw) - 1, 2):
                job_id_str = str(raw[idx] or "").strip()
                inc_str = str(raw[idx + 1] or "").strip()
                if job_id_str.isdigit() and inc_str.isdigit():
                    inc = int(inc_str)
                    if inc > 0:
                        updates.append((inc, int(job_id_str)))
            if updates:
                with conn.cursor() as cur:
                    cur.executemany(
                        "UPDATE jobs SET impressions_count = COALESCE(impressions_count, 0) + %s WHERE id = %s",
                        updates,
                    )
                conn.commit()
            _redis_exec(redis_url, ["DEL", key])
            total_flushed += len(updates)
        except Exception as exc:
            try:
                conn.rollback()
            except Exception:
                pass
            logger.warning(
                "Error volcando impresiones desde %s (%d ofertas pendientes; clave preservada para reintento): %s",
                key,
                len(updates),
                exc,
            )
    return total_flushed


def _record_rollup_run(
    conn: Any,
    started_at: datetime,
    duration_ms: int,
    status: str,
    res: dict[str, Any],
    error_trace: str | None = None,
) -> None:
    """Registra la ejecución de metrics_rollup en agent_runs para observabilidad homogénea (M08-015)."""
    try:
        rollup = res.get("rollup") or {}
        processed = int(rollup.get("pages_rows", 0)) + int(rollup.get("sources_rows", 0)) + int(rollup.get("searches_rows", 0))
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO agent_runs (
                    agent_key, trigger_type, started_at, finished_at, duration_ms,
                    status, items_processed, items_succeeded, items_failed, error_trace, metrics_json
                ) VALUES (
                    'metrics_rollup', 'schedule', %s, %s, %s,
                    %s, %s, %s, %s, %s, %s
                )
                """,
                (
                    started_at.replace(tzinfo=None),
                    datetime.now(MADRID_TZ).replace(tzinfo=None),
                    max(0, int(duration_ms)),
                    status,
                    processed,
                    processed if status == "success" else 0,
                    0 if status == "success" else 1,
                    error_trace[:500] if error_trace else None,
                    json.dumps(res, ensure_ascii=False, default=str)[:4000],
                ),
            )
        conn.commit()
    except Exception:
        pass


class MetricsRollupAgent(BaseAgentRunner):
    """Wrapper BaseAgentRunner para rollup determinista de métricas sin PII (M08-015)."""

    agent_key = "metrics_rollup"
    lock_ttl_seconds = 300
    default_max_runs_per_day = 24

    def execute(self, context: AgentContext) -> AgentRunResult:
        flushed_impressions = flush_redis_job_impressions(context.conn)
        rollup = rollup_daily_analytics(context.conn)
        snapshot = export_ai_snapshot(context.conn)
        processed = (
            int(rollup.get("pages_rows", 0))
            + int(rollup.get("sources_rows", 0))
            + int(rollup.get("searches_rows", 0))
        )
        return AgentRunResult(
            status="success",
            items_processed=processed,
            items_succeeded=processed,
            metrics={
                "flushed_redis_job_impressions": flushed_impressions,
                "rollup": rollup,
                "overview_30d": snapshot.get("overview_30d", {}),
            },
        )


def run_once(backfill: bool = False, force_backfill: bool = False) -> dict[str, Any]:
    load_agent_environment()
    conn = get_agents_db_connection(autocommit=False)
    started_at = datetime.now(MADRID_TZ)
    try:
        flushed_impressions = flush_redis_job_impressions(conn)
        backfill_res = (
            backfill_nginx_logs(conn, days=14, force=force_backfill)
            if backfill
            else {"skipped": True, "reason": "disabled_for_accuracy"}
        )
        rollup = rollup_daily_analytics(conn)
        snapshot = export_ai_snapshot(conn)
        res = {
            "flushed_redis_job_impressions": flushed_impressions,
            "backfill": backfill_res,
            "rollup": rollup,
            "overview_30d": snapshot["overview_30d"],
        }
        dur_ms = int((datetime.now(MADRID_TZ) - started_at).total_seconds() * 1000)
        _record_rollup_run(conn, started_at, dur_ms, "success", res)
        return res
    except Exception as exc:
        dur_ms = int((datetime.now(MADRID_TZ) - started_at).total_seconds() * 1000)
        _record_rollup_run(conn, started_at, dur_ms, "error", {}, error_trace=str(exc))
        raise
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Rollup determinista de métricas sin PII")
    parser.add_argument("--once", action="store_true", help="Ejecuta rollup, purga 30d y snapshot")
    parser.add_argument("--backfill-nginx", action="store_true", help="Ejecuta importación manual de los últimos 14 días de Nginx")
    parser.add_argument("--force-backfill", action="store_true", help="Fuerza reimportación idempotente de Nginx")
    parser.add_argument("--recompute-clean", action="store_true", help="Limpia agregados inflados y reconstruye solo con eventos JS reales")
    args = parser.parse_args(argv)
    if args.recompute_clean:
        load_agent_environment()
        conn = get_agents_db_connection(autocommit=False)
        try:
            print(json.dumps(recompute_clean_analytics(conn), ensure_ascii=False))
        finally:
            conn.close()
        return 0
    if not args.once and not args.backfill_nginx:
        parser.print_help()
        return 2
    res = run_once(backfill=bool(args.backfill_nginx), force_backfill=args.force_backfill)
    print(json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
