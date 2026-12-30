#!/usr/bin/env python3
"""
Precalcula métricas SEO programáticas en `seo_category_metrics` y normaliza
`normalized_city`, `seniority_level` y `skills_json` en `jobs`.
Diseñado para ejecutarse tras los scrapers en `run_all.py`.
"""

import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from dotenv import load_dotenv
from db_helper import get_db_connection
from logic.classifier import (
    CITY_PATTERNS,
    COMPILED_TECHS,
    TECH_PATTERNS,
    classify_geo_scope,
    extract_skills,
    infer_seniority,
    normalize_city,
)
from logic.salary_parser import FX_RATE_DATE, FX_TO_EUR, parse_salary_eur_detailed
from logic.slug import slugify

load_dotenv()

SALARY_METRICS_MIN_EUR = 15000
SALARY_METRICS_MAX_EUR = 180000
SALARY_ELIGIBLE_GEO_SCOPES = frozenset({"spain_onsite_hybrid", "spain_eu_remote"})


def is_salary_metric_eligible(
    *,
    is_active: bool,
    geo_scope: str | None,
    contract_type: str | None,
    annual_eur: int | None,
) -> bool:
    """Elegibilidad estricta para estadísticas salariales públicas (España / Remoto España-UE)."""
    if not is_active:
        return False
    if (geo_scope or "") not in SALARY_ELIGIBLE_GEO_SCOPES:
        return False
    if (contract_type or "full_time") == "internship":
        return False
    if annual_eur is None:
        return False
    return SALARY_METRICS_MIN_EUR <= annual_eur <= SALARY_METRICS_MAX_EUR


def detect_techs(title: str, category: str | None, snippet: str | None) -> list[str]:
    return extract_skills(title, snippet or "", category=category)


def detect_city(location: str | None) -> str | None:
    return normalize_city(location)


def detect_seniority(title: str, snippet: str | None) -> str:
    return infer_seniority(title, snippet or "")


def detect_work_mode(title: str, location: str | None, snippet: str | None, current_mode: str | None) -> str:
    if current_mode in ("remote", "hybrid", "onsite"):
        return current_mode
    txt = f"{title or ''} {location or ''} {(snippet or '')[:300]}".lower()
    if any(k in txt for k in ("híbrido", "hibrido", "hybrid", "semipresencial", "semi-presencial")):
        return "hybrid"
    if any(k in txt for k in ("remoto", "remote", "teletrabajo", "worldwide")):
        return "remote"
    return "onsite"


def extract_annual_eur(salary_min, salary_max, salary_currency, salary_str) -> int | None:
    rate = FX_TO_EUR.get(str(salary_currency or "EUR").upper(), 1.0)
    try:
        s_min = float(salary_min) if salary_min is not None else None
        s_max = float(salary_max) if salary_max is not None else None
        if s_min and s_max:
            val = ((s_min + s_max) / 2.0) * rate
        elif s_min:
            val = s_min * rate
        elif s_max:
            val = s_max * rate
        else:
            val = None
        if val and 12000 <= val <= 180000:
            return int(round(val))
    except (ValueError, TypeError):
        pass

    if not salary_str:
        return None
    s = str(salary_str).lower().strip()
    if not s or s in ("consultar", "sin especificar"):
        return None
    curr_rate = 0.92 if any(k in s for k in ("$", "usd", "dollar")) else (1.17 if any(k in s for k in ("£", "gbp")) else 1.0)
    s = re.sub(r"(\d+)[.,](\d{1,2})\s*k\b", lambda m: str(int(round(float(f"{m.group(1)}.{m.group(2)}") * 1000))), s)
    s = re.sub(r"(\d+)\s*k\b", r"\1000", s)
    s = re.sub(r"(?<=\d)[.,](?=\d{3}\b)", "", s)
    nums = [int(n) for n in re.findall(r"\d+", s) if int(n) > 0]
    if not nums:
        return None
    val = sum(nums[:2]) / min(len(nums), 2)
    if any(k in s for k in ("/h", "por hora", "hourly")):
        val *= 1760
    elif any(k in s for k in ("mes", "mensual", "monthly", "/m")) or val < 6000:
        val *= 12
    val *= curr_rate
    return int(round(val)) if 12000 <= val <= 180000 else None


_FREELANCE_RE = re.compile(
    r"\b(?:freelance|aut[oó]nomo|contractor|b2b\s+contract|por\s+proyecto)\b",
    re.IGNORECASE,
)


def _get_db_now(cur) -> datetime:
    """Obtiene la hora actual de la sesión MySQL para evitar desfases UTC vs local."""
    try:
        cur.execute("SELECT NOW()")
        row = cur.fetchone()
        if row and isinstance(row[0], datetime):
            return row[0].replace(tzinfo=None)
    except Exception:
        pass
    return datetime.now()


def build_metrics():
    print("📊 [SEO Metrics] Calculando métricas pSEO desde MySQL...")
    conn = get_db_connection()
    cur = conn.cursor()

    run_started_at = _get_db_now(cur)
    cutoff_180d = run_started_at - timedelta(days=180)
    cutoff_72h = run_started_at - timedelta(hours=72)

    # Buckets por clave de segmento (procesados por páginas para acotar RAM, M09-010)
    buckets = defaultdict(lambda: {
        "route_type": "jobs_sector",
        "geo_scope": "spain_all",
        "tech_slug": None,
        "city_slug": None,
        "seniority_slug": None,
        "active_count": 0,
        "new_72h_count": 0,
        "historical_180d_count": 0,
        "salaries": [],
        "modes": Counter(),
        "companies": defaultdict(lambda: {"count": 0, "salaries": []}),
        "co_skills": Counter(),
        "last_job_created_at": None,
    })

    backfill_updates = []
    batch_size = 2000
    last_id = ""
    total_scanned = 0

    # R3-M09-019: Paginación keyset O(N) por id ASC sin COALESCE en WHERE
    while True:
        if last_id:
            cur.execute("""
                SELECT id, title, company, location, category, salary, salary_min, salary_max,
                       salary_currency, work_mode, is_active, created_at, LEFT(description_snippet, 400),
                       normalized_city, seniority_level, company_slug, skills_json,
                       source_key, contract_type, geo_scope, salary_eur_min, salary_eur_max, fx_rate_date
                FROM jobs
                WHERE (created_at >= %s OR is_active = TRUE)
                  AND (moderation_status IS NULL OR moderation_status NOT IN ('flagged_ai', 'manual_rejected', 'pending_ai'))
                  AND id > %s
                ORDER BY id ASC
                LIMIT %s
            """, (cutoff_180d, last_id, batch_size))
        else:
            cur.execute("""
                SELECT id, title, company, location, category, salary, salary_min, salary_max,
                       salary_currency, work_mode, is_active, created_at, LEFT(description_snippet, 400),
                       normalized_city, seniority_level, company_slug, skills_json,
                       source_key, contract_type, geo_scope, salary_eur_min, salary_eur_max, fx_rate_date
                FROM jobs
                WHERE (created_at >= %s OR is_active = TRUE)
                  AND (moderation_status IS NULL OR moderation_status NOT IN ('flagged_ai', 'manual_rejected', 'pending_ai'))
                ORDER BY id ASC
                LIMIT %s
            """, (cutoff_180d, batch_size))
        batch_rows = cur.fetchall()
        if not batch_rows:
            break
        total_scanned += len(batch_rows)
        last_id = str(batch_rows[-1][0])

        for row in batch_rows:
            (job_id, title, company, location, category, salary_str, s_min, s_max,
             s_curr, raw_mode, is_active, created_at, snippet, norm_city, sen_level,
             raw_company_slug, raw_skills_json, source_key, contract_type,
             raw_geo_scope, raw_sal_eur_min, raw_sal_eur_max, raw_fx_date) = row

            techs = detect_techs(title, category, snippet)
            city = norm_city or detect_city(location)
            seniority = sen_level or detect_seniority(title, snippet)
            mode = detect_work_mode(title, location, snippet, raw_mode)
            geo_scope = raw_geo_scope or classify_geo_scope(location, work_mode=mode, source_key=source_key, description=snippet or "")
            annual_eur = extract_annual_eur(s_min, s_max, s_curr, salary_str)
            eur_detail = parse_salary_eur_detailed(salary_str or "") if (raw_sal_eur_min is None and raw_sal_eur_max is None and salary_str) else None
            sal_eur_min = raw_sal_eur_min if raw_sal_eur_min is not None else (eur_detail["min_eur"] if eur_detail else None)
            sal_eur_max = raw_sal_eur_max if raw_sal_eur_max is not None else (eur_detail["max_eur"] if eur_detail else None)
            fx_date = raw_fx_date or (FX_RATE_DATE if (sal_eur_min is not None or sal_eur_max is not None) else None)

            is_freelance = bool(_FREELANCE_RE.search(f"{title or ''} {snippet or ''}"))
            comp_slug = slugify(company)[:255] if company and company != "Desconocida" else None

            existing_skills: list[str] = []
            if raw_skills_json:
                try:
                    parsed_sk = json.loads(raw_skills_json) if isinstance(raw_skills_json, str) else raw_skills_json
                    if isinstance(parsed_sk, list):
                        existing_skills = [str(s).strip().lower() for s in parsed_sk if str(s).strip()]
                except Exception:
                    existing_skills = []
            missing_techs = [t for t in techs if t not in existing_skills]
            needs_skills_update = (not raw_skills_json and bool(techs)) or bool(missing_techs)
            needs_company_slug = bool(comp_slug and not (raw_company_slug or "").strip())
            needs_geo_or_sal = (
                raw_geo_scope is None
                or (raw_sal_eur_min is None and sal_eur_min is not None)
                or (raw_sal_eur_max is None and sal_eur_max is not None)
                or (raw_fx_date is None and fx_date is not None)
            )

            if (norm_city is None and city) or sen_level is None or needs_company_slug or needs_skills_update or needs_geo_or_sal:
                merged_skills = list(dict.fromkeys([t.lower() for t in techs] + existing_skills))[:12]
                backfill_updates.append((
                    city,
                    seniority,
                    comp_slug,
                    json.dumps(merged_skills, ensure_ascii=False) if needs_skills_update else None,
                    geo_scope,
                    sal_eur_min,
                    sal_eur_max,
                    fx_date,
                    job_id,
                ))

            is_act = bool(is_active)
            is_72h = bool(is_act and created_at and created_at >= cutoff_72h)
            sal_eligible = is_salary_metric_eligible(
                is_active=is_act,
                geo_scope=geo_scope,
                contract_type=contract_type,
                annual_eur=annual_eur,
            )

            def add_to_bucket(key: str, rtype: str, t_slug: str | None, c_slug: str | None, s_slug: str | None, b_geo: str = "spain_all"):
                b = buckets[key]
                b["route_type"] = rtype
                b["geo_scope"] = b_geo
                b["tech_slug"] = t_slug
                b["city_slug"] = c_slug
                b["seniority_slug"] = s_slug
                b["historical_180d_count"] += 1
                if is_act:
                    b["active_count"] += 1
                    b["modes"][mode] += 1
                    if created_at and (b["last_job_created_at"] is None or created_at > b["last_job_created_at"]):
                        b["last_job_created_at"] = created_at
                    if company and company != "Desconocida":
                        b["companies"][company]["count"] += 1
                        if sal_eligible and annual_eur:
                            b["companies"][company]["salaries"].append(annual_eur)
                    for sk in techs:
                        if sk != t_slug:
                            b["co_skills"][sk] += 1
                if is_72h:
                    b["new_72h_count"] += 1
                if sal_eligible and annual_eur:
                    b["salaries"].append(annual_eur)

            if city:
                add_to_bucket(f"city:{city}", "city_hub", None, city, None)

            if company and company != "Desconocida" and comp_slug:
                add_to_bucket(f"company:{comp_slug}", "company", None, None, None)

            for tech in techs:
                add_to_bucket(tech, "jobs_sector", tech, None, None)
                if sal_eligible:
                    add_to_bucket(f"salarios:{tech}", "salary", tech, None, None, "spain_es_eu")
                if seniority == "junior":
                    add_to_bucket(f"junior:{tech}", "junior_tech", tech, None, "junior")
                if is_freelance:
                    add_to_bucket(f"freelance:{tech}", "freelance_tech", tech, None, None)
                if city:
                    sector_key = f"{tech}-remoto" if city == "remoto" else f"{tech}-en-{city}"
                    add_to_bucket(sector_key, "jobs_sector", tech, city, None)
                    if sal_eligible:
                        add_to_bucket(f"salarios:{tech}:{city}", "salary", tech, city, None, "spain_es_eu")
                        add_to_bucket(f"salarios:{tech}:{city}:{seniority}", "salary", tech, city, seniority, "spain_es_eu")

        if len(batch_rows) < batch_size:
            break

    # Backfill completo por lotes de columnas normalizadas en jobs (BACK-017 & R3-M09-019: commits cortos)
    if backfill_updates:
        for i in range(0, len(backfill_updates), 500):
            chunk = backfill_updates[i : i + 500]
            cur.executemany(
                """UPDATE jobs
                   SET normalized_city = COALESCE(normalized_city, %s),
                       seniority_level = COALESCE(seniority_level, %s),
                       company_slug = COALESCE(NULLIF(company_slug, ''), %s),
                       skills_json = COALESCE(%s, skills_json),
                       geo_scope = COALESCE(geo_scope, %s),
                       salary_eur_min = COALESCE(salary_eur_min, %s),
                       salary_eur_max = COALESCE(salary_eur_max, %s),
                       fx_rate_date = COALESCE(fx_rate_date, %s),
                       updated_at = updated_at
                   WHERE id = %s""",
                chunk,
            )
            conn.commit()

    upsert_rows = []
    seen_truncated_slugs: set[str] = set()
    for slug, b in buckets.items():
        sals = sorted(b["salaries"])
        n_sal = len(sals)
        sal_avg = int(round(sum(sals) / n_sal)) if n_sal else None
        sal_med = (
            int(round((sals[n_sal // 2 - 1] + sals[n_sal // 2]) / 2))
            if (n_sal and n_sal % 2 == 0)
            else (sals[n_sal // 2] if n_sal else None)
        )
        sal_p25 = sals[int(n_sal * 0.25)] if n_sal else None
        sal_p75 = sals[int(n_sal * 0.75)] if n_sal else None
        sal_min_obs = sals[0] if n_sal else None
        sal_max_obs = sals[-1] if n_sal else None

        act = b["active_count"]
        remote_pct = int(round((b["modes"]["remote"] / act) * 100)) if act else 0
        hybrid_pct = int(round((b["modes"]["hybrid"] / act) * 100)) if act else 0
        onsite_pct = max(0, 100 - remote_pct - hybrid_pct) if act else 0

        top_companies = []
        for comp_name, cdata in sorted(b["companies"].items(), key=lambda x: x[1]["count"], reverse=True)[:5]:
            c_sals = cdata["salaries"]
            top_companies.append({
                "name": comp_name,
                "slug": slugify(comp_name),
                "count": cdata["count"],
                "avgSalary": int(round(sum(c_sals) / len(c_sals))) if c_sals else None,
            })

        related_skills = []
        if act > 0:
            for sk, cnt in b["co_skills"].most_common(6):
                related_skills.append({
                    "skill": sk,
                    "slug": sk,
                    "pct": min(100, int(round((cnt / act) * 100))),
                })

        safe_slug = slug[:180]
        if safe_slug in seen_truncated_slugs:
            print(f"  ⚠️ Colisión detectada tras truncar slug a 180 chars: {safe_slug}")
            continue
        seen_truncated_slugs.add(safe_slug)
        upsert_rows.append((
            safe_slug,
            b["route_type"],
            b.get("geo_scope", "spain_all"),
            b["tech_slug"],
            b["city_slug"],
            b["seniority_slug"],
            b["active_count"],
            b["new_72h_count"],
            b["historical_180d_count"],
            n_sal,
            sal_avg,
            sal_med,
            sal_p25,
            sal_p75,
            sal_min_obs,
            sal_max_obs,
            remote_pct,
            hybrid_pct,
            onsite_pct,
            json.dumps(top_companies, ensure_ascii=False),
            json.dumps(related_skills, ensure_ascii=False),
            b["last_job_created_at"],
        ))

    if upsert_rows:
        cur.executemany("""
            INSERT INTO seo_category_metrics (
                slug, route_type, geo_scope, tech_slug, city_slug, seniority_slug,
                active_count, new_72h_count, historical_180d_count,
                salary_sample_count, salary_avg, salary_median, salary_p25, salary_p75,
                salary_min_observed, salary_max_observed,
                remote_pct, hybrid_pct, onsite_pct,
                top_companies_json, related_skills_json, last_job_created_at
            ) VALUES (
                %s, %s, %s, %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s,
                %s, %s, %s,
                %s, %s, %s
            )
            ON DUPLICATE KEY UPDATE
                route_type = VALUES(route_type),
                geo_scope = VALUES(geo_scope),
                tech_slug = VALUES(tech_slug),
                city_slug = VALUES(city_slug),
                seniority_slug = VALUES(seniority_slug),
                active_count = VALUES(active_count),
                new_72h_count = VALUES(new_72h_count),
                historical_180d_count = VALUES(historical_180d_count),
                salary_sample_count = VALUES(salary_sample_count),
                salary_avg = VALUES(salary_avg),
                salary_median = VALUES(salary_median),
                salary_p25 = VALUES(salary_p25),
                salary_p75 = VALUES(salary_p75),
                salary_min_observed = VALUES(salary_min_observed),
                salary_max_observed = VALUES(salary_max_observed),
                remote_pct = VALUES(remote_pct),
                hybrid_pct = VALUES(hybrid_pct),
                onsite_pct = VALUES(onsite_pct),
                top_companies_json = VALUES(top_companies_json),
                related_skills_json = VALUES(related_skills_json),
                last_job_created_at = VALUES(last_job_created_at),
                updated_at = NOW()
        """, upsert_rows)

        # Limpiar contadores obsoletos de slugs que ya no tienen vacantes recientes (M09-010)
        # Usa run_started_at obtenido de MySQL (SELECT NOW()) para evitar desfase UTC vs hora local.
        cur.execute(
            "UPDATE seo_category_metrics SET active_count = 0, new_72h_count = 0 WHERE updated_at < %s",
            (run_started_at,),
        )

    conn.commit()
    cur.close()
    conn.close()
    print(f"✅ [SEO Metrics] Actualizados {len(upsert_rows)} segmentos ({total_scanned} ofertas escaneadas) en seo_category_metrics.")
    try:
        from logic.revalidate import trigger_revalidate

        trigger_revalidate(tags=["seo-metrics"])
    except Exception:
        pass


if __name__ == "__main__":
    build_metrics()
