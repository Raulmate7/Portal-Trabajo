import os
import logging
from datetime import datetime, timedelta
from dotenv import load_dotenv

import psycopg2
from logic.runtime_paths import get_runtime_dir

load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def fetch_exclusive_data():
    """Consulta estadísticas reales y verificables desde MySQL 8 para notas de prensa (BACK-040)."""
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        logger.warning("DATABASE_URL no definida; omitiendo generación de press release sin datos sintéticos.")
        return None

    conn = psycopg2.connect(db_url)
    cur = conn.cursor()
    try:
        from logic.classifier import build_keyword_sql_filter
        from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL

        cur.execute(f"SELECT COUNT(*) FROM jobs WHERE {ACTIVE_MODERATED_JOB_SQL}")
        total_active = int((cur.fetchone() or [0])[0] or 0)
        if total_active == 0:
            logger.warning("No hay vacantes activas para compilar nota de prensa.")
            return None

        tech_queries = [
            ("Python", ["python"]),
            ("React", ["react"]),
            ("TypeScript", ["typescript"]),
            ("Java", ["java"]),
            ("AWS / Cloud", ["aws"]),
            ("Node.js", ["node"]),
            ("Docker / K8s", ["kubernetes"]),
        ]
        tech_ranks: list[tuple[str, int]] = []
        for label, kws in tech_queries:
            kw_sql, kw_params = build_keyword_sql_filter(kws, operator="OR")
            cur.execute(
                f"SELECT COUNT(*) FROM jobs WHERE {ACTIVE_MODERATED_JOB_SQL} AND {kw_sql}",
                tuple(kw_params),
            )
            cnt = int((cur.fetchone() or [0])[0] or 0)
            tech_ranks.append((label, cnt))
        tech_ranks.sort(key=lambda x: x[1], reverse=True)
        top_technologies = [t[0] for t in tech_ranks[:3] if t[1] > 0] or ["Tecnología IT"]

        cur.execute(f"""
            SELECT AVG((COALESCE(salary_min_eur, salary_max_eur) + COALESCE(salary_max_eur, salary_min_eur)) / 2)
            FROM jobs
            WHERE {ACTIVE_MODERATED_JOB_SQL}
              AND (salary_min_eur IS NOT NULL OR salary_max_eur IS NOT NULL)
              AND COALESCE(salary_min_eur, salary_max_eur) BETWEEN 15000 AND 180000
        """)
        avg_sal_row = cur.fetchone()
        avg_salary = round(float(avg_sal_row[0])) if avg_sal_row and avg_sal_row[0] else 0

        cur.execute(f"""
            SELECT COUNT(*) FROM jobs
            WHERE {ACTIVE_MODERATED_JOB_SQL}
              AND (work_mode = 'remote' OR LOWER(location) LIKE '%remoto%' OR LOWER(location) LIKE '%remote%')
        """)
        remote_cnt = int((cur.fetchone() or [0])[0] or 0)
        remote_pct = round((remote_cnt / total_active) * 100, 1)

        seven_days_ago = datetime.utcnow() - timedelta(days=7)
        fourteen_days_ago = datetime.utcnow() - timedelta(days=14)
        cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE AND created_at >= %s", (seven_days_ago,))
        cur_week = int((cur.fetchone() or [0])[0] or 0)
        cur.execute(
            "SELECT COUNT(*) FROM jobs WHERE is_active = TRUE AND created_at >= %s AND created_at < %s",
            (fourteen_days_ago, seven_days_ago),
        )
        prev_week = int((cur.fetchone() or [0])[0] or 0)
        weekly_delta = round(((cur_week - prev_week) / prev_week) * 100, 1) if prev_week > 0 else 0.0

        return {
            "date": datetime.utcnow().strftime('%Y-%m-%d'),
            "top_technologies": top_technologies,
            "average_salary": avg_salary,
            "salary_growth": weekly_delta,
            "remote_percentage": remote_pct,
            "insights": (
                f"Análisis sobre {total_active} vacantes activas en España: {', '.join(top_technologies)} "
                f"lideran la contratación ({cur_week} nuevas vacantes esta semana, {remote_pct}% en remoto)."
            ),
        }
    finally:
        cur.close()
        conn.close()


def render_markdown(data, template_path):
    with open(template_path, 'r', encoding='utf-8') as f:
        template = f.read()
    salary_str = f"{data['average_salary']:,} €".replace(",", ".") if data['average_salary'] else "Según convenio / banda"
    rendered = template.replace('{{date}}', data['date'])
    rendered = rendered.replace('{{top_technologies}}', ', '.join(data['top_technologies']))
    rendered = rendered.replace('{{average_salary}}', salary_str)
    rendered = rendered.replace('{{salary_growth}}', f"{data['salary_growth']}%")
    rendered = rendered.replace('{{remote_percentage}}', f"{data['remote_percentage']}%")
    rendered = rendered.replace('{{insights}}', data['insights'])
    return rendered


def generate_press_release():
    data = fetch_exclusive_data()
    if not data:
        return
    template_path = os.path.join(os.path.dirname(__file__), 'press_releases', 'template.md')
    if not os.path.isfile(template_path):
        template_path = os.path.join(os.path.dirname(__file__), '..', 'press_releases', 'template.md')
    if not os.path.isfile(template_path):
        logger.warning('Press release template not found, skipping generation.')
        return
    markdown = render_markdown(data, template_path)
    output_dir = get_runtime_dir('press_releases')
    filename = f"press_release_{data['date']}.md"
    output_path = os.path.join(output_dir, filename)
    with open(output_path, 'w', encoding='utf-8') as f:
        f.write(markdown)
    logger.info(f'Press release generated: {output_path}')

if __name__ == '__main__':
    generate_press_release()
