import os
import smtplib
import psycopg2
import html as html_escape
import hashlib
import hmac
import urllib.parse
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from datetime import datetime
from dotenv import load_dotenv
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import get_legal_footer_identity
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url, build_track_open_url

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
EMAIL_USER = os.getenv("EMAIL_USER")
EMAIL_PASSWORD = os.getenv("EMAIL_PASSWORD")
UNSUBSCRIBE_SECRET = os.getenv("UNSUBSCRIBE_SECRET") or os.getenv("CRON_SECRET") or ""


def generate_unsubscribe_link(email: str) -> str:
    """Genera enlace de cancelación firmado con HMAC."""
    secret = UNSUBSCRIBE_SECRET or os.getenv("UNSUBSCRIBE_SECRET") or os.getenv("CRON_SECRET")
    if not secret:
        raise ValueError("❌ Error crítico: Ni UNSUBSCRIBE_SECRET ni CRON_SECRET están definidos en el entorno.")
    clean_email = email.strip().lower()
    token = hmac.new(secret.encode(), clean_email.encode(), hashlib.sha256).hexdigest()
    return f"{BASE_URL}/api/unsubscribe?email={urllib.parse.quote(clean_email)}&token={token}"


def build_alert_email(email, job):
    """Construye el HTML para la alerta urgente de oferta destacada sanitizando variables."""
    job_id, title, company, location, salary, category, title_es = job
    display_title = title_es or title
    safe_title = html_escape.escape(str(display_title or ''))
    safe_company = html_escape.escape(str(company or ''))
    safe_location = html_escape.escape(str(location or ''))
    category = category or 'Otros'
    original_job_link = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=featured_alert&utm_medium=email&utm_campaign=instant_alert_{job_id}&utm_term={urllib.parse.quote(category)}&utm_content={job_id}"
    campaign_id = f"instant_alert_{job_id}"
    job_link = build_track_click_url(BASE_URL, email, campaign_id, original_job_link)
    open_pixel_url = build_track_open_url(BASE_URL, email, campaign_id)
    
    safe_salary = html_escape.escape(str(salary)) if salary and salary not in ("Consultar", "") else ""
    salary_html = f"<p style='margin: 0 0 10px; color: #b45309; font-size: 14px;'>💰 <b>Salario:</b> {safe_salary}</p>" if safe_salary else ""
    unsubscribe_link = generate_unsubscribe_link(email)
    
    return f"""
    <html>
    <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 2px solid #fbbf24; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
            <div style="background: linear-gradient(135deg, #78350f, #92400e); color: white; padding: 24px; text-align: center;">
                <span style="font-size: 24px;">🚨</span>
                <h1 style="margin: 6px 0 0; font-size: 20px; text-transform: uppercase; letter-spacing: 1px;">Alerta de Oferta Destacada</h1>
                <p style="color: #fef3c7; margin: 4px 0 0; font-size: 12px;">Esta oferta se ajusta a tus preferencias y tiene prioridad de inscripción</p>
            </div>
            <div style="padding: 24px; line-height: 1.6;">
                <p style="font-size: 15px; color: #374151; margin-top: 0;">Hola 👋,</p>
                <p style="font-size: 14px; color: #374151;">
                    Una de nuestras empresas colaboradoras acaba de publicar una vacante de alta relevancia que coincide con tu perfil tecnológico:
                </p>
                
                <div style="margin: 20px 0; padding: 20px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; border-left: 5px solid #f59e0b;">
                    <h3 style="margin: 0 0 6px; color: #78350f; font-size: 16px; font-weight: bold;">{safe_title}</h3>
                    <p style="margin: 0 0 6px; color: #4b5563; font-size: 14px;">🏢 <b>Empresa:</b> {safe_company}</p>
                    <p style="margin: 0 0 6px; color: #4b5563; font-size: 14px;">📍 <b>Ubicación:</b> {safe_location}</p>
                    {salary_html}
                    
                    <div style="margin-top: 16px;">
                        <a href="{job_link}" style="display: inline-block; background: #d97706; color: white; padding: 8px 18px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                            Ver Detalles y Postularme →
                        </a>
                    </div>
                </div>
                
                <p style="font-size: 13.5px; color: #4b5563;">
                    Te recomendamos revisar los requisitos e inscribirte lo antes posible, ya que estas posiciones suelen recibir un gran volumen de candidatos rápidamente.
                </p>
            </div>
            <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">
                    {get_legal_footer_identity()}<br>
                    Recibes este aviso porque solicitaste alertas de empleo destacadas en portalempleoit.com.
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
        <img src="{open_pixel_url}" width="1" height="1" style="display:none;" />
    </body>
    </html>
    """

def send_instant_featured_alerts():
    print("===============================================")
    print("🚨 INICIANDO ENVÍO DE ALERTAS DESTACADAS INSTANTÁNEAS")

    # 1. Conectar a la base de datos
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 2. Buscar ofertas destacadas activas, no expiradas y no alertadas (BACK-021 / BACK-022)
    cur.execute("""
        SELECT id, title, company, location, salary, category, title_es 
        FROM jobs 
        WHERE is_active = TRUE AND is_featured = TRUE
          AND (featured_expires_at IS NULL OR featured_expires_at > NOW())
          AND last_instant_alert_sent_at IS NULL
        ORDER BY created_at DESC
    """)
    featured_jobs = cur.fetchall()

    if not featured_jobs:
        print("💤 No hay ofertas destacadas pendientes de alerta.")
        print("===============================================")
        cur.close()
        conn.close()
        return

    print(f"⭐ Encontradas {len(featured_jobs)} ofertas destacadas nuevas.")

    # 3. Obtener todos los suscriptores activos y confirmados (excluyendo bajas, supresión y avisos únicos)
    cur.execute("""
        SELECT email, tech_keywords 
        FROM subscribers 
        WHERE email IS NOT NULL 
          AND email NOT LIKE '%@deleted.local'
          AND is_active = TRUE
          AND confirmed_at IS NOT NULL
          AND COALESCE(marketing_accepted, FALSE) = TRUE
          AND (frequency IS NULL OR frequency != 'once')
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
        print("⚠️ No hay suscriptores en la base de datos.")
        print("===============================================")
        cur.close()
        conn.close()
        return

    # 4. Inicializar transporte unificado (Resend + fallback SMTP por micro-lotes)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    try:
        transport.ensure_ready()
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ Error de configuración de correo: {e}")
        cur.close()
        conn.close()
        return

    alerts_sent_total = 0

    for job in featured_jobs:
        job_id, title, company, location, salary, category, title_es = job
        display_title = title_es or title
        title_lower = f"{title or ''} {title_es or ''}".lower()
        
        # Encontrar suscriptores con keywords coincidentes
        matching_emails = []
        for email, tech_keywords in subscribers:
            wildcard_values = {"todas", "all", "cualquiera"}
            if tech_keywords and tech_keywords.strip():
                keywords = [k.strip().lower() for k in tech_keywords.split(',') if k.strip() and k.strip().lower() not in wildcard_values]
                if not keywords or any(kw in title_lower for kw in keywords):
                    matching_emails.append(email)
            else:
                # Si el suscriptor no tiene preferencias, lo incluimos en ofertas de alta relevancia
                matching_emails.append(email)

        if not matching_emails:
            print(f"ℹ️ Ningún suscriptor coincide con la oferta: '{display_title}' — Marcando como enviada igualmente.")
            cur.execute("UPDATE jobs SET last_instant_alert_sent_at = %s WHERE id = %s", (datetime.now(), job_id))
            conn.commit()
            continue

        # Excluir suscriptores ya notificados por este job_id (idempotencia BACK-021)
        cur.execute(
            """
            SELECT LOWER(subscriber_email)
            FROM subscriber_job_notifications
            WHERE job_id = %s AND channel = 'email_instant'
            """,
            (str(job_id),),
        )
        already_notified = {row[0] for row in (cur.fetchall() or []) if row and row[0]}
        pending_emails = [em for em in matching_emails if em.strip().lower() not in already_notified]

        if not pending_emails:
            print(f"ℹ️ Todos los suscriptores compatibles ya habían recibido alerta para {job_id}.")
            cur.execute("UPDATE jobs SET last_instant_alert_sent_at = %s WHERE id = %s", (datetime.now(), job_id))
            conn.commit()
            continue

        print(f"📣 Enviando alerta de '{display_title}' en '{company}' a {len(pending_emails)} suscriptores...")

        job_sent_count = 0
        for email in pending_emails:
            try:
                html_body = build_alert_email(email, job)
                unsubscribe_link = generate_unsubscribe_link(email)
                subject = f"🚨 ALERTA URGENTE: Oferta destacada de {display_title} en {company}"
                delivered = transport.send(
                    to_email=email,
                    subject=subject,
                    html_body=html_body,
                    unsubscribe_url=unsubscribe_link,
                )
                if delivered:
                    cur.execute(
                        """
                        INSERT IGNORE INTO subscriber_job_notifications (subscriber_email, job_id, channel)
                        VALUES (%s, %s, 'email_instant')
                        """,
                        (email.strip().lower(), str(job_id)),
                    )
                    conn.commit()
                    alerts_sent_total += 1
                    job_sent_count += 1
                
            except Exception as e:
                conn.rollback()
                print(f"  ⚠️ Error enviando alerta a {mask_email(email)} para la oferta {job_id}: {e}")

        # Actualizar timestamp en la oferta destacada solo si al menos un correo salió bien o ya estaban notificados
        if job_sent_count > 0:
            cur.execute("UPDATE jobs SET last_instant_alert_sent_at = %s WHERE id = %s", (datetime.now(), job_id))
            conn.commit()
            print(f"💾 BD actualizada. Oferta {job_id} marcada como alertada ({job_sent_count} envíos).")
        else:
            print(f"⚠️ Ningún correo pudo enviarse para la oferta {job_id}; no se marca como alertada para reintentar.")

    transport.close()
    cur.close()
    conn.close()
    print(f"🎉 Envío de alertas finalizado. Total enviadas: {alerts_sent_total}")
    print("===============================================")

if __name__ == "__main__":
    send_instant_featured_alerts()
