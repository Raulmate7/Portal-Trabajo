import os
import smtplib
import psycopg2
import html
import hmac
import hashlib
import urllib.parse
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import build_unsubscribe_headers, get_legal_footer_identity
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url, build_track_open_url

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
EMAIL_USER = os.getenv("EMAIL_USER")
EMAIL_PASSWORD = os.getenv("EMAIL_PASSWORD")

def generate_unsubscribe_link(email: str) -> str:
    secret = os.getenv("UNSUBSCRIBE_SECRET") or os.getenv("CRON_SECRET")
    if not secret:
        raise ValueError("❌ Error crítico: Ni UNSUBSCRIBE_SECRET ni CRON_SECRET están definidos en el entorno.")
    token = hmac.new(secret.encode(), email.strip().lower().encode(), hashlib.sha256).hexdigest()
    return f"{BASE_URL}/api/unsubscribe?email={urllib.parse.quote(email.strip().lower())}&token={token}"

def get_custom_udemy_link(tech_keywords):
    base_udemy = "https://trk.udemy.com/9VMAEj"
    if not tech_keywords:
        return f"{base_udemy}?subid=onboarding_general"
    
    techs = tech_keywords.lower()
    if any(k in techs for k in ['react', 'frontend', 'javascript', 'typescript', 'next', 'vue', 'angular']):
        return f"{base_udemy}?subid=onboarding_react&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Freact-the-complete-guide-incl-redux%2F"
    elif any(k in techs for k in ['python', 'data', 'machine', 'learning', 'ai', 'sql']):
        return f"{base_udemy}?subid=onboarding_python&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fcomplete-python-bootcamp%2F"
    elif any(k in techs for k in ['java', 'spring', 'csharp', 'php', 'backend', 'node']):
        return f"{base_udemy}?subid=onboarding_backend&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fthe-complete-web-development-bootcamp%2F"
    elif any(k in techs for k in ['cloud', 'devops', 'aws', 'docker', 'kubernetes']):
        return f"{base_udemy}?subid=onboarding_devops&redirect=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fdecodingdevops%2F"
    
    return f"{base_udemy}?subid=onboarding_general"

def get_onboarding_jobs(cur, tech_keywords):
    """Obtiene hasta 3 ofertas recientes que coincidan con las tecnologías del suscriptor."""
    params = []
    sql = "SELECT id, title, company, location, salary, category, title_es FROM jobs WHERE is_active = TRUE"
    
    if tech_keywords and tech_keywords.strip():
        wildcard_values = {"todas", "all", "cualquiera"}
        keywords = [k.strip() for k in tech_keywords.split(',') if k.strip() and k.strip().lower() not in wildcard_values]
        if keywords:
            keyword_conditions = " OR ".join(["title ILIKE %s" for _ in keywords])
            sql += f" AND ({keyword_conditions})"
            params.extend([f"%{kw}%" for kw in keywords])
            
    sql += " ORDER BY created_at DESC LIMIT 3"
    
    cur.execute(sql, params)
    return cur.fetchall()

def build_welcome_email(email, tech_keywords, jobs):
    """Construye el primer email de bienvenida con ofertas recomendadas."""
    tech_label = html.escape(tech_keywords.replace(',', ', ').title() if tech_keywords else "Tecnología general")
    unsubscribe_link = generate_unsubscribe_link(email)
    jobs_html = ""
    
    if jobs:
        for job in jobs:
            job_id, title, company, location, salary, category, title_es = job
            category = category or 'Otros'
            display_title = title_es or title
            title_esc = html.escape(str(display_title or ''))
            company_esc = html.escape(str(company or ''))
            location_esc = html.escape(str(location or ''))
            sal_text = f" | 💰 {html.escape(str(salary))}" if salary and salary not in ("Consultar", "") else ""
            original_link = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_1&utm_term={urllib.parse.quote(category)}&utm_content={job_id}"
            job_link = build_track_click_url(BASE_URL, email, "welcome_email_1", original_link)
            jobs_html += f"""
            <div style="margin-bottom: 12px; padding: 12px; background: #f8faff; border-left: 4px solid #4f46e5; border-radius: 4px;">
                <h4 style="margin: 0 0 4px; color: #312e81; font-size: 14px;">{title_esc}</h4>
                <p style="margin: 0 0 8px; color: #6b7280; font-size: 12px;">🏢 {company_esc} &nbsp;|&nbsp; 📍 {location_esc}{sal_text}</p>
                <a href="{job_link}" style="color: #4f46e5; font-size: 12px; font-weight: bold; text-decoration: none;">Ver Oferta →</a>
            </div>
            """
    else:
        jobs_html = f"<p style='color: #6b7280; font-size: 13px; text-align: center;'>Visita nuestra web para ver las últimas ofertas del día.</p>"

    original_explore_link = f"{BASE_URL}?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_1"
    explore_link = build_track_click_url(BASE_URL, email, "welcome_email_1", original_explore_link)
    original_referidos_link = f"{BASE_URL}/referidos?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_1"
    referidos_link = build_track_click_url(BASE_URL, email, "welcome_email_1", original_referidos_link)
    open_pixel_url = build_track_open_url(BASE_URL, email, "welcome_email_1")
    open_pixel_html = f'<img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url else ""

    return f"""
    <html>
    <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden;">
            <div style="background: linear-gradient(135deg, #312e81, #4f46e5); color: white; padding: 30px; text-align: center;">
                <h1 style="margin: 0; font-size: 22px;">👋 ¡Te damos la bienvenida a Portal Trabajo IT!</h1>
                <p style="color: #c7d2fe; margin: 8px 0 0;">Tu carrera profesional en tecnología empieza aquí</p>
            </div>
            <div style="padding: 24px; line-height: 1.6;">
                <p style="font-size: 15px; color: #374151;">Hola,</p>
                <p style="font-size: 14px; color: #374151;">
                    Gracias por suscribirte a nuestras alertas de empleo tecnológico. Hemos configurado tu perfil con interés en: <strong>{tech_label}</strong>.
                </p>
                
                <h3 style="color: #1e1b4b; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin-top: 24px;">💼 Ofertas iniciales recomendadas para ti:</h3>
                {jobs_html}
                
                <div style="margin: 24px 0; text-align: center;">
                    <a href="{explore_link}" style="display: inline-block; background: #4f46e5; color: white; padding: 10px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px;">
                        Explorar Todas las Ofertas →
                    </a>
                </div>
                
                <p style="font-size: 13px; color: #6b7280; margin-top: 30px;">
                    En los próximos días te enviaremos una guía para comprobar salarios IT reales en España. Si tienes dudas, puedes responder directamente a este correo.
                    <br/><br/>
                    👥 <strong>¿Quieres ventajas premium gratis?</strong> Invita a tus amigos usando tu enlace personalizado en nuestro <a href="{referidos_link}" style="color: #4f46e5; font-weight: bold; text-decoration: none;">Programa de Referidos</a>.
                </p>
            </div>
            <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">
                    {get_legal_footer_identity()}<br>
                    Recibes este aviso informativo porque te suscribiste a las alertas de empleo en portalempleoit.com.
                </p>
                <p style="margin: 0;">
                    <a href="{BASE_URL}" style="color: #6366f1; text-decoration: none;">portalempleoit.com</a> · 
                    <a href="{BASE_URL}/privacy" style="color: #6b7280; text-decoration: underline;">Política de Privacidad</a> · 
                    <a href="{unsubscribe_link}" style="color: #ef4444; text-decoration: underline; font-weight: bold;">Darme de baja en 1 clic</a>
                </p>
                <p style="margin: 4px 0 0 0; color: #d1d5db; font-size: 9px;">
                    Derechos de protección de datos: contacto@portalempleoit.com
                </p>
            </div>
        </div>
        {open_pixel_html}
    </body>
    </html>
    """

def build_resources_email(email, tech_keywords, include_marketing: bool = False):
    """Construye el segundo email de onboarding con recursos de calculadora salarial y CV."""
    BOOTCAMP_LINK = get_custom_udemy_link(tech_keywords)
    CV_LINK = f"{BASE_URL}/recursos?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_2"
    unsubscribe_link = generate_unsubscribe_link(email)
    
    bootcamp_track = build_track_click_url(BASE_URL, email, "welcome_email_2", BOOTCAMP_LINK)
    cv_track = build_track_click_url(BASE_URL, email, "welcome_email_2", CV_LINK)

    original_salarios_link = f"{BASE_URL}/salarios?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_2"
    salarios_track = build_track_click_url(BASE_URL, email, "welcome_email_2", original_salarios_link)
    original_referidos_link = f"{BASE_URL}/referidos?utm_source=onboarding&utm_medium=email&utm_campaign=welcome_2"
    referidos_track = build_track_click_url(BASE_URL, email, "welcome_email_2", original_referidos_link)
    open_pixel_url_2 = build_track_open_url(BASE_URL, email, "welcome_email_2")
    open_pixel_html_2 = f'<img src="{open_pixel_url_2}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url_2 else ""

    affiliate_html = ""
    if include_marketing:
        affiliate_html = f"""
                <h3 style="color: #1e1b4b; margin-top: 24px; font-size: 16px;">🚀 Recursos formativos recomendados (Patrocinado)</h3>
                <p style="font-size: 13.5px; color: #4b5563; margin-top: 0;">
                    Si quieres reforzar tu stack técnico con cursos prácticos orientados a las demandas actuales del mercado:
                </p>
                <div style="text-align: center; margin: 16px 0;">
                    <a href="{bootcamp_track}" style="display: inline-block; background: #f59e0b; color: #1f2937; padding: 8px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                        Ver Cursos Recomendados →
                    </a>
                </div>
        """
    
    return f"""
    <html>
    <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden;">
            <div style="background: linear-gradient(135deg, #312e81, #7c3aed); color: white; padding: 30px; text-align: center;">
                <h1 style="margin: 0; font-size: 22px;">💰 ¿Cuánto se cobra en el sector IT?</h1>
                <p style="color: #ddd6fe; margin: 8px 0 0;">Descubre salarios reales de programadores en España</p>
            </div>
            <div style="padding: 24px; line-height: 1.6;">
                <p style="font-size: 15px; color: #374151;">Hola de nuevo 👋,</p>
                <p style="font-size: 14px; color: #374151;">
                    Queremos ayudarte a tomar mejores decisiones en tu carrera. Uno de los mayores problemas es saber si un salario está acorde al mercado o si estás pidiendo lo adecuado en las entrevistas.
                </p>
                
                <h3 style="color: #1e1b4b; margin-top: 24px; font-size: 16px;">📊 Calculadora de Salarios</h3>
                <p style="font-size: 13.5px; color: #4b5563; margin-top: 0;">
                    Hemos procesado los datos de miles de ofertas publicadas para crear nuestra calculadora de salarios. Puedes consultar el sueldo medio por tecnología y ciudad (Madrid, Barcelona, Valencia, Remoto...).
                </p>
                <div style="text-align: center; margin: 16px 0;">
                    <a href="{salarios_track}" style="display: inline-block; background: #7c3aed; color: white; padding: 8px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                        Calcular mi salario →
                    </a>
                </div>
                
                <h3 style="color: #1e1b4b; margin-top: 24px; font-size: 16px;">📄 Optimiza tu CV contra filtros ATS</h3>
                <p style="font-size: 13.5px; color: #4b5563; margin-top: 0;">
                    La mayoría de empresas tecnológicas filtran los currículums automáticamente con softwares ATS antes de que los lea un humano. Usa plantillas profesionales que pasen estos filtros para no quedar descartado al inicio.
                </p>
                <div style="text-align: center; margin: 16px 0;">
                    <a href="{cv_track}" style="display: inline-block; background: #10b981; color: white; padding: 8px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                        Ver Plantillas ATS →
                    </a>
                </div>

                {affiliate_html}

                <h3 style="color: #1e1b4b; margin-top: 24px; font-size: 16px;">👥 Programa de Referidos IT</h3>
                <p style="font-size: 13.5px; color: #4b5563; margin-top: 0;">
                    ¿Te gusta nuestro portal? ¡Compártelo con tus compañeros! Si traes a <strong>3 referidos</strong>, todos obtendréis ventajas premium gratis y visibilidad destacada en el portal.
                </p>
                <div style="text-align: center; margin: 16px 0;">
                    <a href="{referidos_track}" style="display: inline-block; background: #6366f1; color: white; padding: 8px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                        Obtener mi enlace de referido →
                    </a>
                </div>
            </div>
            <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">
                    {get_legal_footer_identity()}<br>
                    Recibes este aviso informativo porque te suscribiste a las alertas de empleo en portalempleoit.com.
                </p>
                <p style="margin: 0;">
                    <a href="{BASE_URL}" style="color: #6366f1; text-decoration: none;">portalempleoit.com</a> · 
                    <a href="{BASE_URL}/privacy" style="color: #6b7280; text-decoration: underline;">Política de Privacidad</a> · 
                    <a href="{unsubscribe_link}" style="color: #ef4444; text-decoration: underline; font-weight: bold;">Darme de baja en 1 clic</a>
                </p>
                <p style="margin: 4px 0 0 0; color: #d1d5db; font-size: 9px;">
                    Derechos de protección de datos: contacto@portalempleoit.com
                </p>
            </div>
        </div>
        {open_pixel_html_2}
    </body>
    </html>
    """

def run_onboarding():
    print("===============================================")
    print("📧 INICIANDO PROCESADO DE ONBOARDING AUTOMÁTICO")

    # 1. Conectar a Base de Datos
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 2. Obtener usuarios en onboarding_stage < 2 (excluyendo avisos únicos y flujos puntuales, BACK-024)
    cur.execute("""
        SELECT email, tech_keywords, onboarding_stage, onboarding_last_sent_at, COALESCE(marketing_accepted, FALSE)
        FROM subscribers
        WHERE (onboarding_stage < 2 OR onboarding_stage IS NULL)
          AND email IS NOT NULL
          AND email NOT LIKE '%@deleted.local'
          AND is_active = TRUE
          AND confirmed_at IS NOT NULL
          AND (frequency IS NULL OR frequency != 'once')
          AND (source IS NULL OR source NOT IN ('saved_jobs_reminder', 'streak_reminder'))
          AND (tech_keywords IS NULL OR (
              tech_keywords NOT LIKE 'origen:saved_jobs_reminder%%'
              AND tech_keywords NOT LIKE 'origen:streak_reminder%%'
          ))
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
        print("💤 No hay suscriptores pendientes de onboarding.")
        print("===============================================")
        conn.close()
        return

    # 3. Inicializar transporte unificado (Resend + fallback SMTP por micro-lotes)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    try:
        transport.ensure_ready()
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ Error de configuración de correo: {e}")
        conn.close()
        return

    welcome_sent = 0
    resources_sent = 0

    for (email, tech_keywords, stage, last_sent, include_marketing) in subscribers:
        # Inicializar stage si es None
        current_stage = stage if stage is not None else 0
        
        try:
            # EMAIL 1: Inmediato (stage = 0)
            if current_stage == 0:
                print(f"💌 Enviando Email 1 (Bienvenida) a: {mask_email(email)}...")
                jobs = get_onboarding_jobs(cur, tech_keywords)
                html_body = build_welcome_email(email, tech_keywords, jobs)
                unsubscribe_link = generate_unsubscribe_link(email)
                delivered = transport.send(
                    to_email=email,
                    subject="¡Te damos la bienvenida a Portal Trabajo IT! 🚀",
                    html_body=html_body,
                    unsubscribe_url=unsubscribe_link,
                )
                if delivered:
                    cur.execute("""
                        UPDATE subscribers
                        SET onboarding_stage = 1, onboarding_last_sent_at = %s
                        WHERE email = %s
                    """, (datetime.now(), email))
                    conn.commit()
                    welcome_sent += 1
                    print(f"  ✅ Completado Email 1 para {mask_email(email)}")

            # EMAIL 2: A los 4 días (stage = 1)
            elif current_stage == 1:
                time_diff = datetime.now() - last_sent if last_sent else timedelta(days=5)
                if time_diff >= timedelta(days=4):
                    print(f"💌 Enviando Email 2 (Recursos y Salarios) a: {mask_email(email)}...")
                    html_body = build_resources_email(email, tech_keywords, include_marketing=bool(include_marketing))
                    unsubscribe_link = generate_unsubscribe_link(email)
                    delivered = transport.send(
                        to_email=email,
                        subject="💰 Recursos recomendados y calculadora de salarios en Portal Trabajo IT",
                        html_body=html_body,
                        unsubscribe_url=unsubscribe_link,
                    )
                    if delivered:
                        cur.execute("""
                            UPDATE subscribers
                            SET onboarding_stage = 2, onboarding_last_sent_at = %s
                            WHERE email = %s
                        """, (datetime.now(), email))
                        conn.commit()
                        resources_sent += 1
                        print(f"  ✅ Completado Email 2 (Fin Onboarding) para {mask_email(email)}")
                else:
                    print(f"  ⏭️ {mask_email(email)} en etapa 1, pero aún no han pasado 4 días (pasaron {time_diff.days} días).")

        except Exception as e:
            conn.rollback()
            print(f"❌ Error procesando onboarding de {mask_email(email)}: {e}")

    transport.close()
    cur.close()
    conn.close()
    print(f"🎉 Onboarding terminado: {welcome_sent} bienvenidos, {resources_sent} recursos de salarios.")
    print("===============================================")

if __name__ == "__main__":
    run_onboarding()
