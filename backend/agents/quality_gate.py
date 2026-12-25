"""Agente 5: Validador / Juez IA (quality_gate) — Artículos >=85/100 y Cuarentena anti-falsos-negativos."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, Optional
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel, Field, field_validator

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, enqueue_agent_trigger, record_agent_event, resolve_pending_agent_events
from agents.llm_router import (
    PROFILE_CALIBRATED_JUDGE,
    FreeLLMRouter,
    wrap_untrusted_input,
)
from agents.scout import trigger_internal_revalidate
from logic.privacy import sanitize_markdown_draft
from logic.slug import get_job_slug
from logic.ssrf import is_safe_public_url, safe_http_get, safe_http_head

MADRID_TZ = ZoneInfo("Europe/Madrid")

BACKEND_DIR = Path(__file__).resolve().parents[1]


MIN_PUBLISH_SCORE = 85
REWRITE_MIN_SCORE = 65
CONTENT_MIN_WORDS: dict[str, int] = {
    "news_post": 350,
    "evergreen_guide": 750,
    "trends_report": 750,
    "refresh_rewrite": 600,
}
URL_SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "cutt.ly", "goo.gl", "ow.ly", "is.gd"}
FORBIDDEN_SCAM_RE = re.compile(
    r"\b(telegram\s+vip|hazte\s+rico|cripto\s+inversion|pago\s+previo|solo\s+chicas|solo\s+hombres|menor\s+de\s+30)\b",
    re.IGNORECASE,
)
INTERNAL_PATH_RE = re.compile(r"\]\((/[a-zA-Z0-9_/?=&%-]+)\)")


class FallbackJudgePayload(BaseModel):
    score_0_100: int = Field(ge=0, le=100)
    is_spam_or_plagiarism: bool = False
    is_legit_it_job: bool = True
    reason: str = Field(max_length=250)

    @field_validator("reason", mode="before")
    @classmethod
    def _truncate_reason(cls, val: Any) -> str:
        return str(val or "").strip()[:250]


def _jaccard_similarity(text_a: str, text_b: str) -> float:
    toks_a = {w for w in re.findall(r"[a-z0-9]{3,}", (text_a or "").lower())}
    toks_b = {w for w in re.findall(r"[a-z0-9]{3,}", (text_b or "").lower())}
    if not toks_a or not toks_b:
        return 0.0
    return len(toks_a & toks_b) / len(toks_a | toks_b)


def deterministic_article_checks(
    conn: Any,
    content_kind: str,
    slug: str,
    title: str,
    content_md: str,
) -> tuple[bool, dict[str, Any]]:
    """Valida higiene HTML, extensión mínima, interlinking activo y anti-canibalización."""
    words = len(re.findall(r"\S+", content_md or ""))
    min_words = CONTENT_MIN_WORDS.get(content_kind, 750)
    internal_links = INTERNAL_PATH_RE.findall(content_md or "")

    verified_links: list[str] = []
    with conn.cursor() as cur:
        cur.execute("SELECT slug FROM seo_category_metrics WHERE active_count > 0")
        active_sector_slugs = {str(r[0]) for r in cur.fetchall()}

        for path in internal_links:
            base_path = path.split("?")[0].rstrip("/")
            if base_path in ("/salarios", "/trabajos/informatica-tecnologia", "/empresas", "/comparar"):
                verified_links.append(base_path)
            elif base_path.startswith("/trabajos/"):
                sec = base_path.split("/trabajos/", 1)[1].strip("/")
                if sec in active_sector_slugs:
                    verified_links.append(base_path)

        cur.execute("SELECT slug, title FROM blog_posts WHERE slug != %s ORDER BY date DESC LIMIT 400", (slug,))
        existing_posts = cur.fetchall()

    max_sim = 0.0
    most_similar_slug = None
    for ex_slug, ex_title in existing_posts:
        sim = max(_jaccard_similarity(title, str(ex_title)), _jaccard_similarity(slug, str(ex_slug)))
        if sim > max_sim:
            max_sim = round(sim, 3)
            most_similar_slug = str(ex_slug)

    faq_count = len(re.findall(r"^#{2,3}\s+.*\?\s*$", content_md or "", re.MULTILINE))
    has_ai_act_notice = "2024/1689" in (content_md or "")
    warnings: list[str] = []
    if words < min_words:
        warnings.append(f"Ampliar contenido a >= {min_words} palabras (actual: {words}).")
    if len(verified_links) < 1:
        warnings.append("Añadir al menos 1 enlace interno verificado (/trabajos/... o /salarios).")
    if max_sim >= 0.70:
        warnings.append(f"Diferenciar enfoque respecto a `{most_similar_slug}` (similitud={max_sim}).")
    if faq_count < 2:
        warnings.append("Incluir al menos 2 preguntas FAQ H2/H3 terminadas en '?' para FAQPage.")
    if not has_ai_act_notice:
        warnings.append("Incluir nota de transparencia Art. 50 Reglamento (UE) 2024/1689.")

    passed = (
        words >= min_words
        and len(verified_links) >= 1
        and max_sim < 0.70
        and "<script" not in (content_md or "").lower()
    )
    return passed, {
        "words": words,
        "min_words": min_words,
        "verified_internal_links": verified_links,
        "max_title_similarity": max_sim,
        "similar_slug": most_similar_slug,
        "faq_count": faq_count,
        "has_ai_act_notice": has_ai_act_notice,
        "warnings": warnings,
        "actionable_feedback": " ".join(warnings),
    }


def classify_free_job_checks(title: str, description: str, url_source: str, salary: str) -> tuple[str, str]:
    """Evalúa oferta gratuita devolviendo ('ok' | 'transient' | 'fail', motivo) sin cuarentenar por fallos HTTP transitorios."""
    if FORBIDDEN_SCAM_RE.search(f"{title} {description}"):
        return "fail", "Contenido bloqueado por patrón de estafa o discriminación Ley 15/2022"
    if not url_source or not is_safe_public_url(url_source, resolve_dns=True):
        return "fail", "URL de candidatura inválida o bloqueada por filtro anti-SSRF"
    host = (urlparse(url_source).hostname or "").lower()
    if any(host == sh or host.endswith(f".{sh}") for sh in URL_SHORTENERS):
        return "fail", f"Acortador de URL no permitido ({host})"
    try:
        resp = safe_http_head(url_source, timeout=(4, 6), max_redirects=3)
        if resp.status_code in (403, 405, 501):
            resp = safe_http_get(
                url_source,
                headers={"Range": "bytes=0-2048"},
                timeout=(4, 6),
                max_bytes=256 * 1024,
                max_redirects=3,
            )
        if resp.status_code in (429, 500, 502, 503, 504):
            return "transient", f"URL candidatura con respuesta transitoria (HTTP {resp.status_code})"
        if not (200 <= resp.status_code < 400):
            return "fail", f"URL candidatura no responde 200 (HTTP {resp.status_code})"
    except (httpx.TimeoutException, httpx.TransportError) as exc:
        return "transient", f"Error de red transitorio al comprobar URL: {str(exc)[:80]}"
    except Exception as exc:
        return "transient", f"Fallo temporal verificando URL: {str(exc)[:80]}"
    if os.getenv("QUALITY_REQUIRE_SALARY", "").strip().lower() == "true" and not (salary or "").strip():
        return "fail", "Falta banda salarial orientativa"
    return "ok", "ok"


def deterministic_free_job_checks(title: str, description: str, url_source: str, salary: str) -> tuple[bool, str]:
    """Comprobación de URL HTTP 200, anti-acortadores/SSRF, anti-estafa y Ley 15/2022."""
    state, reason = classify_free_job_checks(title, description, url_source, salary)
    return state == "ok", reason


class QualityGateAgent(BaseAgentRunner):
    """Evalúa borradores SEO y ofertas gratuitas con filtro determinista + gemini-decision-1."""

    agent_key = "quality_gate"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 64  # Cada 30 min = 48/día + margen para manuales/reinicios

    def _evaluate_article_score(
        self, router: FreeLLMRouter, title: str, content_md: str
    ) -> tuple[Optional[int], dict[str, Any]]:
        judge_input = wrap_untrusted_input("article_draft", f"Titulo: {title}\n\n{content_md}", max_chars=7000)

        # Primario: Gemini Decisions API (0 output tokens)
        dec = router.decide(
            judge_input,
            {
                "technical_depth": {
                    "type": "score",
                    "instructions": "Evalúa el rigor técnico y profundidad práctica del artículo IT para España.",
                    "criteria": ["Relleno superficial", "Correcto pero genérico", "Útil y concreto", "Experto con ejemplos reales"],
                },
                "editorial_value": {
                    "type": "score",
                    "instructions": "Evalúa si evita paja genérica de IA, responde con datos y ayuda al lector.",
                    "criteria": ["Relleno genérico IA", "Aceptable", "Buena estructura E-E-A-T", "Excelente claridad editorial"],
                },
                "factual_and_seo_structure": {
                    "type": "score",
                    "instructions": "Evalúa estructura SEO (H2/H3 claros, preguntas FAQ, citas verificables y enlazado útil).",
                    "criteria": ["Sin estructura SEO", "Básico", "Bien estructurado con FAQs", "Óptimo E-E-A-T + FAQ"],
                },
                "is_spam_or_plagiarism": {
                    "type": "noul",
                    "instructions": "¿Parece spam, keyword stuffing abusivo o texto incoherente?",
                },
            },
        )
        if dec:
            required_score_keys = ("technical_depth", "editorial_value", "factual_and_seo_structure")
            missing_keys = [
                k for k in required_score_keys
                if not isinstance(dec.answers.get(k), dict) or dec.answers[k].get("score") is None
            ]
            spam_entry = dec.answers.get("is_spam_or_plagiarism")
            if missing_keys or not isinstance(spam_entry, dict) or spam_entry.get("noul") is None:
                return None, {
                    "engine": dec.meta.model,
                    "errors": list(dec.meta.errors or []) + [f"incomplete_judge_answers:{','.join(missing_keys or ['is_spam_or_plagiarism'])}"],
                }
            td = max(0.0, min(3.0, float(dec.answers["technical_depth"]["score"])))
            ev = max(0.0, min(3.0, float(dec.answers["editorial_value"]["score"])))
            fs = max(0.0, min(3.0, float(dec.answers["factual_and_seo_structure"]["score"])))
            spam_prob = max(0.0, min(1.0, float(spam_entry["noul"])))
            # Cada score va de 0 a 3 -> suma máxima 9 -> escala lineal a 0..100 con clamping estricto
            raw_score = max(0, min(100, int(round(((td + ev + fs) / 9.0) * 100))))
            if spam_prob >= 0.65:
                raw_score = min(raw_score, 40)
            return raw_score, {
                "engine": dec.meta.model,
                "tokens_in": dec.meta.tokens_in,
                "tokens_out": dec.meta.tokens_out,
                "errors": list(dec.meta.errors or []),
                "answers": dec.answers,
                "actionable_feedback": (
                    "Reforzar profundidad técnica y estructura FAQ/E-E-A-T." if raw_score < MIN_PUBLISH_SCORE else "OK"
                ),
            }

        router_errors = list(getattr(router, "last_errors", []) or [])
        return None, {"engine": "none", "errors": router_errors}

    def _evaluate_free_job(self, router: FreeLLMRouter, title: str, company: str, desc: str) -> tuple[Optional[bool], str]:
        job_input = wrap_untrusted_input(
            "free_job", f"Puesto: {title}\nEmpresa: {company}\nDescripcion: {desc}", max_chars=2500
        )
        dec = router.decide(
            job_input,
            {
                "is_legit_it_job": {
                    "type": "noul",
                    "instructions": "¿Es una oferta real de empleo tecnológico/IT legítima (no multinivel, criptoestafa ni spam)?",
                },
                "is_scam": {
                    "type": "noul",
                    "instructions": "¿Presenta señales de phishing, fraude laboral o discriminación ilegal?",
                },
                "spain_or_eu_eligible": {
                    "type": "noul",
                    "instructions": "¿Es elegible para candidatos residentes en España o en remoto desde la UE (sin restricción USA/UK only)?",
                },
            },
        )
        if dec:
            p_legit = float(dec.answers.get("is_legit_it_job", {}).get("noul") or 0.0)
            p_scam = float(dec.answers.get("is_scam", {}).get("noul") or 0.0)
            raw_eu = dec.answers.get("spain_or_eu_eligible", {}).get("noul")
            p_eu = float(raw_eu) if raw_eu is not None else 1.0
            approved = p_legit >= 0.72 and p_scam < 0.30 and p_eu >= 0.35
            return approved, f"{dec.meta.model} P(legit)={p_legit:.2f}, P(scam)={p_scam:.2f}, P(eu)={p_eu:.2f}"

        router_errors = list(getattr(router, "last_errors", []) or [])
        suffix = f" ({'; '.join(router_errors[:2])})" if router_errors else ""
        return None, f"Sin evaluador IA disponible{suffix}"

    def execute(self, context: AgentContext) -> AgentRunResult:
        db_url = build_agent_database_url()
        if db_url:
            os.environ["DATABASE_URL"] = db_url

        conn = context.conn
        router = FreeLLMRouter(conn=conn, agent_key=self.agent_key)
        frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")

        processed = 0
        succeeded = 0
        flagged = 0
        published_urls: list[str] = []
        published_articles_count = 0
        revalidate_paths: list[str] = []
        llm_exhausted = False

        # A) Evaluar borradores editoriales en agent_content_drafts
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, content_kind, slug, title, excerpt, content_md, rewrite_attempts
                FROM agent_content_drafts
                WHERE status = 'pending_judge'
                ORDER BY created_at ASC
                LIMIT 5
                """
            )
            draft_rows = cur.fetchall()

        for draft_id, c_kind, slug, title, excerpt, content_md, attempts in draft_rows:
            processed += 1
            raw_md = content_md or ""
            # Evaluar patrones peligrosos (<script>, etc.) ANTES de sanitizar (R3-M08-012)
            det_ok, det_info = deterministic_article_checks(conn, c_kind, slug, title, raw_md)
            clean_md = sanitize_markdown_draft(raw_md)

            score, rubric_details = self._evaluate_article_score(router, title, clean_md)
            if score is None:
                # Corte temprano si el router IA está agotado (R3-M08-019)
                llm_exhausted = True
                break

            final_score = score if det_ok else min(score, 74)
            rubric_blob = json.dumps({"deterministic": det_info, "judge": rubric_details, "final_score": final_score}, ensure_ascii=False)

            if final_score >= MIN_PUBLISH_SCORE and det_ok:
                post_type = "news" if c_kind == "news_post" else ("trends" if c_kind == "trends_report" else "evergreen")
                is_evergreen = 0 if post_type == "news" else 1
                today_iso = datetime.now(MADRID_TZ).strftime("%Y-%m-%d")
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type, quality_score, last_refreshed_at, refresh_count)
                        VALUES (%s, %s, %s, %s, %s, 'Raúl M. · Redacción IT', %s, %s, %s, IF(%s = 'refresh_rewrite', NOW(), NULL), IF(%s = 'refresh_rewrite', 1, 0))
                        ON DUPLICATE KEY UPDATE
                            title = VALUES(title),
                            excerpt = VALUES(excerpt),
                            content = VALUES(content),
                            quality_score = VALUES(quality_score),
                            last_refreshed_at = IF(%s = 'refresh_rewrite', NOW(), last_refreshed_at),
                            refresh_count = IF(%s = 'refresh_rewrite', COALESCE(refresh_count, 0) + 1, refresh_count),
                            updated_at = NOW()
                        """,
                        (slug, title, excerpt, clean_md, today_iso, is_evergreen, post_type, final_score, c_kind, c_kind, c_kind, c_kind),
                    )
                    cur.execute(
                        """
                        UPDATE agent_content_drafts
                        SET status = 'auto_published',
                            judge_score = %s,
                            judge_rubric_json = %s,
                            published_at = NOW()
                        WHERE id = %s
                        """,
                        (final_score, rubric_blob, draft_id),
                    )
                route_prefix = "noticias" if (post_type == "news" or slug.startswith("tendencias-")) else "blog"
                published_urls.append(f"{frontend_url}/{route_prefix}/{slug}")
                published_articles_count += 1
                revalidate_paths.extend([f"/{route_prefix}/{slug}", "/blog", "/noticias", "/sitemaps/editorial.xml"])
                succeeded += 1
            elif final_score >= REWRITE_MIN_SCORE and int(attempts or 0) < 1:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE agent_content_drafts
                        SET status = 'rewrite_requested',
                            rewrite_attempts = rewrite_attempts + 1,
                            judge_score = %s,
                            judge_rubric_json = %s
                        WHERE id = %s
                        """,
                        (final_score, rubric_blob, draft_id),
                    )
                if context.trigger_type != "autofix_dryrun":
                    try:
                        enqueue_agent_trigger(conn, "seo_writer", self.agent_key, reason="rewrite_requested")
                    except Exception:
                        pass
                succeeded += 1
            else:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE agent_content_drafts
                        SET status = 'rejected_quality',
                            judge_score = %s,
                            judge_rubric_json = %s
                        WHERE id = %s
                        """,
                        (final_score, rubric_blob, draft_id),
                    )
                flagged += 1

        # B) Evaluar ofertas gratuitas en cuarentena (moderation_status = 'pending_ai')
        approved_jobs = 0
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, title, company, location, salary, url_source, LEFT(COALESCE(description_snippet, ''), 1200)
                FROM jobs
                WHERE moderation_status = 'pending_ai'
                ORDER BY created_at ASC
                LIMIT 10
                """
            )
            pending_jobs = cur.fetchall()

        for jid, j_title, j_company, j_loc, j_salary, j_url, j_desc in pending_jobs:
            processed += 1
            det_state, det_reason = classify_free_job_checks(j_title or "", j_desc or "", j_url or "", j_salary or "")
            if det_state == "transient":
                # Error transitorio (timeout/429/5xx): reintentar en la siguiente ejecución sin cuarentenar (AGT-012)
                continue
            if det_state != "ok":
                approved, note = False, det_reason
            else:
                if llm_exhausted:
                    # Ya falló el router en este ciclo: no repetir llamadas agotadas (R3-M08-019)
                    break
                ia_ok, ia_note = self._evaluate_free_job(router, j_title or "", j_company or "", j_desc or "")
                if ia_ok is None:
                    llm_exhausted = True
                    break
                approved, note = ia_ok, ia_note

            if approved:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE jobs
                        SET is_active = 1,
                            moderation_status = 'auto_approved_ai',
                            moderation_notes = %s
                        WHERE id = %s
                        """,
                        (note[:400], jid),
                    )
                job_url = f"{frontend_url}/job/{get_job_slug(jid, j_title or '', location=j_loc or '', company=j_company or '')}"
                published_urls.append(job_url)
                revalidate_paths.extend(["/", "/trabajos/informatica-tecnologia", "/sitemaps/jobs-today.xml"])
                resolve_pending_agent_events(
                    conn,
                    agent_key=self.agent_key,
                    event_types=("offer_flagged_ai",),
                    job_id=str(jid),
                )
                approved_jobs += 1
                succeeded += 1
            else:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE jobs
                        SET is_active = 0,
                            moderation_status = 'flagged_ai',
                            moderation_notes = %s
                        WHERE id = %s
                        """,
                        (note[:400], jid),
                    )
                record_agent_event(
                    conn,
                    self.agent_key,
                    "warn",
                    "offer_flagged_ai",
                    f"Cuarentena anti-falsos-negativos: {j_title} ({j_company})",
                    details={"job_id": str(jid), "title": str(j_title), "company": str(j_company), "reason": note},
                    run_id=context.run_id,
                    requires_human_review=True,
                    telegram_delivery="queued_window",
                )
                flagged += 1

        if published_urls:
            try:
                from logic.indexnow import submit_urls_to_indexnow

                submit_urls_to_indexnow(published_urls, frontend_url, timeout=10)
            except Exception:
                pass

        revalidated = False
        if revalidate_paths:
            revalidated = trigger_internal_revalidate(list(dict.fromkeys(revalidate_paths)))

        enricher_triggered = False
        if approved_jobs > 0 and context.trigger_type != "autofix_dryrun":
            try:
                enqueue_agent_trigger(conn, "enricher", self.agent_key, reason="approved_jobs")
                enricher_triggered = True
            except Exception:
                enricher_triggered = False

        return AgentRunResult(
            status="success",
            items_processed=processed,
            items_succeeded=succeeded,
            items_failed=0,
            metrics={
                "articles_published": published_articles_count,
                "urls_indexed": len(published_urls),
                "jobs_approved": approved_jobs,
                "enricher_triggered": enricher_triggered,
                "flagged_for_review": flagged,
                "revalidated": revalidated,
                "llm_exhausted": llm_exhausted,
            },
        )
