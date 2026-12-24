import os
import time
import psycopg2
import base64
import html
import hashlib
import urllib.parse
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.classifier import match_keywords_boundary
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import generate_unsubscribe_link
from logic.salary_parser import parse_salary_eur
from logic.email_renderer import render_email_html
from logic.email_transport import EmailTransportClient
from logic.ssrf import is_safe_public_url
from logic.tracking import build_track_click_url, build_track_open_url, replace_placeholder_tracking_links

load_dotenv()

def encrypt_referral_code(email: str) -> str:
    """Cifra el correo para generar un enlace de referido opaco AES-256-GCM y prevenir filtración de PII."""
    secret = os.getenv("MAGIC_LINK_SECRET") or os.getenv("CRON_SECRET")
    if not secret:
        return ""
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        key = hashlib.sha256(secret.encode()).digest()
        aesgcm = AESGCM(key)
        iv = os.urandom(12)
        clean_email = email.strip().lower().encode('utf-8')
        enc = aesgcm.encrypt(iv, clean_email, None)
        tag = enc[-16:]
        ct = enc[:-16]
        return f"ref_{iv.hex()}_{tag.hex()}_{ct.hex()}"
    except Exception as e:
        print(f"Error encrypting referral code: {e}")
        return ""

def get_custom_udemy_link(tech_keywords):
    base_udemy = "https://trk.udemy.com/9VMAEj"
    if not tech_keywords:
        return f"{base_udemy}?subid=newsletter_general"
    
    techs = tech_keywords.lower()
    if any(k in techs for k in ['react', 'frontend', 'javascript', 'typescript', 'next', 'vue', 'angular']):
        return f"{base_udemy}?subid=newsletter_react&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Freact-the-complete-guide-incl-redux%2F"
    elif any(k in techs for k in ['python', 'data', 'machine', 'learning', 'ai', 'sql']):
        return f"{base_udemy}?subid=newsletter_python&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fcomplete-python-bootcamp%2F"
    elif any(k in techs for k in ['java', 'spring', 'csharp', 'php', 'backend', 'node']):
        return f"{base_udemy}?subid=newsletter_backend&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fthe-complete-web-development-bootcamp%2F"
    elif any(k in techs for k in ['cloud', 'devops', 'aws', 'docker', 'kubernetes']):
        return f"{base_udemy}?subid=newsletter_devops&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fdecodingdevops%2F"
    
    return f"{base_udemy}?subid=newsletter_general"

def send_newsletter():
    print("===============================================")
    print("🚀 PREPARANDO ENVÍO DE NEWSLETTER SEMANAL...")

    # 1. CONEXIÓN A BASE DE DATOS
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error crítico conectando a BD: {e}")
        return

    # 2. BUSCAR OFERTAS (Últimos 7 días para el resumen semanal)
    search_window = datetime.now() - timedelta(days=7)
    
    cur.execute("""
        SELECT id, title, company, location, url_source, category, title_es, skills_json, work_mode, salary
        FROM jobs 
        WHERE created_at > %s
          AND is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
        ORDER BY (salary_min_eur IS NOT NULL) DESC, created_at DESC
    """, (search_window,))
    
    all_jobs = cur.fetchall()

    if not all_jobs:
        print("💤 No hay ofertas nuevas esta semana. Fin del proceso.")
        print("===============================================")
        conn.close()
        return

    # --- INICIO RUNDOWN SEMANAL (TENDENCIAS MERCADO IT) ---
    # A. Top 3 tecnologías demandadas (por conteo de coincidencias en título de la última semana)
    tech_counts = {
        'React': 0, 'Node.js': 0, 'Python': 0, 'Java': 0, 'TypeScript': 0,
        'Angular': 0, 'Vue.js': 0, 'PHP': 0, 'DevOps/Cloud': 0
    }
    for job in all_jobs:
        title = (job[1] or '').lower()
        if 'react' in title: tech_counts['React'] += 1
        if 'node' in title: tech_counts['Node.js'] += 1
        if 'python' in title: tech_counts['Python'] += 1
        if 'java' in title and 'javascript' not in title: tech_counts['Java'] += 1
        if 'typescript' in title: tech_counts['TypeScript'] += 1
        if 'angular' in title: tech_counts['Angular'] += 1
        if 'vue' in title: tech_counts['Vue.js'] += 1
        if 'php' in title: tech_counts['PHP'] += 1
        if 'devops' in title or 'aws' in title or 'cloud' in title: tech_counts['DevOps/Cloud'] += 1
    
    top_techs = sorted([(k, v) for k, v in tech_counts.items() if v > 0], key=lambda x: x[1], reverse=True)[:3]

    # B. Empresa más contratante de la semana
    company_counts = {}
    for job in all_jobs:
        comp = job[2]
        if comp and comp.strip():
            company_counts[comp] = company_counts.get(comp, 0) + 1
    top_company_row = sorted(company_counts.items(), key=lambda x: x[1], reverse=True)
    top_company_name = top_company_row[0][0] if top_company_row else None
    top_company_count = top_company_row[0][1] if top_company_row else 0

    # C. Oferta con mejor salario de la semana (normalizado a EUR vía parse_salary_eur, BACK-037)
    cur.execute("""
        SELECT COALESCE(NULLIF(title_es, ''), title), company, salary
        FROM jobs
        WHERE created_at > %s AND is_active = TRUE AND salary IS NOT NULL AND salary != '' AND salary != 'Consultar'
    """, (search_window,))
    salary_rows = cur.fetchall()
    
    top_salary_job = None
    max_salary_val = 0
    for s_title, s_company, salary_str in salary_rows:
        try:
            min_eur, max_eur, _currency = parse_salary_eur(salary_str)
            val = max_eur or min_eur or 0
            if 0 < val <= 300000 and val > max_salary_val:
                max_salary_val = val
                top_salary_job = (s_title, s_company, salary_str)
        except Exception:
            continue

    # Construir el bloque HTML del Rundown Semanal
    rundown_html = ""
    if top_techs or top_company_name or top_salary_job:
        rundown_html = """
        <div style="margin-bottom: 24px; padding: 20px; background-color: #faf5ff; border: 1px dashed #c084fc; border-radius: 12px;">
            <h3 style="color: #6b21a8; margin: 0 0 12px 0; font-size: 15px; font-weight: 850; text-transform: uppercase; letter-spacing: 0.5px;">
                📊 El Rundown Semanal del Mercado IT
            </h3>
            <ul style="margin: 0; padding: 0; list-style: none; font-size: 13px; color: #581c87; line-height: 1.6;">
        """
        if top_techs:
            tech_items = [f"<strong>{t[0]}</strong> ({t[1]} ofertas)" for t in top_techs]
            rundown_html += f"""
                <li style="margin-bottom: 8px;">
                    🚀 <strong>Tecnologías más demandadas:</strong> {', '.join(tech_items)}.
                </li>
            """
        if top_company_name:
            top_company_name_esc = html.escape(str(top_company_name))
            rundown_html += f"""
                <li style="margin-bottom: 8px;">
                    🏢 <strong>Líder de contratación:</strong> <strong>{top_company_name_esc}</strong> ha publicado {top_company_count} ofertas de empleo esta semana.
                </li>
            """
        if top_salary_job:
            top_salary_esc = html.escape(str(top_salary_job[2]))
            top_pos_esc = html.escape(str(top_salary_job[0]))
            top_comp_esc = html.escape(str(top_salary_job[1]))
            rundown_html += f"""
                <li style="margin-bottom: 0;">
                    💰 <strong>Sueldo top de la semana:</strong> {top_salary_esc} para la posición <em>{top_pos_esc}</em> en <strong>{top_comp_esc}</strong>.
                </li>
            """
        rundown_html += """
            </ul>
        </div>
        """
    # --- FIN RUNDOWN SEMANAL ---

    # Buscar ofertas destacadas pro o enterprise activas (sponsors de la semana)
    cur.execute("""
        SELECT id, title, company, location, url_source, category, plan, title_es 
        FROM jobs 
        WHERE is_active = TRUE AND is_featured = TRUE 
          AND (featured_expires_at IS NULL OR featured_expires_at > NOW())
          AND plan IN ('destacado_pro', 'destacado_enterprise')
        ORDER BY created_at DESC 
        LIMIT 3
    """)
    featured_jobs = cur.fetchall()
    print(f"⭐ Encontradas {len(featured_jobs)} ofertas patrocinadas/destacadas para el boletín.")

    # Buscar artículo editorial real más reciente en BD (fallback seguro a guía salarial fija, BACK-037)
    weekly_blog_title = "Guía de salarios para programadores en España (2026)"
    weekly_blog_desc = "¿Cuánto deberías cobrar? Analizamos las tendencias salariales para perfiles Junior, Mid y Senior en las principales ciudades."
    weekly_blog_path = "/recursos/guia-salarios-it"
    try:
        cur.execute("""
            SELECT title, slug
            FROM blog_posts
            WHERE COALESCE(status, 'published') = 'published'
              AND slug IS NOT NULL AND slug != ''
            ORDER BY date DESC, created_at DESC
            LIMIT 1
        """)
        latest_post = cur.fetchone()
        if latest_post and latest_post[1]:
            weekly_blog_title = str(latest_post[0] or weekly_blog_title)
            weekly_blog_path = f"/blog/{latest_post[1]}"
    except Exception:
        pass

    newsletter_sponsors = []
    try:
        cur.execute("""
            SELECT id, company_name, plan, headline, ad_copy, target_url, scheduled_edition_date
            FROM newsletter_sponsors
            WHERE status = 'aprobado'
              AND sent_at IS NULL
              AND (scheduled_edition_date IS NULL OR scheduled_edition_date <= CURDATE())
            ORDER BY created_at ASC
            LIMIT 2
        """)
        newsletter_sponsors = cur.fetchall() or []
    except Exception as sp_err:
        print(f"ℹ️ Nota consultando newsletter_sponsors: {sp_err}")
        newsletter_sponsors = []

    def _render_newsletter_sponsors_html(recipient_email: str) -> str:
        if not newsletter_sponsors:
            return ""
        sponsor_items_html = ""
        for sp_row in newsletter_sponsors:
            sp_name = html.escape(str(sp_row[1] or "Empresa Patrocinadora"))
            sp_headline = html.escape(str(sp_row[3] or "").strip()) if len(sp_row) > 3 and sp_row[3] else ""
            sp_copy = html.escape(str(sp_row[4] or "").strip()) if len(sp_row) > 4 and sp_row[4] else ""
            raw_url = str(sp_row[5] or "").strip() if len(sp_row) > 5 and sp_row[5] else ""
            safe_link_html = ""
            if raw_url:
                parsed = urllib.parse.urlparse(raw_url)
                if parsed.scheme == "https" and is_safe_public_url(raw_url, resolve_dns=False):
                    tracked_url = html.escape(build_track_click_url(base_url, recipient_email, campaign_name, raw_url), quote=True)
                    safe_link_html = f'<p style="margin: 8px 0 0;"><a href="{tracked_url}" style="color: #b45309; font-size: 12px; font-weight: bold; text-decoration: underline;">Saber más →</a></p>'
            title_html = f'<p style="margin: 6px 0 0; color: #78350f; font-size: 14px; font-weight: 700;">{sp_headline}</p>' if sp_headline else ""
            copy_text = sp_copy or "Patrocinador oficial de esta edición del boletín semanal."
            sponsor_items_html += f"""
                <div style="padding: 12px 14px; margin-top: 8px; background: #ffffff; border: 1px solid #fde68a; border-radius: 8px;">
                    <strong style="color: #78350f; font-size: 13px;">🏢 {sp_name}</strong>
                    {title_html}
                    <p style="margin: 4px 0 0; color: #92400e; font-size: 12px; line-height: 1.45;">{copy_text}</p>
                    {safe_link_html}
                </div>
            """
        return f"""
            <div style="margin: 0 0 24px 0; padding: 16px; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px;">
                <p style="margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #b45309; font-weight: bold;">
                    💎 Ediciones patrocinadas
                </p>
                {sponsor_items_html}
            </div>
        """

    # Clasificar ofertas por categorías para el bloque estándar (máximo 6 por categoría)
    jobs_by_cat = {
        'Backend': [],
        'Frontend': [],
        'Data & AI': [],
        'Cloud & DevOps': [],
        'Mobile': [],
        'Otros': []
    }
    
    for job in all_jobs:
        cat = job[5] or 'Otros'
        if cat not in jobs_by_cat:
            cat = 'Otros'
        if len(jobs_by_cat[cat]) < 3:
            jobs_by_cat[cat].append(job)

    # Contar total de ofertas a incluir en la parte estándar
    total_included = sum(len(jobs) for jobs in jobs_by_cat.values())
    if total_included == 0:
        print("💤 No hay ofertas en las categorías principales. Fin del proceso.")
        print("===============================================")
        conn.close()
        return

    # Mapeo de emojis para cada categoría
    cat_emojis = {
        'Backend': '💻',
        'Frontend': '🎨',
        'Data & AI': '📊',
        'Cloud & DevOps': '☁️',
        'Mobile': '📱',
        'Otros': '💼'
    }

    # Mapeo de colores para las líneas de categoría
    cat_colors = {
        'Backend': '#3b82f6', # Azul
        'Frontend': '#10b981', # Esmeralda
        'Data & AI': '#8b5cf6', # Violeta
        'Cloud & DevOps': '#f97316', # Naranja
        'Mobile': '#ec4899', # Rosa
        'Otros': '#6b7280' # Gris
    }

    # 3. PREPARAR HTML ESTÁNDAR (COMÚN)
    standard_jobs_html = ""
    for cat, jobs in jobs_by_cat.items():
        if not jobs:
            continue
            
        emoji = cat_emojis.get(cat, '💼')
        color = cat_colors.get(cat, '#4F46E5')
        
        standard_jobs_html += f"""
            <h2 style="color: #1f2937; border-bottom: 2px solid {color}30; padding-bottom: 6px; margin-top: 28px; margin-bottom: 14px; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
                {emoji} {cat}
            </h2>
        """
        
        for job in jobs:
            job_id, title, company, location, url_source, _, title_es = job[:7]
            base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
            display_title = title_es or title
            title_esc = html.escape(str(display_title or ''))
            company_esc = html.escape(str(company or ''))
            location_esc = html.escape(str(location or ''))
            original_job_link = f"{base_url}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal&utm_term={urllib.parse.quote(cat)}&utm_content={job_id}"
            job_link = f"{base_url}/api/track-click?email=##EMAIL##&campaign=##CAMPAIGN##&redirect={urllib.parse.quote(original_job_link)}"

            standard_jobs_html += (
                f'<div class="jcard" style="border-left-color:{color}">'
                f'<h3 class="jtitle">{title_esc}</h3>'
                f'<p class="jmeta">🏢 {company_esc} | 📍 {location_esc}</p>'
                f'<a href="{job_link}" class="jbtn" style="background:{color}">Ver Oferta →</a>'
                f'</div>'
            )

    # Enlaces fijos
    base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
    CV_LINK = f"{base_url}/recursos?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal"

    # 4. OBTENER SUSCRIPTORES CON SUS PREFERENCIAS (LEG-010 + newsletter_last_sent_at independiente, BACK-018)
    cur.execute("""
        SELECT email, tech_keywords 
        FROM subscribers 
        WHERE email IS NOT NULL 
          AND email NOT LIKE '%@deleted.local'
          AND frequency = 'weekly'
          AND is_active = TRUE
          AND confirmed_at IS NOT NULL
          AND COALESCE(marketing_accepted, FALSE) = TRUE
          AND (newsletter_last_sent_at IS NULL OR newsletter_last_sent_at < DATE_SUB(NOW(), INTERVAL 6 DAY))
          AND NOT EXISTS (
            SELECT 1 FROM email_suppression_list esl
            WHERE esl.email_hash = SHA2(LOWER(TRIM(subscribers.email)), 256)
          )
          AND NOT EXISTS (
            SELECT 1 FROM users u
            WHERE u.id = subscribers.user_id
              AND u.email_notifications_enabled = FALSE
          )
    """)
    subscribers = cur.fetchall()

    if not subscribers:
        print("⚠️ No hay suscriptores pendientes para el boletín semanal.")
        print("===============================================")
        conn.close()
        return

    print(f"👥 Se encontraron {len(subscribers)} suscriptores. Iniciando envíos personalizados...")

    # 5. Transporte unificado Resend + fallback SMTP por micro-lotes (BACK-020 / BACK-035)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    try:
        transport.ensure_ready()
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ ERROR DE CONFIGURACIÓN DE CORREO (Revisa .env): {e}")
        conn.close()
        return

    # 6. BUCLE DE ENVÍO PERSONALIZADO (reconexión cada 50 correos + backoff exponencial)
    success_count = 0
    error_count = 0
    sent_in_batch = 0
    campaign_name = f"weekly_newsletter_{datetime.now().strftime('%Y-%m-%d')}"

    already_delivered: set[str] = set()
    try:
        cur.execute(
            "SELECT LOWER(subscriber_email) FROM email_deliveries WHERE campaign_key = %s",
            (campaign_name,),
        )
        already_delivered = {r[0] for r in (cur.fetchall() or []) if r and r[0]}
    except Exception:
        conn.rollback()

    for (email, tech_keywords) in subscribers:
        if (email or "").strip().lower() in already_delivered:
            print(f"  ⏭️ Ya entregado en campaña {campaign_name}: {mask_email(email)}")
            continue
        try:
            encrypted_ref = encrypt_referral_code(email)
            referral_url = f"{base_url}/ref/{encrypted_ref}" if encrypted_ref else f"{base_url}/referidos"
            unsubscribe_link = generate_unsubscribe_link(email)
            # 6.1. Buscar ofertas personalizadas (en memoria) para este suscriptor
            recommended_jobs = []
            recommended_html = ""
            
            if tech_keywords and tech_keywords.strip():
                keywords = [
                    k.strip().lower()
                    for k in tech_keywords.split(',')
                    if k.strip() and k.strip().lower() not in ('todas', 'all', 'cualquiera')
                ]
                if keywords:
                    for job in all_jobs:
                        job_text = f"{job[1] or ''} {job[6] or ''}"
                        job_skills = job[7] if len(job) > 7 else None
                        if match_keywords_boundary(job_text, keywords, skills=job_skills):
                            recommended_jobs.append(job)
                            if len(recommended_jobs) >= 3: # Limitamos a 3 recomendaciones destacadas
                                break
            
            if recommended_jobs:
                tech_label = html.escape(tech_keywords.replace(',', ', ').upper())
                recommended_html = f"""
                    <h2 style="color:#92400e;border-bottom:2px solid #fde68a;padding-bottom:6px;margin-top:18px;margin-bottom:12px;font-size:15px;text-transform:uppercase;">
                        ⭐ Recomendadas para tu perfil ({tech_label})
                    </h2>
                """
                for job in recommended_jobs:
                    job_id, title, company, location, url_source, job_cat, title_es = job[:7]
                    job_cat = job_cat or 'Otros'
                    display_title = title_es or title
                    title_esc = html.escape(str(display_title or ''))
                    company_esc = html.escape(str(company or ''))
                    location_esc = html.escape(str(location or ''))
                    original_job_link = f"{base_url}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal&utm_term={urllib.parse.quote(job_cat)}&utm_content={job_id}"
                    job_link = f"{base_url}/api/track-click?email=##EMAIL##&campaign=##CAMPAIGN##&redirect={urllib.parse.quote(original_job_link)}"
                    
                    recommended_html += (
                        f'<div class="jcard" style="background:#fffbeb;border-left-color:#f59e0b;border-color:#fde68a">'
                        f'<h3 class="jtitle" style="color:#78350f">{title_esc}</h3>'
                        f'<p class="jmeta" style="color:#b45309">🏢 {company_esc} | 📍 {location_esc}</p>'
                        f'<a href="{job_link}" class="jbtn" style="background:#f59e0b">Ver Oferta →</a>'
                        f'</div>'
                    )
            # 6.1.5 Generar bloque de ofertas patrocinadas/destacadas (sponsors de la semana)
            featured_html = ""
            if featured_jobs:
                featured_html = """
                    <h2 style="color: #4338ca; border-bottom: 2px solid #4338ca40; padding-bottom: 6px; margin-top: 10px; margin-bottom: 14px; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
                        ⭐ Patrocinador de la Semana
                    </h2>
                """
                for f_job in featured_jobs:
                    fj_id, fj_title, fj_company, fj_location, fj_url, fj_cat, fj_plan, fj_title_es = f_job
                    fj_cat = fj_cat or 'Otros'
                    display_fj_title = fj_title_es or fj_title
                    title_esc = html.escape(str(display_fj_title or ''))
                    company_esc = html.escape(str(fj_company or ''))
                    location_esc = html.escape(str(fj_location or ''))
                    original_fj_link = f"{base_url}/job/{get_job_slug(fj_id, fj_title, fj_location, fj_company, title_es=fj_title_es)}?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal&utm_term={urllib.parse.quote(fj_cat)}&utm_content={fj_id}"
                    fj_link = f"{base_url}/api/track-click?email=##EMAIL##&campaign=##CAMPAIGN##&redirect={urllib.parse.quote(original_fj_link)}"
                    
                    featured_html += f"""
                        <div style="margin-bottom: 16px; padding: 16px; background-color: #f5f3ff; border: 2px solid #c7d2fe; border-left: 6px solid #6366f1; border-radius: 8px; box-shadow: 0 4px 6px -1px rgba(99, 102, 241, 0.05);">
                            <span style="display: inline-block; background-color: #6366f1; color: white; padding: 2px 8px; border-radius: 4px; font-size: 9px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px;">DESTACADO</span>
                            <h3 style="color: #1e1b4b; margin: 0 0 4px; font-size: 15px; font-weight: 800; line-height: 1.4;">{title_esc}</h3>
                            <p style="margin: 0 0 10px; color: #4338ca; font-size: 12px; font-weight: 600;">🏢 {company_esc} &nbsp;|&nbsp; 📍 {location_esc}</p>
                            <a href="{fj_link}" style="display: inline-block; background-color: #4338ca; color: white; padding: 8px 18px; text-decoration: none; border-radius: 6px; font-size: 11px; font-weight: bold; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                                Ver Oferta Destacada →
                            </a>
                        </div>
                    """

            # 6.2. Combinar el HTML patrocinado, el personalizado con el estándar y firmar enlaces de tracking (SEC-042/043)
            final_jobs_html = replace_placeholder_tracking_links(
                featured_html + recommended_html + standard_jobs_html,
                base_url,
                email,
                campaign_name,
            )

            # Generar enlaces opacos firmados HMAC para los CTAs generales del correo
            user_udemy_link = get_custom_udemy_link(tech_keywords)
            bootcamp_track = build_track_click_url(base_url, email, campaign_name, user_udemy_link)
            cv_track = build_track_click_url(base_url, email, campaign_name, CV_LINK)

            alertas_mercado_orig = f"{base_url}/alertas-mercado?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal"
            alertas_mercado_track = build_track_click_url(base_url, email, campaign_name, alertas_mercado_orig)

            blog_orig = f"{base_url}{weekly_blog_path}?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal"
            blog_track = build_track_click_url(base_url, email, campaign_name, blog_orig)

            salarios_orig = f"{base_url}/salarios?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal"
            salarios_track = build_track_click_url(base_url, email, campaign_name, salarios_orig)

            visit_web_orig = f"{base_url}?utm_source=newsletter&utm_medium=email&utm_campaign=resumen_semanal"
            visit_web_track = build_track_click_url(base_url, email, campaign_name, visit_web_orig)
            open_pixel_url = build_track_open_url(base_url, email, campaign_name)

            newsletter_sponsor_html = _render_newsletter_sponsors_html(email)
            # 6.3. Generar cuerpo HTML compacto (< 65 KB anti-clipping Gmail) sobre plantilla _base.html
            inner_body = f"""
              {newsletter_sponsor_html}
              {rundown_html}
              {final_jobs_html}
              <div style="margin:18px 0;padding:16px;background:#312e81;border-radius:10px;text-align:center;">
                <h3 style="color:#fff;margin:0 0 6px;font-size:16px;">🚀 Bootcamp Fullstack Developer</h3>
                <p style="color:#c7d2fe;font-size:13px;margin:0 0 12px;">Acelera tu carrera tech haciendo proyectos reales.</p>
                <a href="{bootcamp_track}" style="display:inline-block;background:#f59e0b;color:#1f2937;padding:8px 20px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:13px;">Ver Bootcamp →</a>
              </div>
              <div style="margin:14px 0;padding:14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;">
                <h4 style="margin:0 0 4px;color:#166534;font-size:14px;">📄 ¿Tu CV no pasa los filtros ATS?</h4>
                <p style="margin:0 0 6px;color:#15803d;font-size:12px;">Usa plantillas profesionales optimizadas para recruiters.</p>
                <a href="{cv_track}" style="color:#4f46e5;font-size:13px;font-weight:bold;text-decoration:none;">Mejorar mi CV →</a>
              </div>
              <div style="margin:14px 0;padding:14px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;">
                <p style="color:#6366f1;font-size:10px;text-transform:uppercase;margin:0 0 4px;font-weight:bold;">📖 Artículo de la semana</p>
                <h3 style="margin:0 0 6px;color:#312e81;font-size:15px;">{html.escape(weekly_blog_title)}</h3>
                <p style="color:#4338ca;font-size:13px;margin:0 0 8px;">{html.escape(weekly_blog_desc)}</p>
                <a href="{blog_track}" style="color:#4f46e5;font-size:13px;font-weight:bold;text-decoration:none;">Leer artículo completo →</a>
              </div>
              <div style="margin:14px 0;padding:14px;background:#faf5ff;border:1px solid #e9d5ff;border-radius:10px;text-align:center;">
                <h4 style="margin:0 0 4px;color:#581c87;font-size:14px;">💰 ¿Cuánto cobran los programadores en España?</h4>
                <a href="{salarios_track}" style="display:inline-block;background:#7c3aed;color:#fff;padding:8px 18px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:13px;margin-top:6px;">Calcular mi salario →</a>
                &nbsp;
                <a href="{alertas_mercado_track}" style="display:inline-block;background:#f59e0b;color:#1f2937;padding:8px 18px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:13px;margin-top:6px;">Radar de Mercado →</a>
              </div>
              <p style="color:#4b5563;font-size:12px;margin:16px 0 0;text-align:center;line-height:1.5;">
                📢 Invita a 3 compañeros usando tu enlace personal para desbloquear ventajas:<br/>
                <a href="{referral_url}" style="color:#4f46e5;font-weight:bold;">{referral_url}</a>
              </p>
              <img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />
            """
            email_body = render_email_html(
                subject="🔥 Resumen Semanal de Empleo IT",
                body_html=inner_body,
                unsubscribe_url=unsubscribe_link,
                preheader="Las mejores ofertas IT de los últimos 7 días",
            )
            
            # 6.4. Generar asunto dinámico personalizado por tecnología de interés
            specific_techs = [
                k.strip()
                for k in (tech_keywords or '').split(',')
                if k.strip() and k.strip().lower() not in ('todas', 'all', 'cualquiera')
            ]
            if specific_techs:
                primary_tech = specific_techs[0].upper()
                subject_line = f"🔥 [{primary_tech} JOBS] {total_included} nuevas vacantes IT esta semana"
            else:
                subject_line = f"📅 Resumen Semanal: {total_included} Ofertas de Programación e IT"

            delivered = transport.send(
                to_email=email,
                subject=subject_line,
                html_body=email_body,
                unsubscribe_url=unsubscribe_link,
            )

            if delivered:
                try:
                    cur.execute(
                        "INSERT IGNORE INTO email_deliveries (campaign_key, subscriber_email, status) VALUES (%s, %s, 'sent')",
                        (campaign_name, email.strip().lower()),
                    )
                    cur.execute(
                        "UPDATE subscribers SET newsletter_last_sent_at = NOW(), last_sent_at = NOW() WHERE email = %s",
                        (email,),
                    )
                    conn.commit()
                except Exception as db_upd_err:
                    conn.rollback()
                    print(f"  ⚠️ No se pudo actualizar newsletter_last_sent_at para {mask_email(email)}: {db_upd_err}")
                print(f"  ✅ Enviado resumen semanal a: {mask_email(email)}")
                success_count += 1
            else:
                error_count += 1
            
        except Exception as e:
            print(f"  ⚠️ Error enviando resumen semanal a {mask_email(email)}: {e}")
            error_count += 1

    min_sponsor_threshold = max(1, int(len(subscribers) * 0.8)) if subscribers else 1
    if success_count >= min_sponsor_threshold and newsletter_sponsors:
        try:
            sponsor_ids = [sp[0] for sp in newsletter_sponsors if sp and sp[0] is not None]
            if sponsor_ids:
                placeholders = ", ".join(["%s"] * len(sponsor_ids))
                cur.execute(f"UPDATE newsletter_sponsors SET sent_at = NOW() WHERE id IN ({placeholders})", tuple(sponsor_ids))
                conn.commit()
                print(f"💎 Marcados {len(sponsor_ids)} patrocinios de newsletter como enviados.")
        except Exception as sp_upd_err:
            conn.rollback()
            print(f"⚠️ No se pudo marcar sent_at en newsletter_sponsors: {sp_upd_err}")
    elif success_count > 0 and newsletter_sponsors:
        print(f"⚠️ Envío parcial ({success_count}/{len(subscribers)} < {min_sponsor_threshold}); newsletter_sponsors permanece sin marcar sent_at.")

    transport.close()
    cur.close()
    conn.close()
    print(f"🎉 Envío completado: {success_count} enviados, {error_count} fallidos.")
    print("===============================================")

if __name__ == "__main__":
    send_newsletter()
