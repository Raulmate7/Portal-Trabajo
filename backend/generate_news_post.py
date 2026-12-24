import os
import bleach
from datetime import datetime
from pydantic import BaseModel, Field

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

import psycopg2
from agents.llm_router import FreeLLMRouter, PROFILE_EDITORIAL_AND_FORENSICS

NEWS_TOPICS = [
    {
        "slug_suffix": "subida-salarios-devops-cloud-espana",
        "title": "Aumento del 12% en los Salarios de DevOps y Cloud en España este año",
        "excerpt": "Las empresas tecnológicas en Madrid y Barcelona incrementan las bandas salariales para especialistas Cloud debido a la fuerte escasez de talento.",
        "prompt": "Escribe una noticia periodística de actualidad laboral IT de unas 800 palabras explicando por qué los salarios de DevOps y Cloud Architects han subido en España. Cita datos de mercado, demandas en AWS y Kubernetes, y consejos para profesionales que quieran negociar subida."
    },
    {
        "slug_suffix": "demanda-desarrolladores-fullstack-ai-remoto",
        "title": "La demanda de Desarrolladores Fullstack con IA se dispara un 40% en Europa",
        "excerpt": "El perfil de programador Fullstack capaz de integrar APIs de LLMs se convierte en la posición más codiciada por las startups europeas.",
        "prompt": "Escribe una noticia periodística de actualidad sobre el boom de contratación de desarrolladores Fullstack con experiencia en integración de modelos de IA (OpenAI, Gemini, Anthropic). Explica los salarios medios en remoto desde España."
    },
    {
        "slug_suffix": "hubs-tecnologicos-malaga-valencia-contratacion",
        "title": "Málaga y Valencia consolidan su posición como hubs tecnológicos líderes en España",
        "excerpt": "Multinacionales de software abren nuevas sedes en Málaga TechPark y Marina de Valencia generando más de 3.000 nuevos empleos informáticos.",
        "prompt": "Escribe una noticia sobre la expansión de los hubs informáticos de Málaga y Valencia, comparándolos con Madrid y Barcelona en coste de vida, teletrabajo y número de vacantes tecnológicas."
    }
]


class NewsArticleOutput(BaseModel):
    title: str = Field(..., min_length=10, max_length=250)
    excerpt: str = Field(..., min_length=20, max_length=400)
    content: str = Field(..., min_length=200)


def _sanitize_content(raw_content: str) -> str:
    """Preserva bloques de código fenced/inline y blockquotes Markdown al limpiar HTML inseguro (R3-M07-016)."""
    import re

    text = raw_content or ""
    placeholders: dict[str, str] = {}

    def _stash(match: re.Match) -> str:
        key = f"__MD_CODE_BLOCK_{len(placeholders)}__"
        placeholders[key] = match.group(0)
        return key

    text = re.sub(r"```[\s\S]*?```", _stash, text)
    text = re.sub(r"`[^`\n]+`", _stash, text)
    text = re.sub(r"(?is)<(script|iframe|object|embed|style)\b.*?>.*?</\1>", "", text)
    text = re.sub(r"(?is)\s+on[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", text)
    text = re.sub(r"(?i)(?:javascript|data\s*:\s*text/html)\s*:", "", text)
    for key, val in placeholders.items():
        text = text.replace(key, val)
    return text.strip()


def _fetch_real_news_context(cur) -> dict | None:
    """Obtiene métricas reales de MySQL para evitar noticias duplicadas con cifras inventadas."""
    from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL

    cur.execute(f"SELECT COUNT(*) FROM jobs WHERE {ACTIVE_MODERATED_JOB_SQL}")
    total_active = int((cur.fetchone() or [0])[0] or 0)
    if total_active < 5:
        return None
    cur.execute(
        f"""
        SELECT category, COUNT(*) AS cnt
        FROM jobs
        WHERE {ACTIVE_MODERATED_JOB_SQL} AND category IS NOT NULL AND category != 'Otros'
        GROUP BY category
        ORDER BY cnt DESC
        LIMIT 3
        """
    )
    top_cats = [(str(r[0]), int(r[1] or 0)) for r in (cur.fetchall() or [])]
    cur.execute(
        f"""
        SELECT COALESCE(normalized_city, 'remoto') AS city, COUNT(*) AS cnt
        FROM jobs
        WHERE {ACTIVE_MODERATED_JOB_SQL}
        GROUP BY COALESCE(normalized_city, 'remoto')
        ORDER BY cnt DESC
        LIMIT 3
        """
    )
    top_cities = [(str(r[0]), int(r[1] or 0)) for r in (cur.fetchall() or [])]
    return {"total_active": total_active, "top_cats": top_cats, "top_cities": top_cities}


def generate_news_article():
    print("📰 Iniciando Generador de Noticias IT de Actualidad...")
    db_url = os.getenv("DATABASE_URL")

    try:
        conn = psycopg2.connect(db_url) if db_url else psycopg2.connect("")
    except Exception as e:
        print(f"❌ Error al conectar a la BD: {e}")
        return

    cur = conn.cursor()
    now = datetime.now()
    date_str = now.strftime('%Y-%m-%d')
    week_str = now.strftime('%G-W%V')
    slug = f"tendencias-news-pulso-it-{week_str.lower()}"

    ctx = _fetch_real_news_context(cur)
    if not ctx:
        print("⏭️ Sin suficientes ofertas activas reales para generar noticia semanal.")
        conn.close()
        return

    top_cat_summary = ", ".join(f"{c} ({n})" for c, n in ctx["top_cats"]) or "Tecnología IT"
    top_city_summary = ", ".join(f"{c} ({n})" for c, n in ctx["top_cities"]) or "Remoto"
    topic_title = f"Pulso del mercado IT en España ({week_str}): {ctx['total_active']} vacantes activas"
    generated_ok = False
    title = topic_title
    excerpt = ""
    content = ""

    try:
        router = FreeLLMRouter(conn=conn, agent_key="seo_writer")
        prompt_text = f"""
Escribe una síntesis analítica original y rigurosa en español (aprox. 600-800 palabras) para un portal de empleo IT basada EXCLUSIVAMENTE en estos datos agregados reales (prohibido inventar porcentajes o cifras adicionales):
- Total de vacantes IT activas: {ctx['total_active']}
- Categorías con más demanda: {top_cat_summary}
- Focos geográficos principales: {top_city_summary}

REGLAS LEGALES Y EDITORIALES OBLIGATORIAS:
- Redacta contenido 100% original basado en hechos puros y datos agregados de empleo tecnológico (prohibido copiar o parafrasear artículos de prensa de terceros, Art. 15 Directiva 2019/790).
- Integra enlaces internos Markdown a [/salarios](/salarios) y [/trabajos/informatica-tecnologia](/trabajos/informatica-tecnologia).
"""
        generated, _meta = router.generate_structured(
            profile=PROFILE_EDITORIAL_AND_FORENSICS,
            prompt=prompt_text,
            schema_model=NewsArticleOutput,
        )
        if generated:
            title = bleach.clean(generated.title.strip()[:200], tags=[], strip=True)
            excerpt = bleach.clean(generated.excerpt.strip()[:350], tags=[], strip=True)
            clean_md = _sanitize_content(generated.content)
            ai_notice = "\n\n> *Nota de transparencia (Art. 50 Reglamento UE 2024/1689 - AI Act): Este análisis ha sido asistido mediante Inteligencia Artificial a partir de datos agregados del mercado IT y revisado por el equipo editorial.*\n"
            content = f"{ai_notice}\n{clean_md}"
            generated_ok = True
    except Exception as e:
        print(f"⚠️ Error usando FreeLLMRouter para noticias: {e}.")

    if not generated_ok:
        print("⏭️ FreeLLMRouter no devolvió artículo válido; se omite publicación para evitar contenido thin/duplicado.")
        conn.close()
        return

    try:
        cur.execute("""
            INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type)
            VALUES (%s, %s, %s, %s, %s, %s, 0, 'news')
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                excerpt = VALUES(excerpt),
                content = VALUES(content),
                author = VALUES(author),
                post_type = VALUES(post_type)
        """, (slug, title, excerpt, content, date_str, 'Redacción Portal IT'))
        conn.commit()
        print(f"🎉 Noticia semanal publicada exitosamente con slug: {slug}")
        try:
            from logic.revalidate import trigger_revalidate
            trigger_revalidate(paths=[f"/noticias/{slug}", "/noticias", "/blog"], tags=["blog"])
        except Exception:
            pass
    except Exception as e:
        print(f"❌ Error guardando noticia en BD: {e}")
        conn.rollback()
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    generate_news_article()
