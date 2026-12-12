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

import bleach
import httpx
from pydantic import BaseModel, Field, field_validator

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, record_agent_event, resolve_pending_agent_events
from agents.llm_router import (
    PROFILE_CALIBRATED_JUDGE,
    FreeLLMRouter,
    wrap_untrusted_input,
)
from agents.scout import trigger_internal_revalidate
from logic.slug import get_job_slug
from logic.ssrf import is_safe_public_url, safe_http_get, safe_http_head

BACKEND_DIR = Path(__file__).resolve().parents[1]


MIN_PUBLISH_SCORE = 85
REWRITE_MIN_SCORE = 65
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
    min_words = 350 if content_kind == "news_post" else 750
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

        cur.execute("SELECT slug, title FROM blog_posts WHERE slug != %s LIMIT 400", (slug,))
        existing_posts = cur.fetchall()

    max_sim = 0.0
    most_similar_slug = None
    for ex_slug, ex_title in existing_posts:
        sim = max(_jaccard_similarity(title, str(ex_title)), _jaccard_similarity(slug, str(ex_slug)))
        if sim > max_sim:
            max_sim = round(sim, 3)
            most_similar_slug = str(ex_slug)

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
    if not (salary or "").strip():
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
                "is_spam_or_plagiarism": {
                    "type": "noul",
                    "instructions": "¿Parece spam, keyword stuffing abusivo o texto incoherente?",
                },
            },
        )
        if dec:
            td = float(dec.answers.get("technical_depth", {}).get("score") or 0.0)
            ev = float(dec.answers.get("editorial_value", {}).get("score") or 0.0)
            spam_prob = float(dec.answers.get("is_spam_or_plagiarism", {}).get("noul") or 0.0)
            # Cada score va de 0 a 3 -> suma máxima 6 -> escala lineal a 0..100
            raw_score = int(round(((td + ev) / 6.0) * 100))
            if spam_prob >= 0.65:
                raw_score = min(raw_score, 40)
            return raw_score, {"engine": dec.meta.model, "tokens_in": dec.meta.tokens_in, "answers": dec.answers}

        # Respaldo estructurado si Decisions API no está disponible aún
        fb, meta = router.generate_structured(
            profile=PROFILE_CALIBRATED_JUDGE,
            prompt=(
                "Puntúa de 0 a 100 este borrador SEO para Portal Trabajo IT España (rigor, datos reales, cero relleno IA):\n"
                + judge_input
            ),
            schema_model=FallbackJudgePayload,
        )
        if fb:
            sc = fb.score_0_100 if not fb.is_spam_or_plagiarism else min(fb.score_0_100, 40)
            return sc, {"engine": meta.model, "tokens_in": meta.tokens_in, "tokens_out": meta.tokens_out, "reason": fb.reason}

        return None, {"engine": "none"}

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
            },
        )
        if dec:
            p_legit = float(dec.answers.get("is_legit_it_job", {}).get("noul") or 0.0)
            p_scam = float(dec.answers.get("is_scam", {}).get("noul") or 0.0)
            approved = p_legit >= 0.72 and p_scam < 0.30
            return approved, f"decision-1 P(legit)={p_legit:.2f}, P(scam)={p_scam:.2f}"

        fb, _meta = router.generate_structured(
            profile=PROFILE_CALIBRATED_JUDGE,
            prompt="Determina si esta oferta IT gratuita es legítima o sospechosa:\n" + job_input,
            schema_model=FallbackJudgePayload,
        )
        if fb:
            approved = bool(fb.is_legit_it_job and not fb.is_spam_or_plagiarism)
            return approved, fb.reason
        return None, "Sin evaluador IA disponible"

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
        revalidate_paths: list[str] = []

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
            clean_md = bleach.clean(content_md or "", tags=[], strip=True)
            det_ok, det_info = deterministic_article_checks(conn, c_kind, slug, title, clean_md)

            score, rubric_details = self._evaluate_article_score(router, title, clean_md)
            if score is None:
                # Sin API key configurada -> dejar en pending_judge para revisión o siguiente ciclo
                continue

            final_score = score if det_ok else min(score, 74)
            rubric_blob = json.dumps({"deterministic": det_info, "judge": rubric_details, "final_score": final_score}, ensure_ascii=False)

            if final_score >= MIN_PUBLISH_SCORE and det_ok:
                post_type = "news" if c_kind == "news_post" else ("trends" if c_kind == "trends_report" else "evergreen")
                is_evergreen = 0 if post_type == "news" else 1
                today_iso = datetime.now().strftime("%Y-%m-%d")
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type, quality_score)
                        VALUES (%s, %s, %s, %s, %s, 'Raúl M. · Redacción IT', %s, %s, %s)
                        ON DUPLICATE KEY UPDATE
                            title = VALUES(title),
                            excerpt = VALUES(excerpt),
                            content = VALUES(content),
                            quality_score = VALUES(quality_score),
                            updated_at = NOW()
                        """,
                        (slug, title, excerpt, clean_md, today_iso, is_evergreen, post_type, final_score),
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
                route_prefix = "noticias" if slug.startswith("tendencias-") else "blog"
                published_urls.append(f"{frontend_url}/{route_prefix}/{slug}")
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
                ia_ok, ia_note = self._evaluate_free_job(router, j_title or "", j_company or "", j_desc or "")
                if ia_ok is None:
                    # Sin clave IA -> no marcar falso positivo ni negativo, dejar pending_ai para humano
                    continue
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
                py_bin = str(BACKEND_DIR / "venv" / "bin" / "python3")
                if not os.path.exists(py_bin):
                    py_bin = sys.executable
                subprocess.Popen(
                    ["nice", "-n", "10", py_bin, "-m", "agents.cli", "--run", "enricher", "--trigger", "event"],
                    cwd=str(BACKEND_DIR),
                    start_new_session=True,
                )
                enricher_triggered = True
            except Exception:
                enricher_triggered = False

        return AgentRunResult(
            status="success",
            items_processed=processed,
            items_succeeded=succeeded,
            items_failed=0,
            metrics={
                "articles_published": len(published_urls),
                "jobs_approved": approved_jobs,
                "enricher_triggered": enricher_triggered,
                "flagged_for_review": flagged,
                "revalidated": revalidated,
            },
        )
