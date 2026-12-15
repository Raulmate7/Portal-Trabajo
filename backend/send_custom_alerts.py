import os
import psycopg2
import html as html_escape
import urllib.parse
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.classifier import build_keyword_sql_filter
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import generate_unsubscribe_link
from logic.email_renderer import render_email_html
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")


def get_jobs_for_subscriber(cur, keywords, operator, location_pref: str, hours: int = 24):
    """Busca ofertas en la BD que coincidan con los filtros del suscriptor."""
    params = []
    sql = """
        SELECT id, title, company, location, url_source, salary, category, title_es
        FROM jobs
        WHERE created_at > %s AND is_active = TRUE
    """
    params.append(datetime.now() - timedelta(hours=hours))

    # Filtro de tecnología sin falsos positivos por subcadena (M07-033)
    kw_sql, kw_params = build_keyword_sql_filter(keywords or [], operator=operator)
    if kw_sql:
        sql += f" AND {kw_sql}"
        params.extend(kw_params)

    # Filtro de ubicación
    wildcard_values = {"todas", "all", "cualquiera"}
    clean_loc = (location_pref or "").strip()
    if clean_loc and clean_loc.lower() not in wildcard_values:
        sql += " AND location ILIKE %s"
        params.append(f"%{clean_loc}%")

    sql += " ORDER BY created_at DESC LIMIT 8"
    cur.execute(sql, params)
    return cur.fetchall()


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
      {marketing_block}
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

    # 2. Obtener suscriptores activos y confirmados (LEG-010: excluir frequency IS NULL, supresión y verificar confirmed_at)
    cur.execute("""
        SELECT email, tech_keywords, location_pref, frequency, tech_keywords_json, COALESCE(marketing_accepted, FALSE)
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
            # Calcular ventana de tiempo según frecuencia
            hours = 24 if frequency == "daily" else 168

            # Parsear keywords y operator de JSON o fallback a la columna plana
            import json
            keywords = []
            operator = "OR"
            if tech_keywords_json:
                try:
                    data = json.loads(tech_keywords_json)
                    if isinstance(data, dict):
                        raw_kws = data.get("keywords", [])
                        if isinstance(raw_kws, list):
                            keywords = [str(k).strip() for k in raw_kws if str(k).strip()]
                        operator = str(data.get("operator", "OR") or "OR")
                    elif isinstance(data, list):
                        keywords = [str(k).strip() for k in data if str(k).strip()]
                except Exception:
                    pass
            
            if not keywords and tech_keywords:
                keywords = [k.strip() for k in tech_keywords.split(',') if k.strip()]

            # Buscar ofertas para este suscriptor
            jobs = get_jobs_for_subscriber(cur, keywords, operator, location_pref or "", hours)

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
