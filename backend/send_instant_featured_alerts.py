import os
import psycopg2
import html as html_escape
import urllib.parse
from datetime import datetime, timedelta
from dotenv import load_dotenv
from logic.classifier import match_keywords_boundary, normalize_city
from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL, matches_min_salary_pref, parse_subscriber_keywords
from logic.slug import get_job_slug
from logic.privacy import mask_email
from logic.legal import generate_unsubscribe_link
from logic.email_renderer import render_email_html
from logic.email_transport import EmailTransportClient
from logic.tracking import build_track_click_url, build_track_open_url

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")

_WILDCARD_VALUES = {"todas", "all", "cualquiera"}
_REMOTE_HINTS = ("remoto", "remote", "teletrabajo", "worldwide", "anywhere")


def location_matches_preference(
    job_location: str | None,
    job_title: str | None,
    location_pref: str | None,
    work_mode: str | None = None,
) -> bool:
    """Evalúa coincidencia de ubicación respetando ciudad preferida o modalidad remota."""
    pref = (location_pref or "").strip()
    if not pref or pref.lower() in _WILDCARD_VALUES:
        return True

    pref_lower = pref.lower()
    loc_text = (job_location or "").strip()
    title_text = (job_title or "").strip()
    combined_lower = f"{loc_text} {title_text}".lower()

    is_job_remote = (work_mode or "").lower() == "remote" or any(h in combined_lower for h in _REMOTE_HINTS)
    if is_job_remote:
        return True

    pref_slug = normalize_city(pref)
    job_slug = normalize_city(loc_text)
    if pref_slug and job_slug:
        return pref_slug == job_slug
    return pref_lower in loc_text.lower()


def _render_job_card(email: str, job: tuple) -> str:
    job_id, title, company, location, salary, category, title_es = job[:7]
    display_title = title_es or title
    safe_title = html_escape.escape(str(display_title or ""))
    safe_company = html_escape.escape(str(company or ""))
    safe_location = html_escape.escape(str(location or ""))
    category = category or "Otros"
    original_job_link = (
        f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}"
        f"?utm_source=featured_alert&utm_medium=email&utm_campaign=instant_alert_{job_id}"
        f"&utm_term={urllib.parse.quote(category)}&utm_content={job_id}"
    )
    campaign_id = f"instant_alert_{job_id}"
    job_link = build_track_click_url(BASE_URL, email, campaign_id, original_job_link)
    safe_salary = html_escape.escape(str(salary)) if salary and salary not in ("Consultar", "") else ""
    salary_html = (
        f"<p style='margin: 0 0 10px; color: #b45309; font-size: 14px;'>💰 <b>Salario:</b> {safe_salary}</p>"
        if safe_salary
        else ""
    )
    return f"""
    <div style="margin: 16px 0; padding: 18px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; border-left: 5px solid #f59e0b;">
        <h3 style="margin: 0 0 6px; color: #78350f; font-size: 16px; font-weight: bold;">{safe_title}</h3>
        <p style="margin: 0 0 6px; color: #4b5563; font-size: 14px;">🏢 <b>Empresa:</b> {safe_company}</p>
        <p style="margin: 0 0 6px; color: #4b5563; font-size: 14px;">📍 <b>Ubicación:</b> {safe_location}</p>
        {salary_html}
        <div style="margin-top: 14px;">
            <a href="{job_link}" style="display: inline-block; background: #d97706; color: white; padding: 8px 18px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 13px;">
                Ver Detalles y Postularme →
            </a>
        </div>
    </div>
    """


def build_alert_email(email: str, job: tuple) -> str:
    """Construye el HTML para la alerta urgente de una oferta destacada."""
    return build_consolidated_alert_email(email, [job])


def build_consolidated_alert_email(email: str, jobs: list[tuple]) -> str:
    """Construye el HTML consolidado anti-fatiga para 1 o varias ofertas destacadas compatibles."""
    cards_html = "".join(_render_job_card(email, job) for job in jobs)
    first_job_id = jobs[0][0] if jobs else "digest"
    campaign_id = f"instant_alert_{first_job_id}"
    open_pixel_url = build_track_open_url(BASE_URL, email, campaign_id)
    unsubscribe_link = generate_unsubscribe_link(email)
    heading = (
        "Alerta de Oferta Destacada"
        if len(jobs) == 1
        else f"{len(jobs)} Ofertas Destacadas para tu Perfil"
    )

    body_html = f"""
      <div style="text-align:center;margin-bottom:16px;">
        <h2 style="margin:0 0 6px;color:#78350f;font-size:20px;">🚨 {heading}</h2>
        <p style="margin:0;color:#92400e;font-size:13px;">Selección prioritaria ajustada a tus preferencias</p>
      </div>
      <p style="font-size:15px;color:#374151;">Hola 👋,</p>
      <p style="font-size:14px;color:#374151;">
        Empresas colaboradoras acaban de publicar {len(jobs)} vacante(s) destacada(s) que encajan con tu perfil:
      </p>
      {cards_html}
      <p style="font-size:13.5px;color:#4b5563;">
        Te recomendamos revisar los requisitos e inscribirte lo antes posible, ya que estas posiciones suelen recibir un gran volumen de candidatos rápidamente.
      </p>
      <img src="{open_pixel_url}" width="1" height="1" style="display:none;" alt="" />
    """
    return render_email_html(
        subject=heading,
        body_html=body_html,
        unsubscribe_url=unsubscribe_link,
        preheader="Selección prioritaria para tu perfil técnico",
    )


def send_instant_featured_alerts():
    print("===============================================")
    print("🚨 INICIANDO ENVÍO DE ALERTAS DESTACADAS INSTANTÁNEAS")

    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {e}")
        return

    cur.execute(f"""
        SELECT id, title, company, location, salary, category, title_es, skills_json, work_mode, salary_min_eur, salary_max_eur, created_at
        FROM jobs 
        WHERE {ACTIVE_MODERATED_JOB_SQL} AND is_featured = TRUE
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

    cur.execute("""
        SELECT email, tech_keywords, location_pref, tech_keywords_json, COALESCE(min_salary_pref, 0)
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

    # Suscriptores con cooldown activo (< 12h desde el último aviso instantáneo)
    cur.execute("""
        SELECT DISTINCT LOWER(subscriber_email)
        FROM subscriber_job_notifications
        WHERE channel = 'email_instant'
          AND sent_at >= NOW() - INTERVAL 12 HOUR
    """)
    cooldown_emails = {row[0] for row in (cur.fetchall() or []) if row and row[0]}

    # Cargar notificaciones previas por job_id para idempotencia
    job_ids = [str(j[0]) for j in featured_jobs]
    already_notified_pairs: set[tuple[str, str]] = set()
    if job_ids:
        cur.execute(
            """
            SELECT LOWER(subscriber_email), job_id
            FROM subscriber_job_notifications
            WHERE channel = 'email_instant'
              AND job_id IN ({})
            """.format(", ".join(["%s"] * len(job_ids))),
            tuple(job_ids),
        )
        already_notified_pairs = {
            (str(r[0]).strip().lower(), str(r[1]))
            for r in (cur.fetchall() or [])
            if r and r[0] and r[1]
        }

    # Agrupar por destinatario aplicando match estricto de keywords (AND/OR), location_pref, min_salary_pref y anti-fatiga
    recipient_jobs: dict[str, tuple[str, list[tuple]]] = {}
    job_had_any_match: set[str] = set()
    job_skipped_by_cooldown: set[str] = set()

    for job in featured_jobs:
        job_id, title, _company, location, _salary, _category, title_es = job[:7]
        skills_json = job[7] if len(job) > 7 else None
        work_mode = job[8] if len(job) > 8 else None
        s_min_eur = job[9] if len(job) > 9 else None
        s_max_eur = job[10] if len(job) > 10 else None
        title_combined = f"{title or ''} {title_es or ''}"

        for sub in subscribers:
            email = sub[0]
            tech_keywords = sub[1] if len(sub) > 1 else ""
            location_pref = sub[2] if len(sub) > 2 else None
            tech_keywords_json = sub[3] if len(sub) > 3 else None
            min_salary_pref = sub[4] if len(sub) > 4 else 0
            norm_email = str(email or "").strip().lower()
            if not norm_email:
                continue
            if (norm_email, str(job_id)) in already_notified_pairs:
                continue

            keywords, operator = parse_subscriber_keywords(tech_keywords, tech_keywords_json)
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

            if norm_email in cooldown_emails:
                job_skipped_by_cooldown.add(str(job_id))
                continue

            job_had_any_match.add(str(job_id))
            if norm_email not in recipient_jobs:
                recipient_jobs[norm_email] = (email, [])
            recipient_jobs[norm_email][1].append(job)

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
    jobs_delivered: set[str] = set()

    for norm_email, (raw_email, matched_jobs) in recipient_jobs.items():
        try:
            if len(matched_jobs) == 1:
                job = matched_jobs[0]
                display_title = job[6] or job[1]
                subject = f"🚨 ALERTA URGENTE: Oferta destacada de {display_title} en {job[2]}"
                html_body = build_alert_email(raw_email, job)
            else:
                subject = f"🚨 {len(matched_jobs)} nuevas ofertas destacadas para tu perfil"
                html_body = build_consolidated_alert_email(raw_email, matched_jobs)

            unsubscribe_link = generate_unsubscribe_link(raw_email)
            delivered = transport.send(
                to_email=raw_email,
                subject=subject,
                html_body=html_body,
                unsubscribe_url=unsubscribe_link,
            )
            if delivered:
                for job in matched_jobs:
                    jid = str(job[0])
                    cur.execute(
                        """
                        INSERT IGNORE INTO subscriber_job_notifications (subscriber_email, job_id, channel)
                        VALUES (%s, %s, 'email_instant')
                        """,
                        (norm_email, jid),
                    )
                    jobs_delivered.add(jid)
                conn.commit()
                alerts_sent_total += 1
        except Exception as e:
            conn.rollback()
            print(f"  ⚠️ Error enviando alerta consolidada a {mask_email(raw_email)}: {e}")

    now_dt = datetime.now()
    for job in featured_jobs:
        jid = str(job[0])
        created_at = job[11] if len(job) > 11 else None
        is_older_than_24h = isinstance(created_at, datetime) and (now_dt - created_at.replace(tzinfo=None)) >= timedelta(hours=24)
        if (jid in jobs_delivered and jid not in job_skipped_by_cooldown) or (
            jid not in job_had_any_match and jid not in job_skipped_by_cooldown
        ) or is_older_than_24h:
            cur.execute("UPDATE jobs SET last_instant_alert_sent_at = %s WHERE id = %s", (now_dt, job[0]))
            conn.commit()

    transport.close()
    cur.close()
    conn.close()
    print(f"🎉 Envío de alertas finalizado. Total emails enviados: {alerts_sent_total}")
    print("===============================================")


if __name__ == "__main__":
    send_instant_featured_alerts()
