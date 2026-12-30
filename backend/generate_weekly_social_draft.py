#!/usr/bin/env python3
"""Genera cada lunes un borrador listo para revisar de LinkedIn Newsletter y X.

Guarda el archivo en PORTAL_RUNTIME_DIR/social_drafts/ (nunca ensucia el árbol Git).
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from logic.rdl_transparency import detect_has_collective_agreement, detect_has_initial_salary
from logic.slug import get_job_slug

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")


def get_runtime_drafts_dir() -> Path:
    runtime_dir = os.getenv("PORTAL_RUNTIME_DIR", "/var/lib/portal_empleo/runtime")
    target = Path(runtime_dir) / "social_drafts"
    target.mkdir(parents=True, exist_ok=True)
    return target


def build_weekly_social_draft(
    jobs: list[dict[str, Any]],
    *,
    total_es_week: int,
    with_salary_week: int,
    with_agreement_week: int,
    week_label: str,
) -> str:
    """Compone el borrador Markdown para LinkedIn Newsletter y X con UTMs."""
    sal_pct = round((with_salary_week / total_es_week) * 100, 1) if total_es_week > 0 else 0.0
    agr_pct = round((with_agreement_week / total_es_week) * 100, 1) if total_es_week > 0 else 0.0
    top_jobs = jobs[:10]

    li_lines = [
        f"# Top 10 ofertas IT en remoto/España con salario publicado — Semana {week_label}",
        "",
        "## Dato semanal de transparencia salarial (RDL 39/2026)",
        f"- Ofertas IT analizadas en España (últimos 7 días): **{total_es_week}**",
        f"- Publican retribución inicial: **{sal_pct}%** (n={with_salary_week})",
        f"- Mencionan convenio colectivo: **{agr_pct}%** (n={with_agreement_week})",
        f"- Fuente y datos completos (estimación informativa automatizada): {BASE_URL}/observatorio-transparencia-salarial?utm_source=linkedin&utm_medium=newsletter&utm_campaign=weekly_rdl_{week_label}",
        "",
        "## Top 10 vacantes con salario publicado",
    ]
    for idx, j in enumerate(top_jobs, start=1):
        slug = get_job_slug(
            j["id"],
            j.get("title") or "",
            j.get("location") or "",
            j.get("company") or "",
            title_es=j.get("title_es"),
        )
        url = f"{BASE_URL}/job/{slug}?utm_source=linkedin&utm_medium=newsletter&utm_campaign=weekly_top10_{week_label}"
        title = j.get("title_es") or j.get("title") or "Oferta IT"
        li_lines.append(
            f"{idx}. **{title}** — {j.get('company') or 'Empresa'} ({j.get('location') or 'Remoto'}) · **{j.get('salary') or ''}** → {url}"
        )

    li_lines.extend(
        [
            "",
            f"Ver todas las ofertas con sueldo publicado: {BASE_URL}/?with_salary=1&utm_source=linkedin&utm_medium=newsletter&utm_campaign=weekly_cta_{week_label}",
            "",
            "---",
            "",
            "## Borrador breve para X / comunidades tech",
            (
                f"Esta semana en @PortalTrabajoIT ({week_label}): {sal_pct}% de las ofertas IT en España "
                f"publican salario inicial y {agr_pct}% mencionan convenio (estimación RDL 39/2026, n={total_es_week}). "
                f"Top {len(top_jobs)} con sueldo visible: {BASE_URL}/?with_salary=1&utm_source=x&utm_medium=social&utm_campaign=weekly_rdl_{week_label}"
            ),
            "",
        ]
    )
    return "\n".join(li_lines)


def generate_weekly_draft() -> Path:
    from db_helper import get_db_connection

    cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    week_label = datetime.now(timezone.utc).strftime("%Y-W%V")

    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT id, title, title_es, company, location, salary, salary_min, salary_max, description_snippet
            FROM jobs
            WHERE is_active = TRUE
              AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
              AND created_at >= %s
            ORDER BY COALESCE(salary_max, salary_min, 0) DESC, created_at DESC
            LIMIT 500
            """,
            (cutoff.replace(tzinfo=None),),
        )
        rows = cur.fetchall()
        cur.close()
    finally:
        conn.close()

    total_es = len(rows)
    with_salary = 0
    with_agreement = 0
    top_salary_jobs: list[dict[str, Any]] = []
    for r in rows:
        job_id, title, title_es, company, location, salary, s_min, s_max, desc = r
        has_sal = detect_has_initial_salary(salary, s_min, s_max)
        has_agr = detect_has_collective_agreement(desc)
        if has_sal:
            with_salary += 1
            if len(top_salary_jobs) < 10:
                top_salary_jobs.append(
                    {
                        "id": job_id,
                        "title": title,
                        "title_es": title_es,
                        "company": company,
                        "location": location,
                        "salary": salary,
                    }
                )
        if has_agr:
            with_agreement += 1

    content = build_weekly_social_draft(
        top_salary_jobs,
        total_es_week=total_es,
        with_salary_week=with_salary,
        with_agreement_week=with_agreement,
        week_label=week_label,
    )
    out_path = get_runtime_drafts_dir() / f"weekly_{week_label}.md"
    out_path.write_text(content, encoding="utf-8")
    print(f"✅ Borrador semanal generado en {out_path}")
    return out_path


if __name__ == "__main__":
    generate_weekly_draft()
