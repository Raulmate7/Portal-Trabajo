import os
import smtplib
import psycopg2
import html
import hmac
import hashlib
import urllib.parse
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from datetime import datetime
from dotenv import load_dotenv
from logic.privacy import mask_email
from logic.legal import get_legal_footer_identity
from logic.email_transport import EmailTransportClient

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

def build_referral_progress_email(email, count):
    """Construye un email de notificación para progreso de referidos (1 o 2 de 3)."""
    unsubscribe_link = generate_unsubscribe_link(email)
    return f"""
    <html>
    <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden;">
            <div style="background: linear-gradient(135deg, #4f46e5, #6366f1); color: white; padding: 30px; text-align: center;">
                <h1 style="margin: 0; font-size: 22px;">⚡ ¡Has conseguido un nuevo referido!</h1>
                <p style="color: #c7d2fe; margin: 8px 0 0;">Tu red de contactos se está registrando en Portal Trabajo IT</p>
            </div>
            <div style="padding: 24px; line-height: 1.6;">
                <p style="font-size: 15px; color: #374151;">¡Hola!</p>
                <p style="font-size: 14px; color: #374151;">
                    Te escribimos para avisarte de que alguien se ha suscrito a nuestras alertas de empleo usando tu enlace personal de referido.
                </p>
                
                <div style="margin: 30px 0; padding: 20px; background: #f3f4f6; border-radius: 8px; text-align: center;">
                    <span style="font-size: 12px; font-weight: bold; text-transform: uppercase; color: #6b7280; display: block; margin-bottom: 5px;">Tu progreso actual</span>
                    <span style="font-size: 40px; font-weight: 900; color: #4f46e5; display: block;">{count} / 3</span>
                    <span style="font-size: 14px; color: #374151; font-weight: bold; display: block; margin-top: 5px;">amigos registrados</span>
                </div>
                
                <p style="font-size: 14px; color: #374151;">
                    ¡Ya estás más cerca! Recuerda que al llegar a <strong>3 referidos</strong> se os activará el estatus destacado y ventajas premium a todos vosotros de forma totalmente gratuita.
                </p>
                
                <div style="margin: 24px 0; text-align: center;">
                    <a href="{BASE_URL}/referidos" style="display: inline-block; background: #4f46e5; color: white; padding: 10px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px;">
                        Ver mi panel de referidos →
                    </a>
                </div>
            </div>
            <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">
                    {get_legal_footer_identity()}<br>
                    Recibes este aviso porque generaste un enlace de referidos en portalempleoit.com.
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
    </body>
    </html>
    """

def build_referral_success_email(email):
    """Construye un email de felicitación cuando el usuario alcanza el hito de 3 referidos."""
    unsubscribe_link = generate_unsubscribe_link(email)
    return f"""
    <html>
    <body style="font-family: Arial, sans-serif; padding: 20px; color: #333; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden;">
            <div style="background: linear-gradient(135deg, #10b981, #059669); color: white; padding: 30px; text-align: center;">
                <h1 style="margin: 0; font-size: 22px;">🎉 ¡ENHORABUENA! ¡RECOMPENSA DESBLOQUEADA!</h1>
                <p style="color: #a7f3d0; margin: 8px 0 0;">Has alcanzado el objetivo de 3 referidos</p>
            </div>
            <div style="padding: 24px; line-height: 1.6;">
                <p style="font-size: 15px; color: #374151;">¡Hola!</p>
                <p style="font-size: 14px; color: #374151;">
                    ¡Lo has conseguido! Tres amigos se han registrado en nuestro portal utilizando tu enlace de invitación.
                </p>
                
                <div style="margin: 30px 0; padding: 20px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; text-align: center;">
                    <span style="font-size: 12px; font-weight: bold; text-transform: uppercase; color: #059669; display: block; margin-bottom: 5px;">Estatus desbloqueado</span>
                    <span style="font-size: 24px; font-weight: 900; color: #065f46; display: block;">🏆 ACCESO PREMIUM ACTIVADO</span>
                </div>
                
                <p style="font-size: 14px; color: #374151;">
                    A partir de ahora tendrás acceso prioritario a todas las vacantes publicadas en el portal (las verás 24 horas antes) y tu perfil se destacará automáticamente en nuestros procesos.
                </p>
                
                <div style="margin: 24px 0; text-align: center;">
                    <a href="{BASE_URL}" style="display: inline-block; background: #10b981; color: white; padding: 10px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px;">
                        Comenzar a explorar →
                    </a>
                </div>
            </div>
            <div style="background: #f9fafb; padding: 18px 16px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">
                    {get_legal_footer_identity()}<br>
                    Recibes este aviso porque generaste un enlace de referidos en portalempleoit.com.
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
    </body>
    </html>
    """

def run_referral_notifications():
    print("===============================================")
    print("📧 INICIANDO PROCESADO DE NOTIFICACIONES DE REFERIDOS")

    if not os.getenv("RESEND_API_KEY") and (not EMAIL_USER or not EMAIL_PASSWORD):
        print("❌ Error: Ni RESEND_API_KEY ni credenciales SMTP están configurados en .env")
        return

    # 1. Conectar a Base de Datos
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 2. Buscar todas las personas que han referido a alguien
    try:
        cur.execute("""
            SELECT referred_by, COUNT(*) as count 
            FROM subscribers 
            WHERE referred_by IS NOT NULL AND referred_by != ''
              AND is_active = TRUE
              AND confirmed_at IS NOT NULL
              AND email NOT LIKE '%@deleted.local'
            GROUP BY referred_by
        """)
        referrals = cur.fetchall()
    except Exception as e:
        print(f"❌ Error al consultar referidos: {e}")
        conn.close()
        return

    if not referrals:
        print("💤 No hay referidos registrados en el sistema.")
        print("===============================================")
        conn.close()
        return

    # 3. Inicializar transporte unificado (Resend + fallback SMTP por micro-lotes)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    transport_active = False
    try:
        transport.ensure_ready()
        transport_active = True
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ Error de configuración de correo (se sincronizarán contadores pero se omitirán envíos): {e}")

    emails_sent = 0

    for (referrer_email, actual_count) in referrals:
        notified_count = 0
        try:
            cur.execute("""
                SELECT referrals_notified_count 
                FROM subscribers 
                WHERE LOWER(email) = LOWER(%s)
                  AND email NOT LIKE '%@deleted.local'
                  AND is_active = TRUE
                  AND confirmed_at IS NOT NULL
                  AND NOT EXISTS (
                    SELECT 1 FROM email_suppression_list esl
                    WHERE esl.email_hash = SHA2(LOWER(TRIM(subscribers.email)), 256)
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM users u
                    WHERE u.id = subscribers.user_id
                      AND u.email_notifications_enabled = FALSE
                  )
            """, (referrer_email,))
            row = cur.fetchone()
            if not row:
                # Fail-closed RGPD: nunca saltar filtros si no coincide o falta fila
                continue
            notified_count = int(row[0] or 0)
        except Exception as err:
            print(f"  ⚠️ Error verificando elegibilidad RGPD de {mask_email(referrer_email)}: {err}")
            conn.rollback()
            continue

        # Mantener referrals_count sincronizado aunque ya alcanzara el hito 3 (BACK-023)
        capped_count = min(int(actual_count), 3)
        if notified_count >= 3:
            try:
                cur.execute(
                    "UPDATE subscribers SET referrals_count = %s WHERE LOWER(email) = LOWER(%s)",
                    (int(actual_count), referrer_email),
                )
                conn.commit()
            except Exception:
                conn.rollback()
            continue

        if capped_count > notified_count:
            print(f"⚡ Referente: {mask_email(referrer_email)} tiene {actual_count} referidos (antes notificado: {notified_count})")
            
            if transport_active:
                sent_ok = False
                try:
                    unsubscribe_link = generate_unsubscribe_link(referrer_email)
                    if capped_count >= 3 and notified_count < 3:
                        subject = "🎉 ¡Objetivo de referidos conseguido! Acceso Premium Activado"
                        html_body = build_referral_success_email(referrer_email)
                    else:
                        subject = f"⚡ ¡Nuevo referido conseguido! ({capped_count}/3)"
                        html_body = build_referral_progress_email(referrer_email, capped_count)

                    sent_ok = transport.send(
                        to_email=referrer_email,
                        subject=subject,
                        html_body=html_body,
                        unsubscribe_url=unsubscribe_link,
                    )
                    if sent_ok:
                        emails_sent += 1
                        print(f"  ✉️ Email de referido enviado a {mask_email(referrer_email)}")
                except Exception as send_err:
                    print(f"  ❌ Error al enviar email: {send_err}")

                if sent_ok:
                    try:
                        if capped_count >= 3:
                            cur.execute("""
                                UPDATE subscribers
                                SET referrals_count = %s,
                                    referrals_notified_count = 3,
                                    is_premium = TRUE
                                WHERE LOWER(email) = LOWER(%s)
                            """, (int(actual_count), referrer_email))
                        else:
                            cur.execute("""
                                UPDATE subscribers
                                SET referrals_count = %s,
                                    referrals_notified_count = %s
                                WHERE LOWER(email) = LOWER(%s)
                            """, (int(actual_count), capped_count, referrer_email))
                        conn.commit()
                    except Exception as upd_err:
                        conn.rollback()
                        print(f"  ⚠️ Error actualizando referrals_count/notified en BD: {upd_err}")

    transport.close()
        
    cur.close()
    conn.close()
    print(f"🎉 Notificaciones procesadas. {emails_sent} correos enviados.")
    print("===============================================")

if __name__ == "__main__":
    run_referral_notifications()
