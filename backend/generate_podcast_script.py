import os
import sys
import bleach
from datetime import datetime
from dotenv import load_dotenv
from pydantic import BaseModel, Field

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import psycopg2
from agents.llm_router import FreeLLMRouter, PROFILE_EDITORIAL_AND_FORENSICS

try:
    load_dotenv()
except ImportError:
    pass


class PodcastScriptOutput(BaseModel):
    title: str = Field(..., min_length=10, max_length=250)
    excerpt: str = Field(..., min_length=20, max_length=400)
    content: str = Field(..., min_length=150)


def generate_podcast_episode():
    print("🎙️ Iniciando Generador de Guiones de Podcast ('El Mercado IT')...")
    db_url = os.getenv("DATABASE_URL")

    if not db_url:
        print("⚠️ DATABASE_URL no configurada. Omitiendo podcast.")
        return

    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()

        cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = 1")
        total_jobs = int((cur.fetchone() or [0])[0] or 0)
        cur.close()

        now = datetime.now()
        date_str = now.strftime('%Y-%m-%d')
        slug = f"podcast-mercado-it-{date_str}"
        title = f"Podcast El Mercado IT: Episodio [{date_str}] — {total_jobs} Vacantes Analizadas"

        prompt = f"""
Escribe el guion para un episodio de podcast de 5 minutos titulado 'El Mercado IT'.
Fecha: {date_str}.
Datos clave: Actualmente hay {total_jobs} ofertas de empleo activas en España.

El guion debe incluir:
1. Bienvenida entusiasta del locutor (Raúl M.).
2. Resumen de las 3 tecnologías más demandadas esta semana (React, Python, Cloud/AWS).
3. Consejos para preparar entrevistas técnicas.
4. Cierre invitando a visitar Portal Trabajo IT (/salarios y /trabajos/informatica-tecnologia).
"""
        router = FreeLLMRouter(conn=conn, agent_key="seo_writer")
        generated, _meta = router.generate_structured(
            profile=PROFILE_EDITORIAL_AND_FORENSICS,
            prompt=prompt,
            schema_model=PodcastScriptOutput,
        )

        if generated:
            clean_title = bleach.clean(generated.title.strip()[:220], tags=[], strip=True)
            clean_excerpt = bleach.clean(generated.excerpt.strip()[:350], tags=[], strip=True)
            import re as _re

            _code_stash: dict[str, str] = {}

            def _stash_pc(m):
                k = f"__MD_CODE_PC_{len(_code_stash)}__"
                _code_stash[k] = m.group(0)
                return k

            clean_content = _re.sub(r"```[\s\S]*?```", _stash_pc, generated.content or "")
            clean_content = _re.sub(r"`[^`\n]+`", _stash_pc, clean_content)
            clean_content = _re.sub(r"(?is)<(script|iframe|object|embed|style)\b.*?>.*?</\1>", "", clean_content)
            clean_content = _re.sub(r"(?is)\s+on[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", clean_content)
            clean_content = _re.sub(r"(?i)(?:javascript|data\s*:\s*text/html)\s*:", "", clean_content)
            for k, v in _code_stash.items():
                clean_content = clean_content.replace(k, v)
            clean_content = clean_content.strip()
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type)
                VALUES (%s, %s, %s, %s, %s, %s, 0, 'news')
                ON DUPLICATE KEY UPDATE
                    title = VALUES(title),
                    excerpt = VALUES(excerpt),
                    content = VALUES(content),
                    date = VALUES(date),
                    post_type = VALUES(post_type)
            """, (slug, clean_title, clean_excerpt, clean_content, date_str, 'Podcast El Mercado IT'))
            conn.commit()
            cur.close()
            print(f"🎉 Guion de Podcast publicado exitosamente con slug: {slug}")
        else:
            print("⚠️ No se pudo generar el guion de podcast vía FreeLLMRouter.")

        conn.close()

    except Exception as e:
        print(f"❌ Error en generate_podcast_episode: {e}")


if __name__ == "__main__":
    generate_podcast_episode()
