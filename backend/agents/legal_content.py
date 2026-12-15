"""Agente Legal 3: Revisor de Contenido y Normativa (Art. 50 AI Act, discriminación y BOE/EUR-Lex)."""

from __future__ import annotations

from datetime import datetime, timedelta
import re
from typing import Any
from zoneinfo import ZoneInfo

import defusedxml.ElementTree as ET
from pydantic import BaseModel, Field

from agents.base import AgentContext
from agents.llm_router import (
    PROFILE_EDITORIAL_AND_FORENSICS,
    PROFILE_FAST_STRUCTURED,
    wrap_untrusted_input,
)
from agents.seclegal.base_seclegal import CheckFn, SecLegalAgent
from agents.seclegal.discrimination_patterns import scan_job_discrimination
from agents.seclegal.findings import Finding
from agents.seclegal.llm import summarize_with_free_llm
from agents.seclegal.state import load_state, save_state
from logic.privacy import DEFAULT_USER_AGENT
from logic.ssrf import safe_http_get


MADRID_TZ = ZoneInfo("Europe/Madrid")

DEFAULT_EURLEX_RSS = "https://eur-lex.europa.eu/EN/display-feed.rss?rssId=162"
REG_KEYWORDS = (
    "rgpd",
    "gdpr",
    "protección de datos",
    "data protection",
    "cookies",
    "lssi",
    "inteligencia artificial",
    "artificial intelligence",
    "2024/1689",
    "dsa",
    "servicios digitales",
    "digital services",
    "empleo",
    "employment",
    "intermediación laboral",
    "bases de datos",
    "accesibilidad",
    "accessibility",
    "scraping",
)

BOE_NOISE_PATTERNS = (
    re.compile(r"\bse\s+nombra(?:n)?\s+funcionari[oa]s?\b", re.IGNORECASE),
    re.compile(r"\bnombramiento\s+de\s+funcionari[oa]s?\b", re.IGNORECASE),
    re.compile(r"\bse\s+adjudica(?:n)?\s+(?:el\s+|los\s+)?puestos?\b", re.IGNORECASE),
    re.compile(r"\badjudicaci[oó]n\s+de\s+(?:destinos?|puestos?)\b", re.IGNORECASE),
    re.compile(r"\blista(?:s)?\s+(?:provisional(?:es)?|definitiva(?:s)?)\s+de\s+(?:admitidos|excluidos|aspirantes)\b", re.IGNORECASE),
    re.compile(r"\bemplazamiento\s+a\s+interesados\b", re.IGNORECASE),
    re.compile(r"\bextrav[ií]o\s+de\s+t[ií]tulo\b", re.IGNORECASE),
)


def is_regulatory_noise(item: dict[str, str]) -> bool:
    """Descarta resoluciones individuales de personal/trámite sin impacto normativo general."""
    blob = f"{item.get('title', '')} {item.get('summary', '')}"
    return any(rx.search(blob) for rx in BOE_NOISE_PATTERNS)


class DiscriminationJudgeResult(BaseModel):
    is_discriminatory: bool = False
    category: str = ""
    confidence: float = 0.0
    reason: str = ""


class RegulatoryImpactResult(BaseModel):
    relevant: bool = False
    impact: str = "none"  # none | low | medium | high
    summary: str = ""
    actions: list[str] = Field(default_factory=list)


class LegalContentAgent(SecLegalAgent):
    """Supervisa transparencia AI Act Art. 50, sesgos discriminatorios en ofertas y BOE/EUR-Lex."""

    agent_key = "legal_content"
    domain = "legal"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("ai_act_disclosure", self._check_ai_act_disclosure),
            ("discriminatory_jobs", self._check_discriminatory_jobs),
            ("regulatory_watch", self._check_regulatory_watch),
        ]

    def _check_ai_act_disclosure(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        findings: list[Finding] = []
        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT bp.slug, bp.title, bp.content
                FROM blog_posts bp
                INNER JOIN agent_content_drafts d ON d.slug = bp.slug
                WHERE d.status IN ('auto_published', 'manual_published')
                """
            )
            rows = cur.fetchall()

        for slug, title, content in rows:
            txt = str(content or "")
            if "Art. 50" not in txt and "2024/1689" not in txt:
                findings.append(
                    Finding(
                        check_id="ai_act_missing_disclosure",
                        target=f"blog:{slug}",
                        severity="high",
                        complexity="low",
                        title=f"Artículo generado por IA sin aviso Art. 50 AI Act: {slug}",
                        details={"slug": str(slug), "post_title": str(title or "")[:120]},
                        remediation="Añadir la nota de transparencia Art. 50 Reglamento (UE) 2024/1689 al pie del artículo.",
                    )
                )
        return findings, {"ai_act_missing_disclosure"}

    def _check_discriminatory_jobs(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        findings: list[Finding] = []
        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, title, description_snippet
                FROM jobs
                WHERE is_active = TRUE
                  AND created_at >= NOW() - INTERVAL 26 HOUR
                ORDER BY created_at DESC
                LIMIT 200
                """
            )
            rows = cur.fetchall()

        llm_budget = [0]
        max_llm = int(context.config.get("max_llm_calls_per_run", 8))

        for job_id, title, snippet in rows:
            matches = scan_job_discrimination(str(title or ""), str(snippet or ""))
            if not matches:
                continue

            details: dict[str, Any] = {
                "job_id": str(job_id),
                "matches": matches,
            }
            llm_res = summarize_with_free_llm(
                conn=context.conn,
                agent_key=self.agent_key,
                profile=PROFILE_FAST_STRUCTURED,
                prompt=(
                    "Evalúa si esta oferta de empleo contiene requisitos discriminatorios ilícitos "
                    "(Ley 15/2022 y Art. 16.1.c LISOS en España) o si es un falso positivo inocuo "
                    "(por ejemplo, requisito legítimo de idioma o empleo público).\n"
                    + wrap_untrusted_input("job_offer", f"Título: {title}\nExtracto: {snippet}", max_chars=2500)
                ),
                schema_model=DiscriminationJudgeResult,
                system_instruction="Eres un asesor laboral experto en igualdad y no discriminación en ofertas IT. Responde en JSON.",
                budget_counter=llm_budget,
                max_calls=max_llm,
            )

            if llm_res is not None:
                if (not llm_res.is_discriminatory) and float(llm_res.confidence or 0.0) > 0.8:
                    continue
                severity = "high" if llm_res.is_discriminatory else "medium"
                details["llm_assessment"] = {
                    "is_discriminatory": llm_res.is_discriminatory,
                    "category": llm_res.category,
                    "confidence": llm_res.confidence,
                    "reason": llm_res.reason[:240],
                }
            else:
                severity = "medium"
                details["llm"] = "no_disponible"

            cats = ", ".join(sorted({m["category"] for m in matches}))
            findings.append(
                Finding(
                    check_id="job_discriminatory_language",
                    target=f"job:{job_id}",
                    severity=severity,
                    complexity="medium",
                    title=f"Posible lenguaje discriminatorio ({cats}) en oferta {job_id}",
                    details=details,
                    remediation="Revisar manualmente la oferta en administración (Ley 15/2022 / art. 16.1.c LISOS) y retirarla si procede.",
                )
            )

        return findings, {"job_discriminatory_language"}

    def _fetch_eurlex_items(self, rss_url: str) -> list[dict[str, str]]:
        resp = safe_http_get(
            rss_url,
            headers={"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/xml, text/xml, */*"},
            timeout=(5, 15),
            max_bytes=2 * 1024 * 1024,
        )
        if resp.status_code != 200 or not resp.text:
            return []
        root = ET.fromstring(resp.text)
        items: list[dict[str, str]] = []
        for item in root.findall(".//item"):
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            desc = (item.findtext("description") or "").strip()
            if title and link:
                items.append({"source": "EUR-Lex", "title": title, "link": link, "summary": desc[:800]})
        return items

    def _fetch_boe_sumario_items(self) -> list[dict[str, str]]:
        items: list[dict[str, str]] = []
        today = datetime.now(MADRID_TZ).date()
        checked_state = load_state("boe_checked_dates", default={"dates": []})
        checked_dates: list[str] = [str(d) for d in (checked_state.get("dates") or [])]
        checked_set = set(checked_dates)
        newly_checked: list[str] = []

        for delta in range(1, 8):
            d_str = (today - timedelta(days=delta)).strftime("%Y%m%d")
            if d_str in checked_set:
                continue
            url = f"https://www.boe.es/datosabiertos/api/boe/sumario/{d_str}"
            try:
                resp = safe_http_get(
                    url,
                    headers={"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/json"},
                    timeout=(5, 15),
                    max_bytes=4 * 1024 * 1024,
                )
                if resp.status_code in (200, 404):
                    newly_checked.append(d_str)
                if resp.status_code != 200:
                    continue
                payload = resp.json()
                sumario = ((payload.get("data") or {}).get("sumario") or {})
                diarios = sumario.get("diario") or []
                if isinstance(diarios, dict):
                    diarios = [diarios]
                for diario in diarios:
                    secciones = diario.get("seccion") or []
                    if isinstance(secciones, dict):
                        secciones = [secciones]
                    for sec in secciones:
                        depts = sec.get("departamento") or []
                        if isinstance(depts, dict):
                            depts = [depts]
                        for dept in depts:
                            epigrafes = dept.get("epigrafe") or []
                            if isinstance(epigrafes, dict):
                                epigrafes = [epigrafes]
                            for ep in epigrafes:
                                docs = ep.get("item") or []
                                if isinstance(docs, dict):
                                    docs = [docs]
                                for doc in docs:
                                    t = str(doc.get("titulo") or "").strip()
                                    u = str(doc.get("url_html") or doc.get("url_pdf") or "").strip()
                                    if u and not u.startswith("http"):
                                        u = f"https://www.boe.es{u}"
                                    if t and u:
                                        items.append({"source": "BOE", "title": t, "link": u, "summary": str(dept.get("nombre") or "")})
            except Exception:
                continue
        if newly_checked:
            merged = list(dict.fromkeys(checked_dates + newly_checked))[-30:]
            save_state("boe_checked_dates", {"dates": merged})
        return items

    def _check_regulatory_watch(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        if datetime.now(MADRID_TZ).weekday() != 0:
            return [], set()

        seen_state = load_state("regulatory_seen_links", default={"links": []})
        seen_links: list[str] = list(seen_state.get("links") or [])
        seen_set = set(seen_links)

        raw_items: list[dict[str, str]] = []
        extra_feeds = context.config.get("reg_feeds")
        rss_feeds = list(extra_feeds) if isinstance(extra_feeds, list) and extra_feeds else [DEFAULT_EURLEX_RSS]
        for feed_url in rss_feeds:
            try:
                raw_items.extend(self._fetch_eurlex_items(str(feed_url)))
            except Exception:
                continue
        raw_items.extend(self._fetch_boe_sumario_items())

        max_llm = max(0, int(context.config.get("max_llm_calls_per_run", 8)))
        llm_budget = [0]
        candidates: list[dict[str, str]] = []
        for it in raw_items:
            if it["link"] in seen_set:
                continue
            if is_regulatory_noise(it):
                continue
            blob = f"{it['title']} {it.get('summary', '')}".lower()
            if any(kw in blob for kw in REG_KEYWORDS):
                candidates.append(it)
            if max_llm > 0 and len(candidates) >= max_llm:
                break

        findings: list[Finding] = []
        seen_dirty = False

        for it in candidates:
            if max_llm > 0 and llm_budget[0] >= max_llm:
                break
            seen_set.add(it["link"])
            seen_links.append(it["link"])
            seen_dirty = True

            llm_res = summarize_with_free_llm(
                conn=context.conn,
                agent_key=self.agent_key,
                profile=PROFILE_EDITORIAL_AND_FORENSICS,
                prompt=(
                    "Determina si esta novedad normativa de BOE/UE afecta a un portal de empleo IT en España "
                    "(RGPD, LSSI/cookies, AI Act, DSA, intermediación laboral, propiedad intelectual sui generis/TDM).\n"
                    + wrap_untrusted_input(
                        "regulatory_item",
                        f"Fuente: {it['source']}\nTítulo: {it['title']}\nResumen: {it.get('summary', '')}",
                        max_chars=2500,
                    )
                ),
                schema_model=RegulatoryImpactResult,
                system_instruction="Eres un asesor jurídico digital español/UE. Evalúa relevancia e impacto real.",
                budget_counter=llm_budget,
                max_calls=max_llm,
            )

            if llm_res is not None:
                if not llm_res.relevant or llm_res.impact == "none":
                    continue
                sev = llm_res.impact if llm_res.impact in ("low", "medium", "high") else "medium"
                details: dict[str, Any] = {
                    "source": it["source"],
                    "link": it["link"],
                    "summary": llm_res.summary,
                    "actions": llm_res.actions,
                }
            else:
                sev = "medium"
                details = {"source": it["source"], "link": it["link"], "llm": "no_disponible"}

            findings.append(
                Finding(
                    check_id="regulatory_change_detected",
                    target=it["link"][:255],
                    severity=sev,
                    complexity="high",
                    title=f"[{it['source']}] Novedad normativa relevante: {it['title'][:160]}",
                    details=details,
                    remediation="Evaluar impacto legal en políticas, procesos RGPD o cumplimiento AI Act/DSA.",
                )
            )

        if seen_dirty:
            save_state("regulatory_seen_links", {"links": seen_links[-1000:]})

        # Excluir regulatory_change_detected del autocierre automático (requiere revisión humana explícita)
        return findings, set()
