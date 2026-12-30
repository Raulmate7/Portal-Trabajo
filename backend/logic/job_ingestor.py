"""Servicio unificado de validación, NLP, deduplicación y persistencia de ofertas (M07-003/016/022/023/030)."""

from __future__ import annotations

import concurrent.futures
import html
import json
import time
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import urlparse

from logic.classifier import (
    classify_geo_scope,
    classify_job,
    extract_skills,
    infer_contract_type,
    infer_seniority,
    is_eligible_eu_location,
    is_it_job,
    normalize_city,
)
from logic.dedup import compute_dedup_hash, compute_dedup_hash_loose, normalize_company, token_jaccard_similarity
from logic.job_identity import canonicalize_job_url, extract_language_and_visa, infer_work_mode, new_job_id
from logic.rdl_transparency import analyze_rdl_39_2026
from logic.salary_parser import extract_salary_from_text, parse_salary, parse_salary_eur_detailed
from logic.slug import slugify
from logic.sources_registry import is_international_source, resolve_source_key
from logic.ssrf import is_safe_public_url

_TRANSLATE_SPLIT_MARKER = "\n[[[SEP_TR]]]\n"


def _unescape_html_twice(value: str) -> str:
    out = value
    for _ in range(2):
        nxt = html.unescape(out)
        if nxt == out:
            break
        out = nxt
    return out


def validate_public_job_url(
    url_source: str,
    safe_host_cache: dict[str, bool] | None = None,
    check_fn: Callable[[str], bool] | None = None,
) -> bool:
    url = str(url_source or "").strip()
    if not url:
        return False
    parsed = urlparse(url)
    host_key = f"{parsed.scheme}://{parsed.netloc}".lower() if parsed.netloc else ""
    if safe_host_cache is not None and host_key and host_key in safe_host_cache:
        return safe_host_cache[host_key]
    fn = check_fn or (lambda u: is_safe_public_url(u, resolve_dns=True))
    ok = bool(fn(url))
    if safe_host_cache is not None and host_key and parsed.scheme in ("http", "https"):
        safe_host_cache[host_key] = ok
    return ok


def translate_title_and_snippet(
    title: str,
    desc_snippet: str,
    translate_fn: Callable[[str], str],
) -> tuple[str | None, str | None]:
    """Combina título y snippet en una única llamada cuando es seguro (<3800 chars, M07-030)."""
    clean_title = (title or "").strip()
    clean_desc = (desc_snippet or "").strip()
    if not clean_title and not clean_desc:
        return None, None

    if clean_title and clean_desc and len(clean_title) + len(clean_desc) < 3800:
        combined = f"{clean_title}{_TRANSLATE_SPLIT_MARKER}{clean_desc}"
        try:
            merged_es = translate_fn(combined)
            if merged_es is None:
                return None, None
            if isinstance(merged_es, str) and "[[[SEP_TR]]]" in merged_es:
                parts = merged_es.split("[[[SEP_TR]]]", 1)
                if len(parts) == 2:
                    t_es = parts[0].strip()
                    d_es = parts[1].strip()
                    return (
                        t_es if t_es and t_es != clean_title else None,
                        d_es if d_es and d_es != clean_desc else None,
                    )
        except Exception:
            pass

    t_es = translate_fn(clean_title) if clean_title else None
    d_es = translate_fn(clean_desc) if clean_desc else None
    if t_es == clean_title:
        t_es = None
    if d_es == clean_desc:
        d_es = None
    return t_es, d_es


def translate_records_batch(
    records: list[dict[str, Any]],
    translate_fn: Callable[[str], str],
    max_workers: int = 2,
    pause_seconds: float = 0.2,
) -> None:
    """Ejecuta traducciones pendientes fuera de la transacción de escritura MySQL."""
    intl_records = [r for r in records if r.get("is_international")]
    if not intl_records:
        return

    def _work(rec: dict[str, Any]) -> tuple[str | None, str | None]:
        res = translate_title_and_snippet(rec["title"], rec["description_snippet"], translate_fn)
        if pause_seconds > 0:
            time.sleep(pause_seconds)
        return res

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(_work, rec): rec for rec in intl_records}
        for fut, rec in futures.items():
            try:
                t_es, d_es = fut.result()
                rec["title_es"] = t_es
                rec["description_snippet_es"] = d_es
            except Exception as tr_exc:
                print(f"⚠️ Error traduciendo oferta en lote ({type(tr_exc).__name__}): {str(tr_exc)[:120]}")


def touch_existing_job_last_seen(cursor, conn, url_source: str) -> None:
    """Actualiza last_seen_at cuando una url_source activa vuelve a detectarse en origen (M07-026)."""
    clean_url = canonicalize_job_url(url_source)
    if not clean_url:
        return
    try:
        cursor.execute(
            "UPDATE jobs SET last_seen_at = NOW() WHERE url_source = %s",
            (clean_url,),
        )
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass


def merge_duplicate_source(cursor, existing_id: Any, record: dict[str, Any]) -> bool:
    """Fusiona una fuente alternativa en la oferta canónica y completa salario faltante si procede."""
    new_url = canonicalize_job_url(str(record.get("url_source") or "").strip())
    new_source = str(record.get("source_key") or "external").strip()[:40]
    if not existing_id or not new_url:
        return False
    try:
        cursor.execute(
            "SELECT url_source, alt_sources_json, salary_min, salary_max FROM jobs WHERE id = %s LIMIT 1",
            (existing_id,),
        )
        row = cursor.fetchone()
        if not row:
            return False
        primary_url, raw_alts, cur_smin, cur_smax = row[0], row[1], row[2], row[3]

        alts: list[dict[str, str]] = []
        if raw_alts:
            try:
                parsed = json.loads(raw_alts) if isinstance(raw_alts, str) else raw_alts
                if isinstance(parsed, list):
                    alts = [item for item in parsed if isinstance(item, dict)]
            except Exception:
                alts = []

        known_urls = {canonicalize_job_url(str(primary_url or ""))}
        for item in alts:
            known_urls.add(canonicalize_job_url(str(item.get("url_source") or "")))

        if new_url not in known_urls and len(alts) < 5:
            alts.append(
                {
                    "source_key": new_source,
                    "url_source": new_url,
                    "seen_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                }
            )

        fill_salary = (
            cur_smin is None
            and cur_smax is None
            and (record.get("salary_min") is not None or record.get("salary_max") is not None)
        )
        if fill_salary:
            cursor.execute(
                """
                UPDATE jobs
                SET alt_sources_json = %s,
                    last_seen_at = NOW(),
                    salary = %s,
                    salary_min = %s,
                    salary_max = %s,
                    salary_currency = %s
                WHERE id = %s
                """,
                (
                    json.dumps(alts, ensure_ascii=False),
                    record.get("salary") or "Consultar",
                    record.get("salary_min"),
                    record.get("salary_max"),
                    record.get("salary_currency") or "EUR",
                    existing_id,
                ),
            )
        else:
            cursor.execute(
                "UPDATE jobs SET alt_sources_json = %s, last_seen_at = NOW() WHERE id = %s",
                (json.dumps(alts, ensure_ascii=False), existing_id),
            )
        return True
    except Exception:
        return False


def find_existing_duplicate_job_id(
    cursor,
    conn,
    *,
    url_source: str,
    dedup_hash: str,
    title: str,
    company: str,
    normalized_comp: str,
    work_mode: str | None,
    touch_last_seen: bool = False,
) -> Any | None:
    clean_url = canonicalize_job_url(url_source)
    cursor.execute("SELECT id FROM jobs WHERE url_source = %s LIMIT 1", (clean_url,))
    row = cursor.fetchone()
    if row:
        if touch_last_seen:
            touch_existing_job_last_seen(cursor, conn, clean_url)
        return row[0]

    if company != "Desconocida":
        loose_hash = compute_dedup_hash_loose(company, title)
        try:
            cursor.execute(
                """
                SELECT id FROM jobs
                WHERE (dedup_hash = %s OR (title = %s AND company = %s))
                  AND created_at > NOW() - INTERVAL 14 DAY
                LIMIT 1
                """,
                (dedup_hash, title, company),
            )
        except Exception:
            conn.rollback()
            cursor.execute(
                """
                SELECT id FROM jobs
                WHERE title = %s AND company = %s AND created_at > NOW() - INTERVAL 7 DAY
                LIMIT 1
                """,
                (title, company),
            )
        row = cursor.fetchone()
        if row:
            return row[0]

        try:
            if normalized_comp:
                cursor.execute(
                    """
                    SELECT id, title FROM jobs
                    WHERE (company = %s OR normalized_company = %s)
                      AND created_at > NOW() - INTERVAL 14 DAY
                    ORDER BY created_at DESC
                    LIMIT 40
                    """,
                    (company, normalized_comp),
                )
            else:
                cursor.execute(
                    """
                    SELECT id, title FROM jobs
                    WHERE company = %s
                      AND created_at > NOW() - INTERVAL 14 DAY
                    ORDER BY created_at DESC
                    LIMIT 40
                    """,
                    (company,),
                )
            for cand in cursor.fetchall():
                cand_id, cand_title = (cand[0], cand[1]) if len(cand) >= 2 else (None, cand[0])
                if compute_dedup_hash_loose(company, str(cand_title or "")) == loose_hash or token_jaccard_similarity(title, str(cand_title or "")) >= 0.85:
                    return cand_id if cand_id is not None else True
        except Exception:
            conn.rollback()

    return None


def is_duplicate_or_fuzzy_in_db(
    cursor,
    conn,
    *,
    url_source: str,
    dedup_hash: str,
    title: str,
    company: str,
    normalized_comp: str,
    work_mode: str | None,
    touch_last_seen: bool = False,
    merge_record: dict[str, Any] | None = None,
) -> bool:
    existing_id = find_existing_duplicate_job_id(
        cursor,
        conn,
        url_source=url_source,
        dedup_hash=dedup_hash,
        title=title,
        company=company,
        normalized_comp=normalized_comp,
        work_mode=work_mode,
        touch_last_seen=touch_last_seen,
    )
    if existing_id is None:
        return False
    if merge_record is not None and existing_id is not True:
        merge_duplicate_source(cursor, existing_id, merge_record)
    return True


def build_prepared_job_record(
    job: dict[str, Any],
    source_name: str,
    *,
    default_location: str = "Remoto",
    safe_host_cache: dict[str, bool] | None = None,
    url_check_fn: Callable[[str], bool] | None = None,
) -> dict[str, Any] | None:
    url_source = canonicalize_job_url(str(job.get("url_source") or "").strip())
    if not validate_public_job_url(url_source, safe_host_cache=safe_host_cache, check_fn=url_check_fn):
        return None

    title = _unescape_html_twice(str(job.get("title") or "Sin título").strip())[:250]
    company = _unescape_html_twice(str(job.get("company") or "Desconocida").strip())[:250]
    location = _unescape_html_twice(str(job.get("location") or default_location).strip())[:250]
    desc_snippet = str(job.get("description_snippet") or "").strip()

    if not is_it_job(title, desc_snippet):
        return None

    from logic.sources_registry import is_ingestion_allowed

    source_key = resolve_source_key(str(job.get("source_key") or source_name))
    if not is_ingestion_allowed(source_key):
        return None
    is_intl = is_international_source(source_key or source_name)
    if is_intl and not is_eligible_eu_location(location, title, desc_snippet):
        return None

    explicit_mode = job.get("work_mode")
    work_mode = explicit_mode if explicit_mode in ("remote", "hybrid", "onsite") else infer_work_mode(title, location, desc_snippet)
    dedup_hash = compute_dedup_hash(company, title, work_mode or "")
    normalized_comp = normalize_company(company)[:120] if company and company != "Desconocida" else ""
    company_slug = slugify(company)[:255] if company and company != "Desconocida" else ""

    category = classify_job(title, desc_snippet)
    skills_json = json.dumps(extract_skills(title, desc_snippet, category=category), ensure_ascii=False)
    seniority_level = infer_seniority(title, desc_snippet)
    contract_type = infer_contract_type(title, desc_snippet)
    normalized_city = normalize_city(location)

    eng_level = job.get("english_level")
    visa_flag = job.get("visa_sponsorship")
    if eng_level is None or visa_flag is None:
        ext_eng, ext_visa = extract_language_and_visa(title, desc_snippet)
        if eng_level is None:
            eng_level = ext_eng
        if visa_flag is None:
            visa_flag = ext_visa

    salary_raw = str(job.get("salary") or "Consultar").strip()
    if not salary_raw or salary_raw.lower() in (
        "consultar",
        "sin especificar",
        "ver en oferta",
        "ver salario",
        "negotiable",
        "a convenir",
        "no especificado",
        "n/a",
        "competitive",
        "competitivo",
    ):
        salary_raw = "Consultar"

    s_min, s_max, s_curr = parse_salary(salary_raw)
    if s_min is None and s_max is None and desc_snippet:
        s_min_ext, s_max_ext, s_curr_ext, raw_ext = extract_salary_from_text(desc_snippet)
        if s_min_ext is not None or s_max_ext is not None:
            s_min, s_max, s_curr = s_min_ext, s_max_ext, s_curr_ext
            salary_raw = f"{raw_ext} (estimado)"

    eur_detail = parse_salary_eur_detailed(salary_raw) if (s_min is not None or s_max is not None) else {
        "min_eur": None,
        "max_eur": None,
        "fx_rate_date": None,
    }
    geo_scope = classify_geo_scope(location, work_mode=work_mode, source_key=source_key, description=desc_snippet)
    rdl_flags = analyze_rdl_39_2026(
        title=title,
        salary_raw=salary_raw,
        salary_min=s_min,
        salary_max=s_max,
        description=desc_snippet,
    )

    return {
        "id": new_job_id(),
        "title": title,
        "company": company,
        "company_slug": company_slug or None,
        "normalized_company": normalized_comp or None,
        "location": location,
        "salary": salary_raw,
        "description_snippet": desc_snippet,
        "url_source": url_source,
        "category": category,
        "title_es": None,
        "description_snippet_es": None,
        "salary_min": s_min,
        "salary_max": s_max,
        "salary_currency": s_curr,
        "salary_eur_min": eur_detail["min_eur"],
        "salary_eur_max": eur_detail["max_eur"],
        "fx_rate_date": eur_detail["fx_rate_date"],
        "geo_scope": geo_scope,
        "has_initial_salary": rdl_flags["has_initial_salary"],
        "has_collective_agreement": rdl_flags["has_collective_agreement"],
        "gender_neutral_check": rdl_flags["gender_neutral_check"],
        "rdl_39_2026_compliant": rdl_flags["rdl_39_2026_compliant"],
        "dedup_hash": dedup_hash,
        "work_mode": work_mode,
        "skills_json": skills_json,
        "seniority_level": seniority_level,
        "contract_type": contract_type,
        "normalized_city": normalized_city,
        "english_level": eng_level,
        "visa_sponsorship": visa_flag,
        "source_key": source_key[:40] if source_key else None,
        "is_international": is_intl,
        "created_at": job.get("created_at"),
        "sector_slug": job.get("sector_slug"),
    }


def insert_job_record(cursor, record: dict[str, Any], *, sector_id=None) -> None:
    contract_type = record.get("contract_type")
    if record.get("created_at") and record.get("sector_slug"):
        cursor.execute(
            """
            INSERT INTO jobs (
                id, title, company, company_slug, normalized_company, location, salary, description_snippet,
                url_source, created_at, sector_id, category, title_es, description_snippet_es,
                salary_min, salary_max, salary_currency, salary_eur_min, salary_eur_max, fx_rate_date, geo_scope,
                has_initial_salary, has_collective_agreement, gender_neutral_check, rdl_39_2026_compliant,
                dedup_hash, work_mode,
                skills_json, seniority_level, contract_type, normalized_city, english_level, visa_sponsorship, source_key, last_seen_at, is_active
            )
            VALUES (
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                (SELECT id FROM sectors WHERE slug = %s LIMIT 1),
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), TRUE
            )
            """,
            (
                record["id"],
                record["title"],
                record["company"],
                record.get("company_slug"),
                record["normalized_company"],
                record["location"],
                record["salary"],
                record["description_snippet"],
                record["url_source"],
                record["created_at"],
                record["sector_slug"],
                record["category"],
                record.get("title_es"),
                record.get("description_snippet_es"),
                record["salary_min"],
                record["salary_max"],
                record["salary_currency"],
                record.get("salary_eur_min"),
                record.get("salary_eur_max"),
                record.get("fx_rate_date"),
                record.get("geo_scope"),
                record.get("has_initial_salary"),
                record.get("has_collective_agreement"),
                record.get("gender_neutral_check"),
                record.get("rdl_39_2026_compliant"),
                record["dedup_hash"],
                record["work_mode"],
                record["skills_json"],
                record["seniority_level"],
                contract_type,
                record["normalized_city"],
                record["english_level"],
                record["visa_sponsorship"],
                record["source_key"],
            ),
        )
        return

    cursor.execute(
        """
        INSERT INTO jobs (
            id, title, company, company_slug, normalized_company, location, salary, description_snippet,
            url_source, sector_id, category, title_es, description_snippet_es,
            salary_min, salary_max, salary_currency, salary_eur_min, salary_eur_max, fx_rate_date, geo_scope,
            has_initial_salary, has_collective_agreement, gender_neutral_check, rdl_39_2026_compliant,
            dedup_hash, work_mode,
            skills_json, seniority_level, contract_type, normalized_city, english_level, visa_sponsorship, source_key, last_seen_at, is_active
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), TRUE)
        """,
        (
            record["id"],
            record["title"],
            record["company"],
            record.get("company_slug"),
            record["normalized_company"],
            record["location"],
            record["salary"],
            record["description_snippet"],
            record["url_source"],
            sector_id,
            record["category"],
            record["title_es"],
            record["description_snippet_es"],
            record["salary_min"],
            record["salary_max"],
            record["salary_currency"],
            record.get("salary_eur_min"),
            record.get("salary_eur_max"),
            record.get("fx_rate_date"),
            record.get("geo_scope"),
            record.get("has_initial_salary"),
            record.get("has_collective_agreement"),
            record.get("gender_neutral_check"),
            record.get("rdl_39_2026_compliant"),
            record["dedup_hash"],
            record["work_mode"],
            record["skills_json"],
            record["seniority_level"],
            contract_type,
            record["normalized_city"],
            record["english_level"],
            record["visa_sponsorship"],
            record["source_key"],
        ),
    )
