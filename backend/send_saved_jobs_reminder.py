"""
send_saved_jobs_reminder.py — Envía emails de recordatorio a usuarios que guardaron
ofertas hace 48 horas pero no han regresado a revisarlas.

Los suscriptores que activaron el recordatorio tienen source = 'saved_jobs_reminder'
en la tabla `subscribers`. Este script les envía un email a las 48h de haberse suscrito
si no han recibido ya este recordatorio (tabla saved_jobs_reminders).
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
        <div style="font-size:44px;margin-bottom:8px;">⭐</div>
        <h2 style="margin:0;color:#1e1b4b;font-size:20px;font-weight:900;">Tienes ofertas guardadas por revisar</h2>
      </div>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px;">
        Hola 👋,
      </p>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px;">
        Hace 48 horas guardaste algunas ofertas de empleo IT que te interesaban.
        <strong style="color:#4f46e5;">¡No dejes pasar la oportunidad!</strong>
        Las ofertas de empleo tech suelen cubrirse rápido.
      </p>

      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:18px 20px;margin-bottom:24px;text-align:center;">
        <p style="margin:0 0 4px;font-size:13px;color:#1e40af;font-weight:700;text-transform:uppercase;letter-spacing:.5px;">⏰ No esperes más</p>
        <p style="margin:0;color:#1e3a8a;font-size:14px;line-height:1.5;">
          Muchas ofertas expiran automáticamente a los 45 días de publicación (conservadas en tus guardadas hasta 85 días). Revísalas y postúlate antes de que cierren.
        </p>
      </div>

      <p style="font-size:13px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;margin:0 0 12px;">Tips para postularte:</p>
      <ul style="margin:0 0 24px;padding-left:20px;color:#374151;font-size:14px;line-height:1.8;">
        <li>Personaliza tu CV para cada oferta específica</li>
        <li>Añade una carta de presentación breve (3 párrafos)</li>
        <li>Postúlate en las primeras 24-48h de publicación</li>
      </ul>

      <div style="text-align:center;margin-bottom:20px;">
        <a href="{saved_track_url}" style="display:inline-block;background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;font-weight:900;font-size:15px;padding:14px 32px;border-radius:14px;text-decoration:none;">
          ⭐ Ver mis ofertas guardadas
        </a>
      </div>

      <div style="text-align:center;margin-bottom:8px;">
        <a href="{resources_track_url}" style="display:inline-block;color:#4f46e5;font-weight:700;font-size:13px;text-decoration:none;">
          📚 Ver recursos para mejorar tu candidatura →
        </a>
      </div>
      {open_pixel_html}
"""


def send_reminder_email(transport: EmailTransportClient, to_email: str) -> bool:
    """Envía el email de recordatorio de ofertas guardadas vía EmailTransportClient + plantilla _base.html."""
    subject = "⭐ Tienes ofertas de empleo guardadas — ¡Revísalas antes de que caduquen!"
    unsubscribe_link = generate_unsubscribe_link(to_email)
    saved_orig = f"{BASE_URL}/ofertas-guardadas?utm_source=reminder&utm_medium=email&utm_campaign=saved_jobs_reminder"
    resources_orig = f"{BASE_URL}/recursos?utm_source=reminder&utm_medium=email&utm_campaign=saved_jobs_reminder"
    saved_track_url = build_track_click_url(BASE_URL, to_email, "saved_jobs_reminder", saved_orig)
    resources_track_url = build_track_click_url(BASE_URL, to_email, "saved_jobs_reminder", resources_orig)
    open_pixel_url = build_track_open_url(BASE_URL, to_email, "saved_jobs_reminder")
    open_pixel_html = f'<img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url else ""

    inner_html = (
        HTML_TEMPLATE.replace("{saved_track_url}", saved_track_url)
        .replace("{resources_track_url}", resources_track_url)
        .replace("{open_pixel_html}", open_pixel_html)
    )
    html_content = render_email_html(
        subject=subject,
        body_html=inner_html,
        unsubscribe_url=unsubscribe_link,
        preheader="Revísalas antes de que caduquen en 45 días",
    )
    return transport.send(
        to_email=to_email,
        subject=subject,
        html_body=html_content,
        unsubscribe_url=unsubscribe_link,
    )


def get_pending_subscribers(conn):
    """
    Suscriptores con source='saved_jobs_reminder' que se registraron hace entre 47 y 72 horas
    y no han recibido este recordatorio aún.
    """
    try:
        cutoff_from = datetime.now() - timedelta(hours=72)
        cutoff_to = datetime.now() - timedelta(hours=47)
        cur = conn.cursor()
        cur.execute("""
            SELECT s.email
            FROM subscribers s
            WHERE (s.source = 'saved_jobs_reminder' OR s.tech_keywords LIKE 'origen:saved_jobs_reminder%')
              AND s.email NOT LIKE '%@deleted.local'
              AND s.is_active = TRUE
              AND s.confirmed_at IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM email_suppression_list esl
                WHERE esl.email_hash = SHA2(LOWER(TRIM(s.email)), 256)
              )
              AND NOT EXISTS (
                SELECT 1 FROM users u
                WHERE u.id = s.user_id
                  AND u.email_notifications_enabled = FALSE
              )
              AND s.created_at BETWEEN %s AND %s
              AND s.email NOT IN (
                SELECT sr.email FROM saved_jobs_reminders sr
              )
            LIMIT 300
        """, (cutoff_from, cutoff_to))
        rows = cur.fetchall()
        cur.close()
        return [r[0] for r in rows]
    except Exception as e:
        print(f"⚠️ Error consultando suscriptores pendientes: {e}")
        return []


def mark_sent(conn, email: str):
    """Registra el envío."""
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO saved_jobs_reminders (email, sent_at) VALUES (%s, NOW())",
            (email,)
        )
        conn.commit()
        cur.close()
    except Exception:
        conn.rollback()


def send_saved_jobs_reminders():
    print("===============================================")
    print("⭐ INICIANDO RECORDATORIOS DE OFERTAS GUARDADAS")

    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    try:
        subscribers = get_pending_subscribers(conn)

        if not subscribers:
            print("ℹ️ No hay suscriptores pendientes de recordatorio de ofertas guardadas.")
            return

        print(f"📧 Enviando recordatorios de ofertas guardadas a {len(subscribers)} usuarios...")
        sent = 0
        errors = 0

        cur = conn.cursor()
        transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
        try:
            transport.ensure_ready()
            for email in subscribers:
                try:
                    delivered = send_reminder_email(transport, email)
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
    send_saved_jobs_reminders()
