"""
send_streak_reminder.py — Envía emails de "¡Casi pierdes tu racha!" a usuarios
que llevan 20+ horas sin visitar el portal y tienen email capturado via UserStreak.

Se ejecuta desde run_all.py como paso final del cron.
Los datos de racha están en el cliente (localStorage), por lo que este script
trabaja con la tabla de suscriptores que han activado el recordatorio de racha
(source = 'streak_reminder') y los emails que no han visitado hoy.

NOTA: Este script registra el último envío en la tabla `streak_reminders` para
no enviar duplicados y respetar la frecuencia de 1 aviso por racha activa.
"""

import os
import hmac
import hashlib
import urllib.parse
import smtplib
import psycopg2
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.privacy import mask_email
from logic.email_renderer import render_email_html
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url, build_track_open_url

load_dotenv()

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "") or os.getenv("EMAIL_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "") or os.getenv("EMAIL_PASSWORD", "")
FROM_EMAIL = os.getenv("FROM_EMAIL", SMTP_USER)
BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")


def generate_unsubscribe_link(email: str) -> str:
    secret = os.getenv("UNSUBSCRIBE_SECRET") or os.getenv("CRON_SECRET")
    if not secret:
        raise ValueError("❌ Error crítico: Ni UNSUBSCRIBE_SECRET ni CRON_SECRET están definidos en el entorno.")
    clean_email = email.strip().lower()
    token = hmac.new(secret.encode(), clean_email.encode(), hashlib.sha256).hexdigest()
    return f"{BASE_URL}/api/unsubscribe?email={urllib.parse.quote(clean_email)}&token={token}"

HTML_TEMPLATE = """
      <div style="text-align:center;margin-bottom:20px;">
        <div style="font-size:44px;margin-bottom:8px;">🔥</div>
        <h2 style="margin:0;color:#92400e;font-size:20px;font-weight:900;">¡Tu racha está en peligro!</h2>
      </div>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px;">
        Hola 👋,
      </p>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px;">
        Llevas varios días seguidos visitando nuestro portal de empleo IT. 
        <strong style="color:#d97706;">¡Eso es impresionante!</strong> Pero si no pasas hoy,
        perderás tu racha y tendrás que empezar desde cero.
      </p>

      <div style="background:linear-gradient(135deg,#fefce8,#fef3c7);border:1px solid #fcd34d;border-radius:14px;padding:18px 20px;margin-bottom:24px;text-align:center;">
        <p style="margin:0 0 4px;font-size:13px;color:#92400e;font-weight:700;text-transform:uppercase;letter-spacing:.5px;">⏰ Te queda poco tiempo</p>
        <p style="margin:0;color:#78350f;font-size:14px;line-height:1.5;">
          Entra ahora para conservar tu racha y seguir desbloqueando premios exclusivos.
        </p>
      </div>

      <p style="font-size:13px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;margin:0 0 12px;">Premios por racha:</p>
      <div style="margin-bottom:24px;">
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:10px 14px;margin-bottom:8px;">
          <a href="{salarios_track_url}" style="font-size:13px;color:#065f46;font-weight:600;text-decoration:none;">🎁 3 días → Guía Salarial IT 2026 gratis (abrir) →</a>
        </div>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:10px 14px;margin-bottom:8px;">
          <span style="font-size:13px;color:#1e40af;font-weight:600;">🏆 7 días → Acceso a tendencias del mercado IT</span>
        </div>
        <div style="background:#f5f3ff;border:1px solid #c4b5fd;border-radius:10px;padding:10px 14px;">
          <span style="font-size:13px;color:#5b21b6;font-weight:600;">💎 30 días → Badge Premium de candidato experto</span>
        </div>
      </div>

      <div style="text-align:center;margin-bottom:12px;">
        <a href="{streak_track_url}" style="display:inline-block;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;font-weight:900;font-size:15px;padding:14px 32px;border-radius:14px;text-decoration:none;">
          🔥 ¡Mantén mi racha ahora!
        </a>
      </div>
      {open_pixel_html}
"""


def get_streak_reminder_subscribers(conn):
    """Obtiene suscriptores que activaron el recordatorio de racha, no han visitado hoy y <3 avisos seguidos (M07-038)."""
    try:
        cur = conn.cursor()
        cur.execute("""
            SELECT s.email
            FROM subscribers s
            WHERE (s.streak_reminder_enabled = TRUE OR s.source = 'streak_reminder' OR s.tech_keywords LIKE 'origen:streak_reminder%')
              AND s.email NOT LIKE '%@deleted.local'
              AND s.is_active = TRUE
              AND s.confirmed_at IS NOT NULL
              AND (s.last_activity_at IS NULL OR s.last_activity_at < DATE_SUB(NOW(), INTERVAL 20 HOUR))
              AND NOT EXISTS (
                SELECT 1 FROM email_suppression_list esl
                WHERE esl.email_hash = SHA2(LOWER(TRIM(s.email)), 256)
              )
              AND NOT EXISTS (
                SELECT 1 FROM users u
                WHERE u.id = s.user_id
                  AND u.email_notifications_enabled = FALSE
              )
              AND s.email NOT IN (
                SELECT sr.email FROM streak_reminders sr
                WHERE DATE(sr.sent_at) = CURRENT_DATE() OR sr.date_sent = CURRENT_DATE()
              )
              AND (
                SELECT COUNT(*) FROM streak_reminders sr2
                WHERE LOWER(TRIM(sr2.email)) = LOWER(TRIM(s.email))
                  AND COALESCE(sr2.sent_at, sr2.date_sent) >= COALESCE(s.last_activity_at, s.created_at)
              ) < 3
            LIMIT 200
        """)
        rows = cur.fetchall()
        cur.close()
        return [r[0] for r in rows]
    except Exception as e:
        print(f"⚠️ Error consultando suscriptores de racha: {e}")
        return []


def send_streak_email(transport: EmailTransportClient, to_email: str) -> bool:
    """Envía el email de recordatorio de racha vía EmailTransportClient + plantilla _base.html."""
    subject = "🔥 ¡Tu racha de visitas está en peligro! Entra antes de que sea tarde"
    unsubscribe_link = generate_unsubscribe_link(to_email)
    orig_url = f"{BASE_URL}?utm_source=reminder&utm_medium=email&utm_campaign=streak_reminder"
    salarios_orig = f"{BASE_URL}/salarios?utm_source=reminder&utm_medium=email&utm_campaign=streak_reward_3d"
    streak_track_url = build_track_click_url(BASE_URL, to_email, "streak_reminder", orig_url)
    salarios_track_url = build_track_click_url(BASE_URL, to_email, "streak_reward_3d", salarios_orig)
    open_pixel_url = build_track_open_url(BASE_URL, to_email, "streak_reminder")
    open_pixel_html = f'<img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url else ""

    inner_html = (
        HTML_TEMPLATE.replace("{streak_track_url}", streak_track_url)
        .replace("{salarios_track_url}", salarios_track_url)
        .replace("{open_pixel_html}", open_pixel_html)
    )
    html_content = render_email_html(
        subject=subject,
        body_html=inner_html,
        unsubscribe_url=unsubscribe_link,
        preheader="Visita hoy el portal para mantener tu racha activa",
    )
    return transport.send(
        to_email=to_email,
        subject=subject,
        html_body=html_content,
        unsubscribe_url=unsubscribe_link,
    )


def mark_sent(conn, email: str):
    """Registra que se envió el recordatorio a este email hoy."""
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT IGNORE INTO streak_reminders (email, sent_at, date_sent) VALUES (%s, NOW(), CURRENT_DATE())",
            (email,)
        )
        conn.commit()
        cur.close()
    except Exception:
        conn.rollback()


def send_streak_reminders():
    print("===============================================")
    print("🔥 INICIANDO ENVÍO DE RECORDATORIOS DE RACHA")

    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    try:
        subscribers = get_streak_reminder_subscribers(conn)

        if not subscribers:
            print("ℹ️ No hay suscriptores de racha que necesiten recordatorio hoy.")
            return

        print(f"📧 Enviando recordatorios a {len(subscribers)} suscriptores...")

        sent = 0
        errors = 0
        cur = conn.cursor()
        transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
        try:
            transport.ensure_ready()
            for email in subscribers:
                try:
                    delivered = send_streak_email(transport, email)
                    if delivered:
                        mark_sent(conn, email)
                        sent += 1
                        print(f"  ✅ Enviado a {mask_email(email)}")
                    else:
                        errors += 1
                except Exception as e:
                    errors += 1
                    print(f"  ❌ Error enviando a {mask_email(email)}: {e}")
        except Exception as e:
            print(f"❌ Error de transporte de correo: {e}")
        finally:
            transport.close()
            cur.close()

        print(f"\n✅ Recordatorios enviados: {sent} | Errores: {errors}")
    finally:
        try:
            conn.close()
        except Exception:
            pass
        print("===============================================")


if __name__ == "__main__":
    send_streak_reminders()
