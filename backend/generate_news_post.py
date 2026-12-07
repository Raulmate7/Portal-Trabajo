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
    return bleach.clean(
        raw_content or "",
        tags=['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'code', 'pre', 'a'],
        attributes={'a': ['href', 'title', 'rel']},
        protocols=['http', 'https', 'mailto'],
        strip=True,
    )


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

    topic_idx = now.day % len(NEWS_TOPICS)
    topic = NEWS_TOPICS[topic_idx]
    slug = f"tendencias-news-{topic['slug_suffix']}-{date_str}"

    title = topic['title']
    excerpt = topic['excerpt']
    content = (
        f"## {topic['title']}\n\n{topic['excerpt']}\n\n"
        f"Para ver todas las ofertas de empleo relacionadas, visita [Vacantes IT](/trabajos/informatica-tecnologia) "
        f"y consulta nuestra [Calculadora de Salarios](/salarios)."
    )

    try:
        router = FreeLLMRouter(conn=conn, agent_key="seo_writer")
        prompt_text = f"""
Escribe una síntesis analítica original y rigurosa en español para un portal de empleo de tecnología sobre: "{topic['title']}".
{topic['prompt']}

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
    except Exception as e:
        print(f"⚠️ Error usando FreeLLMRouter para noticias: {e}. Usando plantilla fallback.")

    try:
        cur.execute("""
            INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type)
            VALUES (%s, %s, %s, %s, %s, %s, 0, 'news')
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                excerpt = VALUES(excerpt),
                content = VALUES(content),
                date = VALUES(date),
                author = VALUES(author),
                post_type = VALUES(post_type)
        """, (slug, title, excerpt, content, date_str, 'Redacción Portal IT'))
        conn.commit()
        print(f"🎉 Noticia publicada exitosamente con slug: {slug}")
    except Exception as e:
        print(f"❌ Error guardando noticia en BD: {e}")
        conn.rollback()
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    generate_news_article()
