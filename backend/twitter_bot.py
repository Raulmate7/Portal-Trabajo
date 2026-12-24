import base64
import hashlib
import hmac
import os
import random
import secrets
import time
import urllib.parse
from datetime import datetime, timedelta

import psycopg2
import requests

from logic.image_generator import generate_job_card
from logic.slug import get_job_slug


def _oauth_percent_encode(val: str) -> str:
    return urllib.parse.quote(str(val), safe="~")


def _build_oauth1_header(
    method: str,
    url: str,
    consumer_key: str,
    consumer_secret: str,
    access_token: str,
    access_secret: str,
) -> str:
    """Genera cabecera Authorization OAuth 1.0a (HMAC-SHA1) sin depender de tweepy/oauthlib."""
    oauth_params = {
        "oauth_consumer_key": consumer_key,
        "oauth_nonce": secrets.token_hex(16),
        "oauth_signature_method": "HMAC-SHA1",
        "oauth_timestamp": str(int(time.time())),
        "oauth_token": access_token,
        "oauth_version": "1.0",
    }
    parsed = urllib.parse.urlsplit(url)
    base_url = urllib.parse.urlunsplit((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path, "", ""))
    query_pairs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    all_params = sorted(
        [(_oauth_percent_encode(k), _oauth_percent_encode(v)) for k, v in list(oauth_params.items()) + query_pairs]
    )
    param_str = "&".join(f"{k}={v}" for k, v in all_params)
    base_string = "&".join([method.upper(), _oauth_percent_encode(base_url), _oauth_percent_encode(param_str)])
    signing_key = f"{_oauth_percent_encode(consumer_secret)}&{_oauth_percent_encode(access_secret)}"
    digest = hmac.new(signing_key.encode("utf-8"), base_string.encode("utf-8"), hashlib.sha1).digest()
    oauth_params["oauth_signature"] = base64.b64encode(digest).decode("ascii")
    header_items = ", ".join(
        f'{_oauth_percent_encode(k)}="{_oauth_percent_encode(v)}"' for k, v in sorted(oauth_params.items())
    )
    return f"OAuth {header_items}"


def _twitter_post_tweet(
    text: str,
    consumer_key: str,
    consumer_secret: str,
    access_token: str,
    access_secret: str,
    media_ids: list[str] | None = None,
) -> str:
    url = "https://api.twitter.com/2/tweets"
    payload: dict = {"text": text}
    if media_ids:
        payload["media"] = {"media_ids": [str(m) for m in media_ids]}
    auth_header = _build_oauth1_header("POST", url, consumer_key, consumer_secret, access_token, access_secret)
    resp = requests.post(
        url,
        json=payload,
        headers={"Authorization": auth_header, "Content-Type": "application/json"},
        timeout=15,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Twitter v2 HTTP {resp.status_code}: {resp.text[:200]}")
    data = resp.json() or {}
    return str((data.get("data") or {}).get("id") or "")


def _twitter_upload_media(
    image_path: str,
    consumer_key: str,
    consumer_secret: str,
    access_token: str,
    access_secret: str,
) -> str:
    url = "https://upload.twitter.com/1.1/media/upload.json"
    auth_header = _build_oauth1_header("POST", url, consumer_key, consumer_secret, access_token, access_secret)
    with open(image_path, "rb") as fh:
        resp = requests.post(
            url,
            files={"media": fh},
            headers={"Authorization": auth_header},
            timeout=20,
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"Twitter media upload HTTP {resp.status_code}: {resp.text[:200]}")
    data = resp.json() or {}
    media_id = data.get("media_id_string") or data.get("media_id")
    if not media_id:
        raise RuntimeError("Respuesta sin media_id al subir imagen a Twitter")
    return str(media_id)

def get_sector_slug(title, category):
    title_lower = (title or "").lower()
    # Coincidencia con tecnologías específicas
    if "react" in title_lower: return "react"
    elif "node" in title_lower: return "node"
    elif "python" in title_lower: return "python"
    elif "java" in title_lower and "javascript" not in title_lower: return "java"
    elif "devops" in title_lower: return "devops"
    elif "aws" in title_lower: return "aws"
    elif "angular" in title_lower: return "angular"
    elif "vue" in title_lower: return "vue"
    elif "flutter" in title_lower: return "flutter"
    elif "kotlin" in title_lower: return "kotlin"
    elif "swift" in title_lower: return "swift"
    
    # Mapeo de categorías generales
    cat_map = {
        'Backend': 'backend',
        'Frontend': 'frontend',
        'Data & AI': 'data',
        'Cloud & DevOps': 'cloud',
        'Mobile': 'mobile',
    }
    return cat_map.get(category, 'informatica-tecnologia')


# Plantillas de Tweet expuestas a nivel de módulo
TEMPLATES = [
    "🚀 ¡Nueva oferta de empleo en tecnología!\n\n💼 {title}\n🏢 {company}\n📍 {location}\n\n👉 Detalles: {url}\n🔍 Más ofertas: {cat_url}\n\n{hashtags}",
    "🔥 ¿Buscas un nuevo reto IT? Te traemos esta vacante recién publicada:\n\n💼 {title}\n🏢 {company}\n📍 {location}\n\n👉 Info: {url}\n🔍 Más: {cat_url}\n\n{hashtags}",
    "💻 ¡Oportunidad laboral tech disponible!\n\n💼 {title}\n🏢 {company}\n📍 {location}\n\n👉 Aplica: {url}\n🔍 Más: {cat_url}\n\n{hashtags}",
    "🌟 Únete al equipo. Se busca talento especializado:\n\n💼 {title}\n🏢 {company}\n📍 {location}\n\n👉 Info y aplicar: {url}\n🔍 Más: {cat_url}\n\n{hashtags}"
]

def run_twitter_bot():
    print("===============================================")
    print("🤖 INICIANDO BOT DE TWITTER")

    # 1. Configurar credenciales de Twitter
    twitter_api_key = os.getenv("TWITTER_API_KEY")
    twitter_api_secret = os.getenv("TWITTER_API_SECRET")
    twitter_access_token = os.getenv("TWITTER_ACCESS_TOKEN")
    twitter_access_secret = os.getenv("TWITTER_ACCESS_SECRET")
    db_url = os.getenv("DATABASE_URL")
    base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")

    if not all([twitter_api_key, twitter_api_secret, twitter_access_token, twitter_access_secret]):
        print("⚠️  Faltan credenciales de Twitter en las variables de entorno. Omitiendo publicación.")
        return

    if not db_url:
        print("❌ No se encontró DATABASE_URL.")
        return

    # 2. Verificar configuración OAuth 1.0a para API Twitter v2
    print("✅ Cliente OAuth 1.0a listo para la API de Twitter (X) v2.")

    # Lista de artículos recomendados para publicar cuando no hay ofertas nuevas
    BLOG_ARTICLES = [
        {"title": "Portal Trabajo IT vs InfoJobs y LinkedIn: ¿Cuál elegir en 2026?", "slug": "portal-trabajo-it-vs-infojobs-linkedin"},
        {"title": "Cómo conseguir tu primer empleo de programador sin experiencia (2026)", "slug": "como-conseguir-primer-empleo-programador-junior-2026"},
        {"title": "Cómo crear un perfil de GitHub que atraiga a reclutadores IT", "slug": "github-portfolio-guia-definitiva-desarrolladores"},
        {"title": "Guía de salarios DevOps y Cloud en España (2026)", "slug": "salario-devops-cloud-espana-2026"},
        {"title": "Cómo optimizar tu CV para superar filtros ATS", "slug": "como-optimizar-cv-programador-filtros-ats"},
        {"title": "Cómo superar una entrevista técnica de React", "slug": "como-superar-entrevista-tecnica-react"}
    ]

    # 3. Conectar a BD y extraer ofertas no tuiteadas
    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()
        
        # Buscamos ofertas activas que no hayan sido tuiteadas
        query = """
            SELECT id, title, company, location, salary, category 
            FROM jobs 
            WHERE is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')) AND last_tweeted_at IS NULL
            ORDER BY created_at DESC 
            LIMIT 10
        """
        cur.execute(query)
        recent_jobs = cur.fetchall()
        
    except Exception as e:
        print(f"❌ Error al consultar PostgreSQL: {e}")
        return

    # Fallback si no hay ofertas nuevas: publicamos un artículo del blog
    if not recent_jobs:
        print("🤷‍♂️ No hay ofertas nuevas sin tuitear. Publicando contenido educativo del blog...")
        article = random.choice(BLOG_ARTICLES)
        tweet_text = (
            f"📚 ¡Artículo recomendado del blog!\n\n"
            f"💡 {article['title']}\n\n"
            f"👉 Lee el artículo completo aquí: {base_url}/blog/{article['slug']}\n\n"
            f"#BlogIT #DesarrolloSoftware #Programacion #EmpleoIT #Frontend #Backend"
        )
        try:
            tweet_id = _twitter_post_tweet(
                tweet_text,
                twitter_api_key,
                twitter_api_secret,
                twitter_access_token,
                twitter_access_secret,
            )
            print(f"✅ ¡Tweet de blog publicado con éxito! ID: {tweet_id}")
        except Exception as e:
            print(f"❌ Error al publicar tweet de blog: {e}")
        
        cur.close()
        conn.close()
        return

    # Seleccionar ofertas a publicar (por defecto 5, configurable por env)
    limit_tweets = int(os.getenv("TWITTER_POST_LIMIT", "5"))
    jobs_to_tweet = recent_jobs[:limit_tweets]
    print(f"📣 Seleccionadas {len(jobs_to_tweet)} ofertas nuevas para publicar en Twitter (X).")

    for idx, job in enumerate(jobs_to_tweet):
        job_id, title, company, location, salary, category = job
        
        # Extraer tecnología para hashtags
        title_lower = title.lower()
        tags = ["#TrabajoRemoto" if "remoto" in location.lower() or "remote" in location.lower() else "#EmpleoIT"]
        if "react" in title_lower: tags.append("#ReactJS")
        if "python" in title_lower: tags.append("#Python")
        if "java" in title_lower and "javascript" not in title_lower: tags.append("#Java")
        if "node" in title_lower: tags.append("#NodeJS")
        if "devops" in title_lower or "aws" in title_lower: tags.append("#DevOps")
        if "angular" in title_lower: tags.append("#Angular")
        if "vue" in title_lower: tags.append("#VueJS")
        if "flutter" in title_lower: tags.append("#Flutter")
        
        hashtags_str = " ".join(tags) + " #Programacion"
        job_url = f"{base_url}/job/{get_job_slug(job_id, title, location, company)}"
        cat_slug = get_sector_slug(title, category)
        cat_url = f"{base_url}/trabajos/{cat_slug}"
        
        # Formatear el Tweet usando una plantilla aleatoria (SEC-032)
        from logic.social_sanitize import sanitize_social_text, is_safe_social_job
        if not is_safe_social_job(title, company):
            print(f"⚠️ Oferta {job_id} omitida por filtro de moderación social.")
            continue
        template = random.choice(TEMPLATES)
        tweet_text = template.format(
            title=sanitize_social_text(title, 110),
            company=sanitize_social_text(company, 70),
            location=sanitize_social_text(location, 50),
            url=job_url,
            cat_url=cat_url,
            hashtags=hashtags_str
        )
        
        print(f"\n📝 Preparando Tweet {idx+1}/{len(jobs_to_tweet)}:\n{tweet_text}\n")
        
        # Generar la imagen en runtime dir seguro (R3-M07-024: nunca /tmp)
        import re as _re
        from logic.runtime_paths import get_runtime_dir
        safe_job_id = _re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id)) or "job"
        image_path = os.path.join(get_runtime_dir("cards"), f"temp_card_{safe_job_id}.jpg")
        has_image = False
        try:
            generate_job_card(
                title=title,
                company=company,
                location=location,
                salary=salary,
                output_path=image_path
            )
            has_image = os.path.exists(image_path)
        except Exception as img_err:
            print(f"⚠️ No se pudo generar la tarjeta de imagen para el tweet: {img_err}")
        
        # Enviar el Tweet (con imagen si es posible, fallback a texto)
        published = False
        try:
            # Intentamos subir la imagen con API v1.1
            if has_image:
                try:
                    media_id = _twitter_upload_media(
                        image_path,
                        twitter_api_key,
                        twitter_api_secret,
                        twitter_access_token,
                        twitter_access_secret,
                    )
                    tweet_id = _twitter_post_tweet(
                        tweet_text,
                        twitter_api_key,
                        twitter_api_secret,
                        twitter_access_token,
                        twitter_access_secret,
                        media_ids=[media_id],
                    )
                    print(f"✅ ¡Tweet {idx+1} publicado con imagen! ID: {tweet_id}")
                    published = True
                except Exception as media_err:
                    print(f"⚠️ Falló la subida de imagen a Twitter ({media_err}). Reintentando solo texto...")
            
            # Fallback a tweet de solo texto
            if not published:
                tweet_id = _twitter_post_tweet(
                    tweet_text,
                    twitter_api_key,
                    twitter_api_secret,
                    twitter_access_token,
                    twitter_access_secret,
                )
                print(f"✅ ¡Tweet {idx+1} publicado (solo texto)! ID: {tweet_id}")
                published = True
                
        except Exception as e:
            print(f"❌ Error al enviar el Tweet {idx+1}: {e}")
                    
        # Limpiar archivo temporal si existe
        if has_image and os.path.exists(image_path):
            try:
                os.remove(image_path)
            except Exception as rm_err:
                print(f"⚠️ Error eliminando imagen temporal {image_path}: {rm_err}")
                
        # Si se publicó con éxito, actualizamos la base de datos
        if published:
            try:
                cur.execute("UPDATE jobs SET last_tweeted_at = %s WHERE id = %s", (datetime.now(), job_id))
                conn.commit()
                print(f"💾 BD actualizada para oferta {job_id}.")
            except Exception as db_err:
                print(f"⚠️ Error al actualizar last_tweeted_at en BD: {db_err}")
                
        # Esperar 60 segundos antes de enviar el siguiente tweet
        if idx < len(jobs_to_tweet) - 1:
            print("💤 Esperando 60 segundos antes de enviar el siguiente tweet...")
            time.sleep(60)

    # Cerrar conexiones
    try:
        cur.close()
        conn.close()
    except Exception as close_err:
        print(f"⚠️ Error cerrando conexión BD en twitter_bot: {close_err}")

    print("===============================================")
    import sys
    sys.stdout.flush()

if __name__ == "__main__":
    run_twitter_bot()
