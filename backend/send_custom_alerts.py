import os
import psycopg2
import html as html_escape
import urllib.parse
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.classifier import build_keyword_sql_filter, match_keywords_boundary
from send_instant_featured_alerts import location_matches_preference
from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL, matches_min_salary_pref, parse_subscriber_keywords
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import generate_unsubscribe_link
from logic.email_renderer import render_email_html
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url, build_track_open_url

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")


def _preload_recent_jobs(cur, days: int = 7) -> list[tuple]:
    """Precarga una sola vez ofertas activas y moderadas para eliminar N+1 (R3-M07-028)."""
    cur.execute(
        f"""
        SELECT id, title, company, location, url_source, salary, category, title_es,
               skills_json, work_mode, salary_min_eur, salary_max_eur, created_at
        FROM jobs
        WHERE created_at > %s AND {ACTIVE_MODERATED_JOB_SQL}
        ORDER BY created_at DESC
        LIMIT 1500
        """,
        (datetime.now() - timedelta(days=days),),
    )
    return list(cur.fetchall() or [])


def _match_jobs_in_memory(
    all_jobs: list[tuple],
    keywords: list[str],
    operator: str,
    location_pref: str,
    hours: int,
    min_salary_pref: int = 0,
    limit: int = 8,
) -> list[tuple]:
    cutoff = datetime.now() - timedelta(hours=hours)
    matched: list[tuple] = []
    for row in all_jobs:
        job_id, title, company, location, url_source, salary, category, title_es = row[:8]
        skills_json = row[8] if len(row) > 8 else None
        work_mode = row[9] if len(row) > 9 else None
        s_min_eur = row[10] if len(row) > 10 else None
        s_max_eur = row[11] if len(row) > 11 else None
        created_at = row[12] if len(row) > 12 else None

        if isinstance(created_at, datetime) and created_at.replace(tzinfo=None) < cutoff:
            continue
        title_combined = f"{title or ''} {title_es or ''}"
        if keywords:
            if operator == "AND":
                if not all(match_keywords_boundary(title_combined, [kw], skills=skills_json) for kw in keywords):
                    continue
            elif not match_keywords_boundary(title_combined, keywords, skills=skills_json):
                continue
        if not location_matches_preference(location, title_combined, location_pref, work_mode=work_mode):
            continue
        if not matches_min_salary_pref(s_min_eur, s_max_eur, min_salary_pref, include_unknown=False):
            continue
        matched.append((job_id, title, company, location, url_source, salary, category, title_es))
        if len(matched) >= limit:
            break
    return matched


def get_jobs_for_subscriber(cur, keywords, operator, location_pref: str, hours: int = 24, min_salary_pref: int = 0):
    """Compatibilidad: filtra ofertas activas, moderadas, con ubicación remoto-inclusiva y salario mínimo."""
    days = max(1, (hours + 23) // 24)
    all_jobs = _preload_recent_jobs(cur, days=days)
    return _match_jobs_in_memory(all_jobs, list(keywords or []), str(operator or "OR"), location_pref, hours, min_salary_pref=min_salary_pref)


def build_job_html(jobs, subscriber_email):
    """Genera el bloque HTML con la lista de ofertas de empleo sanitizando valores."""
    if not jobs:
        return "<p style='color: #6b7280; text-align: center;'>No hay nuevas ofertas con tus filtros en las últimas 24 horas. ¡Vuelve mañana!</p>"

    html = ""
    for job in jobs:
        job_id, title, company, location, url_source, salary, category, title_es = job
        display_title = title_es or title
        safe_title = html_escape.escape(str(display_title or ''))
        safe_company = html_escape.escape(str(company or ''))
        safe_location = html_escape.escape(str(location or ''))
        category = category or 'Otros'
        original_job_link = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=alert&utm_medium=email&utm_campaign=custom_alert&utm_term={urllib.parse.quote(category)}&utm_content={job_id}"
        job_link = build_track_click_url(BASE_URL, subscriber_email, "custom_alert", original_job_link)
        safe_salary = html_escape.escape(str(salary)) if salary and salary not in ("Consultar", None) else ""
        salary_text = f"💰 {safe_salary}" if safe_salary else ""

        html += f"""
        <div style="margin-bottom: 16px; padding: 16px; background: #f8faff; border-left: 4px solid #4f46e5; border-radius: 0 8px 8px 0;">
            <h3 style="color: #312e81; margin: 0 0 4px; font-size: 15px; font-weight: bold;">{safe_title}</h3>
            <p style="margin: 0 0 8px; color: #6b7280; font-size: 13px;">🏢 {safe_company} &nbsp;|&nbsp; 📍 {safe_location} {salary_text}</p>
            <a href="{job_link}" style="display: inline-block; background: #4f46e5; color: white; padding: 6px 14px; text-decoration: none; border-radius: 6px; font-size: 12px; font-weight: bold;">
                Ver Oferta →
            </a>
        </div>
        """
    return html


def build_email_html(jobs, subscriber_email: str, tech_keywords: str, frequency: str, include_marketing: bool = False):
    """Construye el cuerpo HTML completo del email de alerta sobre plantilla maestra _base.html."""
    BOOTCAMP_LINK = "https://trk.udemy.com/9VMAEj"
    bootcamp_track = build_track_click_url(BASE_URL, subscriber_email, "custom_alert", BOOTCAMP_LINK)
    cta_btn_orig = f"{BASE_URL}?utm_source=alert&utm_medium=email&utm_campaign=cta_btn"
    cta_btn_track = build_track_click_url(BASE_URL, subscriber_email, "custom_alert", cta_btn_orig)

    unsubscribe_link = generate_unsubscribe_link(subscriber_email)
    freq_text = "diario" if frequency == "daily" else "semanal"
    raw_tech = tech_keywords.replace(',', ', ').title() if tech_keywords else "Todas las tecnologías"
    tech_text = html_escape.escape(raw_tech)
    jobs_html = build_job_html(jobs, subscriber_email)
    hours_label = "24 horas" if frequency == "daily" else "7 días"
    job_count = len(jobs)

    marketing_block = ""
    if include_marketing:
        marketing_block = f"""
      <div style="padding:16px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;text-align:center;margin-top:16px;">
        <p style="color:#78350f;font-size:11px;text-transform:uppercase;font-weight:bold;letter-spacing:1px;margin:0 0 6px;">💡 Patrocinado · Enlace afiliado</p>
        <h3 style="margin:0 0 6px;color:#92400e;font-size:15px;">Cursos IT para ser más competitivo</h3>
        <p style="margin:0 0 12px;color:#b45309;font-size:12px;">Aprende React, Python, AWS o Data Science con certificado.</p>
        <a href="{bootcamp_track}" style="background:#f59e0b;color:#1f2937;padding:8px 20px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:13px;">Ver Cursos →</a>
      </div>"""

    open_pixel_url = build_track_open_url(BASE_URL, subscriber_email, "custom_alert")
    open_pixel_html = f'<img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />' if open_pixel_url else ""

    body_html = f"""
      <div style="text-align:center;margin-bottom:18px;">
        <p style="color:#4f46e5;font-size:11px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;margin:0 0 6px;">Tu alerta {freq_text}</p>
        <h2 style="margin:0 0 6px;font-size:20px;color:#1e1b4b;">⚡ {job_count} Nueva{"s" if job_count != 1 else ""} Oferta{"s" if job_count != 1 else ""} de Empleo IT</h2>
        <p style="color:#6b7280;margin:0;font-size:13px;">Filtros activos: <strong>{tech_text}</strong></p>
      </div>
      <p style="color:#374151;font-size:14px;margin:0 0 16px;">Hola 👋, aquí tienes las ofertas que coinciden con tu perfil de las últimas <strong>{hours_label}</strong>:</p>
      {jobs_html}
      <div style="text-align:center;margin:22px 0;">
        <a href="{cta_btn_track}" style="display:inline-block;background:#4f46e5;color:#fff;padding:12px 26px;text-decoration:none;border-radius:10px;font-weight:bold;font-size:14px;">
          Ver Todas las Ofertas →
        </a>
      </div>
      {marketing_block}{open_pixel_html}
    """

    return render_email_html(
        subject=f"⚡ {job_count} nueva(s) oferta(s) IT — {raw_tech}",
        body_html=body_html,
        unsubscribe_url=unsubscribe_link,
        preheader=f"Alertas activas: {raw_tech}",
    )


def send_custom_alerts():
    print("📧 Iniciando envío de Alertas Personalizadas...")

    # 1. Conectar a la BD
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    # 2. Obtener suscriptores activos y confirmados (incluyendo min_salary_pref R3-M07-012)
    cur.execute("""
        SELECT email, tech_keywords, location_pref, frequency, tech_keywords_json, COALESCE(marketing_accepted, FALSE), COALESCE(min_salary_pref, 0)
        FROM subscribers
        WHERE email IS NOT NULL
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
          AND (
            (frequency = 'daily' AND (alert_last_sent_at IS NULL OR alert_last_sent_at < DATE_SUB(NOW(), INTERVAL 23 HOUR)))
            OR
            (frequency = 'weekly' AND (alert_last_sent_at IS NULL OR alert_last_sent_at < DATE_SUB(NOW(), INTERVAL 6 DAY)))
          )
    """)
    subscribers = cur.fetchall()

    if not subscribers:
        print("💤 No hay suscriptores pendientes de alerta personalizada.")
        conn.close()
        return

    print(f"👥 Procesando {len(subscribers)} suscriptores...")
    all_recent_jobs = _preload_recent_jobs(cur, days=7)
    campaign_key = f"custom_alert_{datetime.now().strftime('%Y-%m-%d')}"
    already_delivered: set[str] = set()
    try:
        cur.execute(
            "SELECT LOWER(TRIM(subscriber_email)) FROM email_deliveries WHERE campaign_key = %s",
            (campaign_key,),
        )
        already_delivered = {r[0] for r in (cur.fetchall() or []) if r and r[0]}
    except Exception:
        conn.rollback()

    # 3. Inicializar transporte unificado (Resend + fallback SMTP por micro-lotes)
    transport = EmailTransportClient(batch_size=50, conn=conn, cur=cur)
    try:
        transport.ensure_ready()
        print("✅ Transporte de correo inicializado correctamente.")
    except Exception as e:
        print(f"❌ Error de configuración de correo: {e}")
        conn.close()
        return

    success_count = 0
    skip_count = 0
    error_count = 0

    for sub in subscribers:
        try:
            email = sub[0]
            tech_keywords = sub[1] if len(sub) > 1 else None
            location_pref = sub[2] if len(sub) > 2 else None
            frequency = sub[3] if len(sub) > 3 else "weekly"
            tech_keywords_json = sub[4] if len(sub) > 4 else None
            include_marketing = bool(sub[5]) if len(sub) > 5 else False
            min_salary_pref = int(sub[6] or 0) if len(sub) > 6 else 0
            if (email or "").strip().lower() in already_delivered:
                skip_count += 1
                continue
            hours = 24 if frequency == "daily" else 168

            keywords, operator = parse_subscriber_keywords(tech_keywords, tech_keywords_json)
            jobs = _match_jobs_in_memory(
                all_recent_jobs,
                keywords,
                operator,
                location_pref or "",
                hours,
                min_salary_pref=min_salary_pref,
            )

            if not jobs:
                skip_count += 1
                print(f"  ⏭️  Sin nuevas ofertas para {mask_email(email)} — omitiendo.")
                continue

            # Construir y enviar email
            html_body = build_email_html(jobs, email, tech_keywords or "", frequency or "weekly", include_marketing=include_marketing)
            job_count = len(jobs)
            subject = f"⚡ {job_count} nueva{'s' if job_count != 1 else ''} oferta{'s' if job_count != 1 else ''} de empleo IT para ti"
            unsubscribe_link = generate_unsubscribe_link(email)

            delivered = transport.send(
                to_email=email,
                subject=subject,
                html_body=html_body,
                unsubscribe_url=unsubscribe_link,
            )

            if delivered:
                try:
                    cur.execute(
                        "INSERT IGNORE INTO email_deliveries (campaign_key, subscriber_email, status) VALUES (%s, %s, 'sent')",
                        (campaign_key, email),
                    )
                except Exception:
                    conn.rollback()
                cur.execute("""
                    UPDATE subscribers
                    SET alert_last_sent_at = NOW(), last_sent_at = NOW()
                    WHERE email = %s
                """, (email,))
                conn.commit()
                success_count += 1
                print(f"  ✅ Enviado a: {mask_email(email)} ({job_count} ofertas)")
            else:
                error_count += 1

        except Exception as e:
            error_count += 1
            print(f"  ⚠️ Error enviando a {mask_email(email)}: {e}")

    transport.close()
    conn.close()
    print(f"\n🎉 Alertas completadas: {success_count} enviados, {skip_count} sin novedades, {error_count} errores.")


if __name__ == "__main__":
    send_custom_alerts()
