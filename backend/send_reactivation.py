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

def run_reactivation():
    print("===============================================")
    print("🔄 INICIANDO PROCESO DE REACTIVACIÓN DE SUSCRIPTORES")

    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 1. LEG-014: Baja lógica de suscriptores inactivos (> 45 días sin aperturas),
    # preservando registro de supresión/consentimiento y excluyendo cuentas de pago (is_premium).
    try:
        limit_date_45 = datetime.now() - timedelta(days=45)
        cur.execute("""
            UPDATE subscribers
            SET is_active = FALSE,
                marketing_accepted = FALSE,
                status = 'inactive_sunset'
            WHERE created_at < %s
              AND COALESCE(last_sent_at, created_at) < %s
              AND COALESCE(is_premium, FALSE) = FALSE
              AND COALESCE(is_active, TRUE) = TRUE
              AND (last_activity_at IS NULL OR last_activity_at < %s)
              AND NOT EXISTS (
                  SELECT 1 FROM email_tracking et
                  WHERE LOWER(et.email) = LOWER(subscribers.email)
                    AND et.opened_at > %s
              )
        """, (limit_date_45, limit_date_45, limit_date_45, limit_date_45))
        sunset_count = cur.rowcount
        conn.commit()
        print(f"🧹 Se han marcado {sunset_count} suscriptores inactivos como inactive_sunset (sin actividad > 45 días).")
    except Exception as e:
        print(f"⚠️ Error marcando inactivos: {e}")
        conn.rollback()

    # 2. SELECCIONAR SUSCRIPTORES PARA REACTIVACIÓN (BACK-024: marketing_accepted=TRUE + control reactivation_stage)
    limit_date_30 = datetime.now() - timedelta(days=30)

    try:
        cur.execute("""
            SELECT email, tech_keywords FROM subscribers 
            WHERE (last_sent_at < %s OR (last_sent_at IS NULL AND created_at < %s))
              AND (onboarding_stage IS NULL OR onboarding_stage >= 2)
              AND COALESCE(reactivation_stage, 0) < 2
              AND (reactivation_last_sent_at IS NULL OR reactivation_last_sent_at < %s)
              AND email IS NOT NULL
              AND email NOT LIKE '%%@deleted.local'
              AND is_active = TRUE
              AND confirmed_at IS NOT NULL
              AND COALESCE(marketing_accepted, FALSE) = TRUE
              AND (frequency IS NULL OR frequency != 'once')
              AND (source IS NULL OR source NOT IN ('saved_jobs_reminder', 'streak_reminder'))
              AND NOT EXISTS (
                SELECT 1 FROM email_suppression_list esl
                WHERE esl.email_hash = SHA2(LOWER(TRIM(subscribers.email)), 256)
              )
              AND NOT EXISTS (
                SELECT 1 FROM users u
                WHERE u.id = subscribers.user_id
                  AND u.email_notifications_enabled = FALSE
              )
              AND NOT EXISTS (
                  SELECT 1 FROM email_tracking et
                  WHERE LOWER(et.email) = LOWER(subscribers.email)
                    AND et.opened_at > %s
              )
        """, (limit_date_30, limit_date_30, limit_date_30, limit_date_30))
        pending_reactivation = cur.fetchall()
    except Exception as e:
        print(f"❌ Error consultando suscriptores para reactivación: {e}")
        cur.close()
        conn.close()
        return
    
    if not pending_reactivation:
        print("💤 No hay suscriptores pendientes de reactivación.")
        cur.close()
        conn.close()
        return

    print(f"👥 Se encontraron {len(pending_reactivation)} suscriptores inactivos para reactivar.")

    # 3. Inicializar transporte unificado (Resend + fallback SMTP por micro-lotes)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    try:
        transport.ensure_ready()
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ Error de configuración de correo: {e}")
        cur.close()
        conn.close()
        return

    sent_count = 0
    for (email, tech_keywords) in pending_reactivation:
        try:
            # Obtener 3 ofertas recomendadas recientes para la reactivación
            wildcard_values = {"todas", "all", "cualquiera"}
            tech_keywords_str = tech_keywords or "programacion"
            keywords = [k.strip() for k in tech_keywords_str.split(',') if k.strip() and k.strip().lower() not in wildcard_values]
            
            sql = "SELECT id, title, company, location, salary, category, title_es FROM jobs WHERE is_active = TRUE"
            params = []
            if keywords:
                keyword_conditions = " OR ".join([f"title ILIKE %s" for _ in keywords])
                sql += f" AND ({keyword_conditions})"
                params.extend([f"%{kw}%" for kw in keywords])
            sql += " ORDER BY created_at DESC LIMIT 3"
            
            cur.execute(sql, params)
            jobs = cur.fetchall()
            
            # Construir email
            tech_label = html.escape(tech_keywords_str.replace(',', ', ').title())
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
                    original_link = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=reactivation&utm_medium=email&utm_campaign=reactivation_1&utm_term={urllib.parse.quote(category)}&utm_content={job_id}"
                    job_link = build_track_click_url(BASE_URL, email, "reactivation_email", original_link)
                    jobs_html += f"""
                    <div style="margin-bottom: 12px; padding: 12px; background: #fffbeb; border-left: 4px solid #d97706; border-radius: 4px;">
                        <h4 style="margin: 0 0 4px; color: #78350f; font-size: 14px;">{title_esc}</h4>
                        <p style="margin: 0 0 8px; color: #b45309; font-size: 12px;">🏢 {company_esc} &nbsp;|&nbsp; 📍 {location_esc}{sal_text}</p>
                        <a href="{job_link}" style="color: #d97706; font-size: 12px; font-weight: bold; text-decoration: none;">Ver Oferta →</a>
                    </div>
                    """
            else:
                jobs_html = f"<p style='color: #6b7280; font-size: 13px; text-align: center;'>Visita nuestra web para ver las últimas ofertas del día.</p>"

            explore_link_orig = f"{BASE_URL}?utm_source=reactivation&utm_medium=email&utm_campaign=reactivation_1"
            explore_link = build_track_click_url(BASE_URL, email, "reactivation_email", explore_link_orig)
            open_pixel_url = build_track_open_url(BASE_URL, email, "reactivation_email")
            open_pixel_html = f'<img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url else ""
            
            email_body = f"""
            <html>
            <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
                <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden;">
                    <div style="background: linear-gradient(135deg, #b45309, #d97706); color: white; padding: 30px; text-align: center;">
                        <h1 style="margin: 0; font-size: 22px;">👋 ¿Sigues buscando trabajo en tecnología?</h1>
                        <p style="color: #fef3c7; margin: 8px 0 0;">Tenemos nuevas oportunidades esperándote</p>
                    </div>
                    <div style="padding: 24px; line-height: 1.6;">
                        <p style="font-size: 15px; color: #374151;">Hola,</p>
                        <p style="font-size: 14px; color: #374151;">
                            Hace un tiempo que no visitas <strong>Portal Trabajo IT</strong>. Queremos asegurarnos de que sigues recibiendo valor. Si tu perfil ha cambiado o ya has encontrado empleo, puedes darte de baja en el link del pie.
                        </p>
                        <p style="font-size: 14px; color: #374151;">
                            Si sigues en búsqueda activa, te interesará saber que han entrado nuevas vacantes interesantes para tu perfil (<strong>{tech_label}</strong>):
                        </p>
                        
                        <h3 style="color: #78350f; border-bottom: 1px solid #fef3c7; padding-bottom: 6px; margin-top: 24px;">💼 Ofertas recientes destacadas:</h3>
                        {jobs_html}
                        
                        <div style="margin: 24px 0; text-align: center;">
                            <a href="{explore_link}" style="display: inline-block; background: #d97706; color: white; padding: 10px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px;">
                                Explorar Todas las Ofertas Activas →
                            </a>
                        </div>
                    </div>
                    <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                        <p style="margin: 0 0 4px 0;">
                            {get_legal_footer_identity()}<br>
                            Recibes este aviso porque solicitaste alertas de empleo en portalempleoit.com.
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
            
            delivered = transport.send(
                to_email=email,
                subject="👋 ¿Sigues buscando trabajo IT? Nuevas ofertas disponibles",
                html_body=email_body,
                unsubscribe_url=unsubscribe_link,
            )
            
            if delivered:
                cur.execute("""
                    UPDATE subscribers 
                    SET reactivation_stage = COALESCE(reactivation_stage, 0) + 1,
                        reactivation_last_sent_at = NOW()
                    WHERE email = %s
                """, (email,))
                conn.commit()
                sent_count += 1
                print(f"  ✅ Reactivación enviada a: {mask_email(email)}")
            
        except Exception as e:
            print(f"  ❌ Error enviando a {mask_email(email)}: {e}")
            conn.rollback()

    transport.close()
    cur.close()
    conn.close()
    print(f"🎉 Proceso de reactivación terminado. {sent_count} emails enviados.")

if __name__ == "__main__":
    run_reactivation()
