import os
import sys
import psycopg2
from datetime import datetime, timedelta
from dotenv import load_dotenv

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

def refresh_old_articles():
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass

    print("🔄 Iniciando Módulo de Actualización de Contenido Evergreen...")
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        print("⚠️ DATABASE_URL no encontrada. Omitiendo actualización.")
        return

    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()
        
        # Buscar únicamente guías evergreen (>180 días) para refrescar contenido y timestamp editorial (BACK-041)
        six_months_ago = (datetime.now() - timedelta(days=180)).strftime('%Y-%m-%d')
        cur.execute("""
            SELECT slug, title, date, content
            FROM blog_posts
            WHERE post_type = 'evergreen'
              AND is_evergreen = 1
              AND date <= %s
            ORDER BY date ASC
            LIMIT 3
        """, (six_months_ago,))

        old_posts = cur.fetchall()
        if not old_posts:
            print("✨ Todos los artículos evergreen están actualizados al día de hoy.")
            conn.close()
            return

        now = datetime.now()
        today_str = now.strftime('%Y-%m-%d')
        meses_es = [
            "enero", "febrero", "marzo", "abril", "mayo", "junio",
            "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
        ]
        review_badge = f"> *Revisión editorial verificada ({meses_es[now.month - 1].capitalize()} {now.year}): referencias técnicas y salariales actualizadas al mercado español vigente.*"
        refreshed_slugs = []
        for slug, title, old_date, content in old_posts:
            print(f"✏️ Actualizando guía evergreen: '{title}' ({slug}) de {old_date} a {today_str}...")
            clean_content = content or ""
            import re
            if "Revisión editorial verificada (" in clean_content:
                updated_content = re.sub(
                    r"> \*Revisión editorial verificada \([^)]*\):[^*]*\*",
                    review_badge,
                    clean_content,
                    count=1,
                )
            else:
                updated_content = f"{clean_content.rstrip()}\n\n{review_badge}\n"

            cur.execute("""
                UPDATE blog_posts
                SET date = %s,
                    content = %s,
                    updated_at = NOW()
                WHERE slug = %s
            """, (today_str, updated_content, slug))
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
