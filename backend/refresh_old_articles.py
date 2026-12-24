import os
import re
import sys
import psycopg2
from datetime import datetime, timedelta
from dotenv import load_dotenv

sys.path.append(os.path.dirname(os.path.abspath(__file__)))


def build_live_market_pulse_block(
    active_jobs: int,
    median_salary_eur: int | None,
    top_stacks: list[tuple[str, int]],
    *,
    now: datetime | None = None,
) -> str | None:
    """Construye bloque factual con cifras reales de MySQL (anti-date-bumping M07-047)."""
    if active_jobs <= 0:
        return None
    ref_now = now or datetime.now()
    meses_es = [
        "enero", "febrero", "marzo", "abril", "mayo", "junio",
        "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
    ]
    month_label = f"{meses_es[ref_now.month - 1].capitalize()} {ref_now.year}"
    parts = [f"**{active_jobs}** vacantes IT activas"]
    if median_salary_eur and median_salary_eur > 0:
        parts.append(f"mediana salarial observada de **{median_salary_eur:,} €/año**".replace(",", "."))
    if top_stacks:
        stack_summary = ", ".join(f"{slug} ({cnt})" for slug, cnt in top_stacks[:4])
        parts.append(f"stacks más demandados: {stack_summary}")
    return (
        f"<!-- market-pulse -->\n"
        f"> *Datos actualizados del mercado español ({month_label}): {'; '.join(parts)}.*\n"
        f"<!-- /market-pulse -->"
    )


def apply_market_pulse_update(content: str, pulse_block: str) -> tuple[str, bool]:
    """Inserta o actualiza el bloque de datos de mercado; devuelve (nuevo_texto, hubo_cambio_real)."""
    clean = content or ""
    marker_re = re.compile(r"<!-- market-pulse -->.*?<!-- /market-pulse -->", re.DOTALL)
    legacy_re = re.compile(r"> \*Revisión editorial verificada \([^)]*\):[^*]*\*")

    if marker_re.search(clean):
        existing_block = marker_re.search(clean).group(0)
        if existing_block.strip() == pulse_block.strip():
            return clean, False
        return marker_re.sub(pulse_block, clean, count=1), True

    if legacy_re.search(clean):
        return legacy_re.sub(pulse_block, clean, count=1), True

    return f"{clean.rstrip()}\n\n{pulse_block}\n", True


def _fetch_live_market_snapshot(cur) -> tuple[int, int | None, list[tuple[str, int]]]:
    import statistics
    from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL

    cur.execute(f"SELECT COUNT(*) FROM jobs WHERE {ACTIVE_MODERATED_JOB_SQL}")
    active_jobs = int((cur.fetchone() or [0])[0] or 0)

    median_salary = None
    try:
        cur.execute(
            f"""
            SELECT (COALESCE(salary_min_eur, salary_max_eur) + COALESCE(salary_max_eur, salary_min_eur)) / 2
            FROM jobs
            WHERE {ACTIVE_MODERATED_JOB_SQL}
              AND (salary_min_eur BETWEEN 12000 AND 250000 OR salary_max_eur BETWEEN 12000 AND 250000)
            """
        )
        vals = [float(r[0]) for r in (cur.fetchall() or []) if r and r[0] is not None]
        if vals:
            median_salary = int(round(statistics.median(vals)))
    except Exception:
        pass

    top_stacks: list[tuple[str, int]] = []
    try:
        cur.execute(
            """
            SELECT tech_slug, active_count
            FROM seo_category_metrics
            WHERE route_type = 'jobs_sector' AND active_count > 0 AND tech_slug IS NOT NULL
            ORDER BY active_count DESC
            LIMIT 4
            """
        )
        top_stacks = [(str(r[0]), int(r[1] or 0)) for r in cur.fetchall() if r[0]]
    except Exception:
        pass

    return active_jobs, median_salary, top_stacks


def refresh_old_articles():
    try:
        load_dotenv()
    except Exception:
        pass

    print("🔄 Iniciando Módulo de Actualización de Contenido Evergreen...")
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        print("⚠️ DATABASE_URL no encontrada. Omitiendo actualización.")
        return

    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()

        six_months_ago = (datetime.now() - timedelta(days=180)).strftime('%Y-%m-%d')
        cur.execute("""
            SELECT slug, title, date, content
            FROM blog_posts
            WHERE post_type = 'evergreen'
              AND is_evergreen = 1
              AND COALESCE(updated_at, date) <= %s
            ORDER BY COALESCE(updated_at, date) ASC
            LIMIT 3
        """, (six_months_ago,))

        old_posts = cur.fetchall()
        if not old_posts:
            print("✨ Todos los artículos evergreen están actualizados al día de hoy.")
            conn.close()
            return

        active_jobs, median_salary, top_stacks = _fetch_live_market_snapshot(cur)
        now = datetime.now()
        pulse_block = build_live_market_pulse_block(active_jobs, median_salary, top_stacks, now=now)
        if not pulse_block:
            print("⏭️ Sin datos reales activos suficientes para actualizar cifras (anti-date-bumping M07-047).")
            conn.close()
            return

        today_str = now.strftime('%Y-%m-%d')
        refreshed_slugs = []
        for slug, title, old_date, content in old_posts:
            updated_content, changed = apply_market_pulse_update(content or "", pulse_block)
            if not changed:
                print(f"⏭️ Omitido '{slug}': cifras de mercado sin cambios respecto a revisión previa.")
                continue
            print(f"✏️ Actualizando cifras reales de '{title}' ({slug}) de {old_date} a {today_str}...")
            cur.execute("""
                UPDATE blog_posts
                SET content = %s,
                    updated_at = NOW()
                WHERE slug = %s
            """, (updated_content, slug))
            refreshed_slugs.append(slug)

        conn.commit()
        cur.close()
        conn.close()
        print("✅ Revalidación de artículos evergreen completada exitosamente.")

        if refreshed_slugs:
            frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
            from logic.indexnow import submit_urls_to_indexnow
            urls = [f"{frontend_url}/blog/{s}" for s in refreshed_slugs]
            submit_urls_to_indexnow(urls, frontend_url, timeout=10)

    except Exception as e:
        print(f"❌ Error durante la actualización de artículos evergreen: {e}")


if __name__ == "__main__":
    refresh_old_articles()
