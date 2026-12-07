"""Agente 6: Podador Adaptativo SEO (blog_pruner) — Etapa 1 guiada por Search Console."""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta
from typing import Any

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, record_agent_event
from agents.gsc_client import fetch_gsc_editorial_metrics
from agents.scout import trigger_internal_revalidate


MILESTONES = (500, 1500, 5000)


def _title_tokens(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]{4,}", (text or "").lower())}


def _jaccard(a: str, b: str) -> float:
    ta, tb = _title_tokens(a), _title_tokens(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


class BlogPrunerAgent(BaseAgentRunner):
    """Sincroniza Search Console y poda/refresca contenido editorial según madurez (Etapa 1)."""

    agent_key = "blog_pruner"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 6

    def execute(self, context: AgentContext) -> AgentRunResult:
        db_url = build_agent_database_url()
        if db_url:
            os.environ["DATABASE_URL"] = db_url

        conn = context.conn
        gsc_synced = False
        refreshed_requested = 0
        pruned_410 = 0
        merged_301 = 0
        revalidate_paths: list[str] = []

        # 1. Sincronizar Google Search Console (últimos 28 días) si hay credenciales configuradas
        gsc_metrics = None
        try:
            gsc_metrics = fetch_gsc_editorial_metrics(days=28)
        except Exception as exc:
            record_agent_event(
                conn,
                self.agent_key,
                "warn",
                "gsc_sync_error",
                f"Error consultando Search Console API: {str(exc)[:140]}",
                run_id=context.run_id,
                telegram_delivery="queued_window",
            )

        if gsc_metrics:
            gsc_synced = True
            with conn.cursor() as cur:
                for slug, m in gsc_metrics.items():
                    cur.execute(
                        """
                        UPDATE blog_posts
                        SET gsc_impressions_28d = %s,
                            gsc_clicks_28d = %s,
                            gsc_position_28d = %s
                        WHERE slug = %s
                        """,
                        (m.impressions, m.clicks, m.avg_position, slug),
                    )
                    cur.execute(
                        """
                        INSERT INTO blog_post_metrics_daily (slug, metric_date, gsc_impressions, gsc_clicks, gsc_avg_position)
                        VALUES (%s, CURDATE(), %s, %s, %s)
                        ON DUPLICATE KEY UPDATE
                            gsc_impressions = VALUES(gsc_impressions),
                            gsc_clicks = VALUES(gsc_clicks),
                            gsc_avg_position = VALUES(gsc_avg_position)
                        """,
                        (slug, m.impressions, m.clicks, m.avg_position),
                    )

        # 2. Leer todos los posts actuales y detectar si seguimos en Etapa 1 (<1000 clics GSC/mes)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT slug, title, post_type, is_evergreen, is_protected, date,
                       views_count, cta_clicks_count, gsc_impressions_28d, gsc_clicks_28d, gsc_position_28d
                FROM blog_posts
                ORDER BY date DESC
                """
            )
            posts = cur.fetchall()

        total_gsc_clicks = sum(int(r[9] or 0) for r in posts)
        total_views = sum(int(r[6] or 0) for r in posts)
        now = datetime.now()

        # 3. Evaluación adaptativa (Etapa 1 conservadora)
        to_mark_eval: list[str] = []
        non_protected_candidates: list[dict[str, Any]] = []

        for (
            slug,
            title,
            post_type,
            is_evergreen,
            is_protected,
            raw_date,
            views_cnt,
            cta_cnt,
            gsc_imp,
            gsc_clk,
            gsc_pos,
        ) in posts:
            s_slug = str(slug)
            to_mark_eval.append(s_slug)
            if bool(is_protected):
                continue

            eff_type = "news" if (post_type == "news" or s_slug.startswith("tendencias-")) else (
                "evergreen" if (is_evergreen or post_type == "evergreen") else "trends"
            )
            try:
                pub_dt = datetime.strptime(str(raw_date)[:10], "%Y-%m-%d")
            except Exception:
                continue

            age_days = (now - pub_dt).days
            min_age = 60 if eff_type == "news" else 90
            if age_days < min_age:
                continue

            imp = int(gsc_imp or 0)
            clk = int(gsc_clk or 0)
            views = int(views_cnt or 0)
            ctas = int(cta_cnt or 0)
            pos = float(gsc_pos) if gsc_pos is not None else None

            # Regla de oro Etapa 1: si tiene impresiones en Google, JAMÁS se borra
            if imp > 0:
                ctr = (clk / imp) * 100.0
                if imp >= 100 and ((pos is not None and 11.0 <= pos <= 40.0) or ctr < 1.5):
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT 1 FROM agent_content_drafts
                            WHERE slug = %s AND status IN ('pending_judge', 'rewrite_requested')
                            LIMIT 1
                            """,
                            (s_slug,),
                        )
                        already_queued = cur.fetchone() is not None
                        if not already_queued:
                            cur.execute(
                                """
                                INSERT INTO agent_content_drafts (
                                    content_kind, slug, title, excerpt, content_md, judge_rubric_json, status
                                )
                                SELECT 'refresh_rewrite', slug, title, excerpt, content,
                                       %s, 'rewrite_requested'
                                FROM blog_posts WHERE slug = %s LIMIT 1
                                """,
                                (
                                    json.dumps(
                                        {
                                            "requested_by": "blog_pruner",
                                            "impressions": imp,
                                            "ctr_pct": round(ctr, 2),
                                            "avg_position": pos,
                                        },
                                        ensure_ascii=False,
                                    ),
                                    s_slug,
                                ),
                            )
                            refreshed_requested += cur.rowcount or 0
                continue

            # Contenido maduro (>60d noticias) con 0 impresiones en Google y 0 lecturas/clics propios
            if eff_type == "news" and views == 0 and ctas == 0:
                route_prefix = "noticias" if s_slug.startswith("tendencias-") else "blog"
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT IGNORE INTO blog_tombstones (
                            slug, route_prefix, http_action, redirect_to, pruned_reason, pruned_stage
                        ) VALUES (%s, %s, '410', NULL, 'news_60d_zero_impressions_zero_views', 1)
                        """,
                        (s_slug, route_prefix),
                    )
                    cur.execute("DELETE FROM blog_posts WHERE slug = %s", (s_slug,))
                    if cur.rowcount:
                        pruned_410 += 1
                        revalidate_paths.extend([f"/{route_prefix}/{s_slug}", "/noticias", "/blog", "/sitemaps/editorial.xml"])
                continue

            non_protected_candidates.append(
                {"slug": s_slug, "title": str(title), "type": eff_type, "clicks": clk, "views": views}
            )

        # 4. Detección conservadora de canibalización obvia en artículos antiguos no protegidos
        removed_dups: set[str] = set()
        for i, item_a in enumerate(non_protected_candidates):
            if item_a["slug"] in removed_dups:
                continue
            for item_b in non_protected_candidates[i + 1 :]:
                if item_b["slug"] in removed_dups:
                    continue
                if _jaccard(item_a["title"], item_b["title"]) >= 0.78:
                    # Conservar el que tenga más clics/lecturas; redirigir 301 el más débil
                    score_a = (item_a["clicks"] * 10) + item_a["views"]
                    score_b = (item_b["clicks"] * 10) + item_b["views"]
                    winner, loser = (item_a, item_b) if score_a >= score_b else (item_b, item_a)
                    if loser["clicks"] == 0:
                        win_prefix = "noticias" if winner["slug"].startswith("tendencias-") else "blog"
                        lose_prefix = "noticias" if loser["slug"].startswith("tendencias-") else "blog"
                        target_url = f"/{win_prefix}/{winner['slug']}"
                        with conn.cursor() as cur:
                            cur.execute(
                                """
                                INSERT IGNORE INTO blog_tombstones (
                                    slug, route_prefix, http_action, redirect_to, pruned_reason, pruned_stage
                                ) VALUES (%s, %s, '301', %s, %s, 1)
                                """,
                                (loser["slug"], lose_prefix, target_url, f"cannibalization_merge_into:{winner['slug']}"),
                            )
                            cur.execute("DELETE FROM blog_posts WHERE slug = %s", (loser["slug"],))
                            if cur.rowcount:
                                merged_301 += 1
                                removed_dups.add(loser["slug"])
                                revalidate_paths.extend([f"/{lose_prefix}/{loser['slug']}", "/blog", "/noticias", "/sitemaps/editorial.xml"])

        if to_mark_eval:
            ph = ", ".join(["%s"] * len(to_mark_eval))
            with conn.cursor() as cur:
                cur.execute(f"UPDATE blog_posts SET last_pruner_eval_at = NOW() WHERE slug IN ({ph})", tuple(to_mark_eval))

        # 5. Aviso de hitos de tráfico (500 / 1.500 / 5.000 visitas+clics mensuales)
        traffic_metric = max(total_views, total_gsc_clicks)
        reached = [m for m in MILESTONES if traffic_metric >= m]
        if reached:
            top_m = max(reached)
            ev_type = f"seo_milestone_{top_m}"
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM agent_events WHERE event_type = %s LIMIT 1", (ev_type,))
                already_notified = cur.fetchone() is not None
            if not already_notified:
                record_agent_event(
                    conn,
                    self.agent_key,
                    "info",
                    ev_type,
                    f"Hito SEO alcanzado: {traffic_metric} visitas/clics editoriales (umbral {top_m}). Considera pasar a Etapa 2.",
                    details={"traffic_metric": traffic_metric, "total_gsc_clicks_28d": total_gsc_clicks},
                    run_id=context.run_id,
                    telegram_delivery="queued_window",
                )

        revalidated = False
        if revalidate_paths:
            revalidated = trigger_internal_revalidate(list(dict.fromkeys(revalidate_paths)))

        items_failed = 0 if gsc_synced else 1
        return AgentRunResult(
            status="partial" if items_failed else "success",
            items_processed=len(posts),
            items_succeeded=len(posts),
            items_failed=items_failed,
            metrics={
                "gsc_synced": gsc_synced,
                "total_gsc_clicks_28d": total_gsc_clicks,
                "refreshes_requested": refreshed_requested,
                "pruned_410": pruned_410,
                "merged_301": merged_301,
                "revalidated": revalidated,
            },
        )
