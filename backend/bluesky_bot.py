import os
import re
import requests
import psycopg2
import random
from datetime import datetime, timezone
import time
from logic.slug import get_job_slug


def build_bsky_facets(text: str) -> list:
    """Construye facets AT Protocol (rangos de bytes UTF-8) para enlaces y hashtags (FUNC-024)."""
    facets = []
    # Enlaces http(s)
    for match in re.finditer(r'https?://[^\s]+', text):
        url = match.group(0).rstrip('.,;:!?')
        start_byte = len(text[:match.start()].encode('utf-8'))
        end_byte = start_byte + len(url.encode('utf-8'))
        facets.append({
            "index": {"byteStart": start_byte, "byteEnd": end_byte},
            "features": [{"$type": "app.bsky.richtext.facet#link", "uri": url}],
        })
    # Hashtags
    for match in re.finditer(r'(?<!\w)#([A-Za-z0-9_]+)', text):
        tag = match.group(1)
        start_byte = len(text[:match.start()].encode('utf-8'))
        end_byte = len(text[:match.end()].encode('utf-8'))
        facets.append({
            "index": {"byteStart": start_byte, "byteEnd": end_byte},
            "features": [{"$type": "app.bsky.richtext.facet#tag", "tag": tag}],
        })
    return facets


def post_to_bluesky(handle, password, text_content):
    """Autentica y publica una entrada en la red social Bluesky (AT Protocol)."""
    auth_url = "https://bsky.social/xrpc/com.atproto.server.createSession"
    try:
        auth_res = requests.post(auth_url, json={"identifier": handle, "password": password}, timeout=15)
        if auth_res.status_code != 200:
            print(f"⚠️ Error autenticando en Bluesky (Código {auth_res.status_code}): {auth_res.text}")
            return False
            
        session = auth_res.json()
        access_token = session.get("accessJwt")
        did = session.get("did")
        
        post_url = "https://bsky.social/xrpc/com.atproto.repo.createRecord"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json"
        }
        
        now_iso = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        record = {
            "$type": "app.bsky.feed.post",
            "text": text_content,
            "langs": ["es"],
            "createdAt": now_iso,
        }
        facets = build_bsky_facets(text_content)
        if facets:
            record["facets"] = facets

        payload = {
            "repo": did,
            "collection": "app.bsky.feed.post",
            "record": record,
        }
        
        post_res = requests.post(post_url, json=payload, headers=headers, timeout=15)
        if post_res.status_code in (200, 201):
            result = post_res.json()
            print(f"✅ Publicado en Bluesky con éxito! URI: {result.get('uri')}")
            return True
        else:
            print(f"⚠️ Error al publicar en Bluesky (Código {post_res.status_code}): {post_res.text}")
            return False
            
    except Exception as e:
        print(f"❌ Error de red al conectar con la API de Bluesky: {e}")
        return False

def run_bluesky_bot():
    print("===============================================")
    print("🦋 INICIANDO BOT DE BLUESKY (AT PROTOCOL)")

    handle = os.getenv("BLUESKY_HANDLE")
    password = os.getenv("BLUESKY_APP_PASSWORD") or os.getenv("BLUESKY_PASSWORD")
    db_url = os.getenv("DATABASE_URL")
    frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")

    if not handle or not password:
        print("⚠️  Faltan las credenciales BLUESKY_HANDLE o BLUESKY_PASSWORD en las variables de entorno.")
        print("   Omitiendo publicación en Bluesky.")
        print("===============================================")
        return

    if not db_url:
        print("❌ Error: No se encontró la variable DATABASE_URL.")
        print("===============================================")
        return

    BLOG_ARTICLES = [
        {"title": "Portal Trabajo IT vs InfoJobs y LinkedIn: ¿Cuál elegir en 2026?", "slug": "portal-trabajo-it-vs-infojobs-linkedin"},
        {"title": "Cómo conseguir tu primer empleo de programador sin experiencia (2026)", "slug": "como-conseguir-primer-empleo-programador-junior-2026"},
        {"title": "Cómo crear un perfil de GitHub que atraiga a reclutadores IT", "slug": "github-portfolio-guia-definitiva-desarrolladores"},
        {"title": "Guía de salarios DevOps y Cloud en España (2026)", "slug": "salario-devops-cloud-espana-2026"},
        {"title": "Cómo optimizar tu CV para superar filtros ATS", "slug": "como-optimizar-cv-programador-filtros-ats"}
    ]

    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()
        
        query = """
            SELECT id, COALESCE(NULLIF(title_es, ''), title) AS display_title, company, location, salary, category 
            FROM jobs 
            WHERE is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')) AND last_bluesky_posted_at IS NULL
            ORDER BY created_at DESC 
            LIMIT 3
        """
        cur.execute(query)
        jobs = cur.fetchall()
        
    except Exception as e:
        print(f"❌ Error consultando base de datos: {e}")
        print("===============================================")
        return

    if not jobs:
        print("💡 No hay ofertas nuevas sin publicar en Bluesky. Compartiendo artículo del blog...")
        article = random.choice(BLOG_ARTICLES)
        post_text = (
            f"📚 Guía recomendada para desarrolladores:\n\n"
            f"💡 {article['title']}\n\n"
            f"🔗 {frontend_url}/blog/{article['slug']}?utm_source=bluesky&utm_medium=social\n\n"
            f"#TechJobs #WebDev #Programacion #CareerTech"
        )
        post_to_bluesky(handle, password, post_text)
        cur.close()
        conn.close()
        print("===============================================")
        return

    jobs_to_post = jobs[:2]
    print(f"📣 Seleccionadas {len(jobs_to_post)} ofertas para publicar en Bluesky.")

    for idx, job in enumerate(jobs_to_post):
        from logic.social_sanitize import sanitize_social_text, is_safe_social_job
        job_id, title, company, location, salary, category = job
        if not is_safe_social_job(title, company):
            print(f"⚠️ Oferta {job_id} omitida por filtro de moderación social.")
            continue
        title = sanitize_social_text(title, 120)
        company = sanitize_social_text(company, 80)
        location = sanitize_social_text(location, 60)
        job_url = f"{frontend_url}/job/{get_job_slug(job_id, title, location, company)}?utm_source=bluesky&utm_medium=social"
        
        post_text = f"🚀 Nueva vacante IT en España:\n\n"
        post_text += f"💼 {title}\n"
        post_text += f"🏢 {company}\n"
        post_text += f"📍 {location}\n"
        if salary and salary != "Consultar" and salary.strip() != "":
            post_text += f"💰 {salary}\n"
        post_text += f"\n🔗 Aplicar aquí: {job_url}\n\n"
        post_text += "#EmpleoIT #TechJobs #Programacion #Remoto"

        print(f"📝 [Bluesky {idx+1}/{len(jobs_to_post)}] Publicando: {title} en {company}")
        published = post_to_bluesky(handle, password, post_text)

        if published:
            try:
                cur.execute("UPDATE jobs SET last_bluesky_posted_at = %s WHERE id = %s", (datetime.now(), job_id))
                conn.commit()
            except Exception as db_err:
                print(f"⚠️ Error actualizando last_bluesky_posted_at: {db_err}")

        if idx < len(jobs_to_post) - 1:
            time.sleep(15)

    try:
        cur.close()
        conn.close()
    except Exception as close_err:
        print(f"⚠️ Error cerrando conexión BD en bluesky_bot: {close_err}")
    print("===============================================")

if __name__ == "__main__":
    run_bluesky_bot()
