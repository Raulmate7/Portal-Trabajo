"""Agente 6: Podador Adaptativo SEO (blog_pruner) — Etapa 1 guiada por Search Console."""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, enqueue_agent_trigger, record_agent_event
from agents.gsc_client import fetch_gsc_editorial_metrics, fetch_gsc_spain_opportunities
from agents.scout import trigger_internal_revalidate
from logic.runtime_paths import get_runtime_dir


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
        spain_opps_slugs: set[str] = set()
        spain_opps_count = 0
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

        # 1b. Sincronizar oportunidades España (pos 4–30) y guardar snapshot sin PII en runtime dir
        try:
            spain_opps = fetch_gsc_spain_opportunities(days=28, min_impressions=50, min_pos=4.0, max_pos=30.0)
            if spain_opps is not None:
                spain_opps_count = len(spain_opps)
                seo_dir = get_runtime_dir("seo")
                out_path = os.path.join(seo_dir, "gsc_spain_opportunities.json")
                tmp_path = f"{out_path}.tmp"
                with open(tmp_path, "w", encoding="utf-8") as fh:
                    json.dump(
                        {
                            "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                            "country": "esp",
                            "items": spain_opps,
                        },
                        fh,
                        ensure_ascii=False,
                    )
                os.replace(tmp_path, out_path)
                for item in spain_opps:
                    p = str(item.get("path") or "")
                    if p.startswith("/blog/") or p.startswith("/noticias/"):
                        parts = [seg for seg in p.strip("/").split("/") if seg]
                        if len(parts) >= 2:
                            spain_opps_slugs.add(parts[1].lower())
        except Exception:
            pass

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
                       views_count, cta_clicks_count, gsc_impressions_28d, gsc_clicks_28d, gsc_position_28d,
                       last_refreshed_at, refresh_count
                FROM blog_posts
                ORDER BY date DESC
                """
            )
            posts = cur.fetchall()

        total_gsc_clicks = sum(int(r[9] or 0) for r in posts)
        total_views = sum(int(r[6] or 0) for r in posts)
        stage = 2 if total_gsc_clicks >= 1000 else 1
        now = datetime.now()

        # 3. Evaluación adaptativa (Etapa 1 conservadora; Etapa 2 >=1000 clics/mes poda zombis >120d)
        to_mark_eval: list[str] = []
        non_protected_candidates: list[dict[str, Any]] = []

        for row in posts:
            (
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
            ) = row[:11]
            last_refreshed_at = row[11] if len(row) > 11 else None
            refresh_count = int(row[12] or 0) if len(row) > 12 else 0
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
                is_spain_opp = s_slug.lower() in spain_opps_slugs
                if is_spain_opp or (imp >= 100 and ((pos is not None and 11.0 <= pos <= 40.0) or ctr < 1.5)):
                    # M08-029: Cooldown de 35 días y máximo 3 reescrituras automáticas por artículo
                    if refresh_count >= 3:
                        continue
                    if last_refreshed_at is not None:
                        ref_dt: datetime | None = None
                        if isinstance(last_refreshed_at, datetime):
                            ref_dt = last_refreshed_at.replace(tzinfo=None)
                        else:
                            try:
                                ref_dt = datetime.fromisoformat(str(last_refreshed_at).replace("Z", "")[:19])
                            except Exception:
                                ref_dt = None
                        if ref_dt is not None and (now - ref_dt).days < 35:
                            continue
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT 1 FROM agent_content_drafts
                            WHERE slug = %s
                              AND (
                                status IN ('pending_judge', 'rewrite_requested')
                                OR (status = 'rejected_quality' AND created_at >= NOW() - INTERVAL 35 DAY)
                              )
                            LIMIT 1
                            """,
                            (s_slug,),
                        )
                        already_queued = cur.fetchone() is not None
                        cur.execute(
                            """
                            SELECT COUNT(*) FROM agent_content_drafts
                            WHERE slug = %s AND content_kind = 'refresh_rewrite'
                            """,
                            (s_slug,),
                        )
                        prior_cnt_row = cur.fetchone()
                        prior_refresh_attempts = int(prior_cnt_row[0] or 0) if prior_cnt_row else 0
                        if not already_queued and prior_refresh_attempts < 3:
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

            # Contenido maduro (>60d noticias, o Etapa 2 >=120d con <20 imp y 0 clics/lecturas)
            is_dead_stage1_news = eff_type == "news" and views == 0 and ctas == 0 and imp == 0
            is_dead_stage2_zombie = stage == 2 and age_days >= 120 and imp < 20 and clk == 0 and views == 0 and ctas == 0
            if is_dead_stage1_news or is_dead_stage2_zombie:
                route_prefix = "noticias" if s_slug.startswith("tendencias-") else "blog"
                pruned_reason = "news_60d_zero_impressions_zero_views" if is_dead_stage1_news else "stage2_zombie_120d_low_imp"
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT IGNORE INTO blog_tombstones (
                            slug, route_prefix, http_action, redirect_to, pruned_reason, pruned_stage
                        ) VALUES (%s, %s, '410', NULL, %s, %s)
                        """,
                        (s_slug, route_prefix, pruned_reason, stage),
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
                                ) VALUES (%s, %s, '301', %s, %s, %s)
                                """,
                                (loser["slug"], lose_prefix, target_url, f"cannibalization_merge_into:{winner['slug']}", stage),
                            )
                            cur.execute("DELETE FROM blog_posts WHERE slug = %s", (loser["slug"],))
                            if cur.rowcount:
                                merged_301 += 1
                                removed_dups.add(loser["slug"])
                                revalidate_paths.extend([f"/{lose_prefix}/{loser['slug']}", "/blog", "/noticias", "/sitemaps/editorial.xml"])

        if refreshed_requested > 0 and context.trigger_type != "autofix_dryrun":
            try:
                enqueue_agent_trigger(conn, "seo_writer", self.agent_key, reason="pruner_refresh_requested")
            except Exception:
                pass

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
                "stage": stage,
                "gsc_synced": gsc_synced,
                "total_gsc_clicks_28d": total_gsc_clicks,
                "refreshes_requested": refreshed_requested,
                "pruned_410": pruned_410,
                "merged_301": merged_301,
                "spain_opportunities": spain_opps_count,
                "revalidated": revalidated,
            },
        )
