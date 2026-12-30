import os
import re
import time
import html
import requests
import psycopg2
from logic.privacy import redact_secrets
from logic.slug import get_job_slug, get_sector_slug
from dotenv import load_dotenv
from datetime import datetime, timedelta
from collections import defaultdict

load_dotenv()

# URL base de tu web
BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")


def chunk_telegram_html(header: str, body_lines: list[str], footer: str = "", max_chars: int = 3800) -> list[str]:
    """Divide mensajes HTML de Telegram en bloques <= max_chars sin romper etiquetas ni líneas (M07-042)."""
    if not body_lines:
        single = f"{header}{footer}"
        return [single[:max_chars]] if single else []

    chunks: list[str] = []
    current_lines: list[str] = []
    current_prefix = header
    overhead_end = len(footer)

    for line in body_lines:
        candidate_len = len(current_prefix) + sum(len(x) for x in current_lines) + len(line) + overhead_end
        if current_lines and candidate_len > max_chars:
            chunks.append(f"{current_prefix}{''.join(current_lines)}")
            current_prefix = ""
            current_lines = [line]
        else:
            current_lines.append(line)

    if current_lines:
        final_chunk = f"{current_prefix}{''.join(current_lines)}{footer}"
        if len(final_chunk) > max_chars and footer:
            chunks.append(f"{current_prefix}{''.join(current_lines)}"[:max_chars])
            chunks.append(footer[:max_chars])
        else:
            chunks.append(final_chunk)

    return chunks


def _mark_jobs_telegram_posted(job_ids: list[str]) -> None:
    if not job_ids:
        return
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
        placeholders = ",".join(["%s"] * len(job_ids))
        cur.execute(
            f"UPDATE jobs SET last_telegram_posted_at = NOW() WHERE id IN ({placeholders})",
            tuple(job_ids),
        )
        conn.commit()
        cur.close()
        conn.close()
    except Exception:
        pass


_TG_PLACEHOLDER_SALARIES = frozenset({"", "consultar", "sin especificar", "no especificado", "ver en oferta", "a convenir", "n/a"})
_TG_SPAIN_EU_RE = re.compile(r"\b(españa|espana|spain|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|europa|europe|eu|ue|emea)\b", re.IGNORECASE)
_TG_JUNIOR_RE = re.compile(r"\b(junior|jr\.?|trainee|becario|pr[aá]cticas|entry[\s-]level)\b", re.IGNORECASE)


def filter_and_prioritize_telegram_jobs(jobs: list[tuple], *, max_items: int = 10) -> list[tuple]:
    """Reglas anti-ruido: deduplica (empresa+título), prioriza salario visible y elegibilidad España/UE."""
    seen: set[tuple[str, str]] = set()
    scored: list[tuple[int, int, tuple]] = []
    for idx, job in enumerate(jobs):
        _job_id, title, company, location, salary, _category = job[:6]
        title_norm = re.sub(r"\s+", " ", str(title or "").strip().lower())
        comp_norm = re.sub(r"\s+", " ", str(company or "").strip().lower())
        dedup_key = (comp_norm, title_norm)
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        sal_str = str(salary or "").strip().lower()
        has_salary = sal_str not in _TG_PLACEHOLDER_SALARIES and bool(re.search(r"\d", sal_str))
        is_es_eu = bool(_TG_SPAIN_EU_RE.search(str(location or "")))
        score = (2 if has_salary else 0) + (1 if is_es_eu else 0)
        scored.append((score, -idx, job))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:max(1, max_items)]]


def resolve_telegram_topic_thread_id(category: str | None, title: str | None = "") -> int | None:
    """Devuelve message_thread_id si se configuran Forum Topics públicos en Telegram."""
    if _TG_JUNIOR_RE.search(str(title or "")):
        raw = os.getenv("TELEGRAM_TOPIC_JUNIOR")
        if raw and raw.strip().isdigit():
            return int(raw.strip())
    mapping = {
        "Backend": "TELEGRAM_TOPIC_BACKEND",
        "Frontend": "TELEGRAM_TOPIC_FRONTEND",
        "Data & AI": "TELEGRAM_TOPIC_DATA_AI",
        "Cloud & DevOps": "TELEGRAM_TOPIC_DEVOPS_CLOUD",
    }
    env_key = mapping.get(str(category or "").strip())
    if not env_key:
        return None
    val = os.getenv(env_key)
    return int(val.strip()) if val and val.strip().isdigit() else None


def send_telegram_message(token, channel_id, text_content, reply_markup=None, message_thread_id=None):
    """Envía un mensaje de texto con formato HTML a un canal o topic de Telegram."""
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    headers = {"Content-Type": "application/json"}
    
    payload = {
        "chat_id": channel_id,
        "text": text_content,
        "parse_mode": "HTML",
        "disable_web_page_preview": True
    }
    if message_thread_id is not None:
        payload["message_thread_id"] = int(message_thread_id)
    
    if reply_markup:
        payload["reply_markup"] = reply_markup
        
    try:
        response = requests.post(url, json=payload, headers=headers, timeout=10)
        result = response.json()
        if result.get("ok"):
            print(f"✅ Mensaje enviado con éxito al canal {channel_id}.")
            return True
        else:
            print(f"⚠️ Telegram rechazó el mensaje al canal {channel_id}: {result.get('description', 'error desconocido')}")
            return False
    except Exception as e:
        print(f"❌ Error de red al enviar mensaje a Telegram ({channel_id}): {redact_secrets(str(e))}")
        return False

def send_to_telegram():
    print("===============================================")
    print("🤖 INICIANDO BOT DE TELEGRAM")

    # 1. Verificar credenciales generales
    TOKEN = os.getenv("TELEGRAM_TOKEN")
    GENERAL_CHANNEL = os.getenv("TELEGRAM_CHANNEL")

    if not TOKEN:
        print("❌ Error: Falta la variable TELEGRAM_TOKEN en .env")
        return

    # 2. Conectar a Base de Datos
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a BD: {redact_secrets(str(e))}")
        return

    # 3. Buscar ofertas NUEVAS aún no difundidas en Telegram (M07-042)
    time_window = datetime.now() - timedelta(hours=7)

    cur.execute("""
        SELECT id, title, company, location, salary, category, title_es
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
          AND created_at > %s
          AND last_telegram_posted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 25
    """, (time_window,))

    jobs = cur.fetchall()
    cur.close()
    conn.close()

    if not jobs:
        print("💤 No hay ofertas nuevas en las últimas 7 horas.")
        print("===============================================")
        return

    print(f"🚀 Encontradas {len(jobs)} ofertas nuevas. Iniciando difusión...")
    jobs = filter_and_prioritize_telegram_jobs(jobs, max_items=10)
    print(f"🎯 Seleccionadas {len(jobs)} ofertas prioritarias (anti-ruido, máx. 10).")

    # 4. Agrupar ofertas por categoría y por modalidad remota
    jobs_by_category = defaultdict(list)
    remote_jobs = []
    
    for job in jobs:
        job_id, title, company, location, salary, category = job[:6]
        _title_es = job[6] if len(job) > 6 else None
        cat_name = category if category else "Otros"
        jobs_by_category[cat_name].append(job)
        
        # Verificar si es remoto
        loc_lower = (location or "").lower()
        if any(term in loc_lower for term in ["remoto", "remote", "teletrabajo", "worldwide"]):
            remote_jobs.append(job)

    posted_any = False

    # 5. Enviar mensaje unificado al canal GENERAL (chunking <=3800 chars, M07-042)
    if GENERAL_CHANNEL:
        print("📢 Generando mensaje para el canal General...")
        header = f"🔥 <b>NUEVAS OFERTAS DE EMPLEO IT</b> ({len(jobs)} vacantes)\n\n"
        body_lines: list[str] = []

        for cat, cat_jobs in jobs_by_category.items():
            body_lines.append(f"📁 <b>{cat}</b>\n")
            for job in cat_jobs:
                job_id, title, company, location, salary, _ = job[:6]
                title_es = job[6] if len(job) > 6 else None
                job_url = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=telegram&utm_medium=social&utm_campaign=tg_general_job"
                title_clean = html.escape(str((title_es or title) or ''), quote=True)
                company_clean = html.escape(str(company or 'Desconocida'), quote=True)
                body_lines.append(f"▪️ <a href=\"{job_url}\">{title_clean}</a> en {company_clean}\n")
            cat_slug = get_sector_slug("", cat)
            body_lines.append(f"🔗 <a href='{BASE_URL}/trabajos/{cat_slug}?utm_source=telegram&utm_medium=social&utm_campaign=tg_general_cat_more'>Ver más ofertas de {cat}</a>\n\n")

        footer = (
            f"━━━━━━━━━━━━━━━━━━━━\n"
            f"⭐ <b>¿Eres Senior (+3 años)?</b>\n"
            f"Accede a ofertas exclusivas con salarios +45K.\n"
            f"👉 <a href=\"{BASE_URL}/talento-premium?utm_source=telegram&utm_medium=social&utm_campaign=tg_general_premium_cta\">Registrarse gratis</a>\n"
            f"━━━━━━━━━━━━━━━━━━━━"
        )

        reply_markup = {
            "inline_keyboard": [
                [
                    {"text": "🔍 Ver todas las ofertas en la web", "url": f"{BASE_URL}?utm_source=telegram&utm_medium=social&utm_campaign=tg_general_web_btn"}
                ],
                [
                    {"text": "👍 Me interesa", "callback_data": "like_general"},
                    {"text": "👎 No me interesa", "callback_data": "dislike_general"}
                ]
            ]
        }
        chunks = chunk_telegram_html(header, body_lines, footer=footer, max_chars=3800)
        for idx, chunk in enumerate(chunks):
            markup = reply_markup if idx == len(chunks) - 1 else None
            if send_telegram_message(TOKEN, GENERAL_CHANNEL, chunk, markup):
                posted_any = True

    # 6. Enviar a canales segmentados por categoría/tecnología si están configurados
    channels_map = {
        "Frontend": os.getenv("TELEGRAM_CHANNEL_FRONTEND"),
        "Backend": os.getenv("TELEGRAM_CHANNEL_BACKEND"),
        "Data & AI": os.getenv("TELEGRAM_CHANNEL_DATA_AI"),
        "Cloud & DevOps": os.getenv("TELEGRAM_CHANNEL_CLOUD_DEVOPS"),
        "Mobile": os.getenv("TELEGRAM_CHANNEL_MOBILE")
    }

    for cat_name, channel_id in channels_map.items():
        if not channel_id:
            continue

        cat_jobs = jobs_by_category.get(cat_name)
        if not cat_jobs:
            print(f"ℹ️ No hay ofertas nuevas de {cat_name} para su canal segmentado.")
            continue

        print(f"📢 Enviando {len(cat_jobs)} ofertas al canal segmentado de {cat_name} ({channel_id})...")
        cat_header = f"💻 <b>NUEVAS OFERTAS DE {cat_name.upper()}</b> ({len(cat_jobs)} vacantes)\n\n"
        cat_lines: list[str] = []

        for job in cat_jobs:
            job_id, title, company, location, salary, _ = job[:6]
            title_es = job[6] if len(job) > 6 else None
            cat_slug_utm = cat_name.lower().replace(' & ', '_').replace(' ', '_')
            job_url = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=telegram&utm_medium=social&utm_campaign=tg_{cat_slug_utm}_job"
            title_clean = html.escape(str((title_es or title) or ''), quote=True)
            company_clean = html.escape(str(company or 'Desconocida'), quote=True)
            location_clean = html.escape(str(location or 'Remoto'), quote=True)
            salary_text = f" | 💰 {html.escape(str(salary), quote=True)}" if salary and salary != "Consultar" else ""
            cat_lines.append(f"▪️ <a href=\"{job_url}\">{title_clean}</a> en {company_clean} (📍 {location_clean}{salary_text})\n")

        cat_slug = get_sector_slug("", cat_name)
        cat_slug_utm = cat_name.lower().replace(' & ', '_').replace(' ', '_')
        cat_footer = f"\n👉 <a href='{BASE_URL}/trabajos/{cat_slug}?utm_source=telegram&utm_medium=social&utm_campaign=tg_{cat_slug_utm}_cat_more'>Ver más ofertas de {cat_name}</a>"

        reply_markup_cat = {
            "inline_keyboard": [
                [
                    {"text": "👍 Me interesa", "callback_data": f"like_{cat_slug_utm}"},
                    {"text": "👎 No me interesa", "callback_data": f"dislike_{cat_slug_utm}"}
                ]
            ]
        }
        cat_chunks = chunk_telegram_html(cat_header, cat_lines, footer=cat_footer, max_chars=3800)
        topic_id = resolve_telegram_topic_thread_id(cat_name)
        for idx, chunk in enumerate(cat_chunks):
            markup = reply_markup_cat if idx == len(cat_chunks) - 1 else None
            if send_telegram_message(TOKEN, channel_id, chunk, markup, message_thread_id=topic_id):
                posted_any = True

    # 7. Enviar al canal segmentado de Remoto
    channel_remoto = os.getenv("TELEGRAM_CHANNEL_REMOTO")
    if channel_remoto and remote_jobs:
        print(f"📢 Enviando {len(remote_jobs)} ofertas al canal segmentado de Remoto ({channel_remoto})...")
        rem_header = f"🌎 <b>NUEVAS OFERTAS EN REMOTO / TELETRABAJO</b> ({len(remote_jobs)} vacantes)\n\n"
        rem_lines: list[str] = []

        for job in remote_jobs:
            job_id, title, company, location, salary, _ = job[:6]
            title_es = job[6] if len(job) > 6 else None
            job_url = f"{BASE_URL}/job/{get_job_slug(job_id, title, location, company, title_es=title_es)}?utm_source=telegram&utm_medium=social&utm_campaign=tg_remoto_job"
            title_clean = html.escape(str((title_es or title) or ''), quote=True)
            company_clean = html.escape(str(company or 'Desconocida'), quote=True)
            salary_text = f" | 💰 {html.escape(str(salary), quote=True)}" if salary and salary != "Consultar" else ""
            rem_lines.append(f"▪️ <a href=\"{job_url}\">{title_clean}</a> en {company_clean}{salary_text}\n")

        rem_footer = f"\n👉 <a href='{BASE_URL}/trabajo-remoto?utm_source=telegram&utm_medium=social&utm_campaign=tg_remoto_more'>Ver todas las ofertas en remoto</a>"

        reply_markup_remoto = {
            "inline_keyboard": [
                [
                    {"text": "👍 Me interesa", "callback_data": "like_remoto"},
                    {"text": "👎 No me interesa", "callback_data": "dislike_remoto"}
                ]
            ]
        }
        rem_chunks = chunk_telegram_html(rem_header, rem_lines, footer=rem_footer, max_chars=3800)
        for idx, chunk in enumerate(rem_chunks):
            markup = reply_markup_remoto if idx == len(rem_chunks) - 1 else None
            if send_telegram_message(TOKEN, channel_remoto, chunk, markup):
                posted_any = True

    if posted_any:
        _mark_jobs_telegram_posted([str(j[0]) for j in jobs if j and j[0]])

    print("===============================================")

if __name__ == "__main__":
    send_to_telegram()
