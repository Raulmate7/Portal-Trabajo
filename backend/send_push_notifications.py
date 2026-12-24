"""
send_push_notifications.py — Envía notificaciones push via OneSignal REST API
cuando hay nuevas ofertas de empleo en las últimas 7 horas.

Mejoras (Cat. 5.1):
  - Segmentación por categoría tecnológica si OneSignal lo soporta
  - Envía hasta 3 notificaciones segmentadas (react/python/etc.) + 1 general
  - Umbral configurable: solo si hay 20+ nuevas ofertas
"""

import os
import requests
import psycopg2
from dotenv import load_dotenv
from datetime import datetime, timedelta
from logic.social_sanitize import notify_admin_auth_error
from logic.runtime_paths import get_runtime_dir

load_dotenv()

BASE_URL = os.getenv("FRONTEND_URL", "https://portalempleoit.com")

# Categorías tech para segmentación con tag real `tech_pref` en OneSignal (M07-041)
TECH_SEGMENTS = [
    {"slug": "frontend", "keywords": ["react", "vue", "angular", "frontend"], "label": "Frontend",  "emoji": "🎨", "path": "/trabajos/frontend"},
    {"slug": "python",   "keywords": ["python", "django", "flask", "fastapi"],  "label": "Python",   "emoji": "🐍", "path": "/trabajos/python"},
    {"slug": "java",     "keywords": ["java", "spring", "kotlin"],              "label": "Java",     "emoji": "☕", "path": "/trabajos/java"},
    {"slug": "cloud",    "keywords": ["aws", "cloud", "devops", "docker"],      "label": "DevOps",   "emoji": "☁️", "path": "/trabajos/cloud"},
    {"slug": "data",     "keywords": ["data", "ml", "machine learning", "ai"],  "label": "Data & AI","emoji": "📊", "path": "/trabajos/data"},
]


def build_onesignal_targeting(segment_slug: str | None) -> dict:
    """Genera target OneSignal por tag `tech_pref` para verticales o segmento general."""
    if segment_slug and os.getenv("ONESIGNAL_USE_TAG_FILTERS", "true").strip().lower() != "false":
        return {
            "filters": [
                {"field": "tag", "key": "tech_pref", "relation": "=", "value": segment_slug}
            ]
        }
    return {"included_segments": ["Subscribed Users"]}


def send_push_notification():
    print("===============================================")
    print("🔔 INICIANDO BOT DE NOTIFICACIONES PUSH ONESIGNAL")

    app_id = (os.getenv("ONESIGNAL_APP_ID") or "").strip()
    api_key = (os.getenv("ONESIGNAL_REST_API_KEY") or "").strip()

    if not app_id or not api_key:
        print("ℹ️ Info: Falta ONESIGNAL_APP_ID o ONESIGNAL_REST_API_KEY. Modo SIMULACIÓN.")
    elif len(api_key) < 20:
        print("⚠️ Alerta: ONESIGNAL_REST_API_KEY tiene longitud inválida (<20). Abortando envío.")
        return

    # SEC-061 / BACK-036: Lock con cooldown por horas en PORTAL_RUNTIME_DIR
    cooldown_hours = max(1.0, float(os.getenv("ONESIGNAL_COOLDOWN_HOURS", "6")))
    lock_path = os.path.join(get_runtime_dir("locks"), "onesignal_push_last.lock")
    if app_id and api_key and os.path.exists(lock_path):
        try:
            with open(lock_path, "r", encoding="utf-8") as lf:
                last_iso = lf.read().strip()
            last_dt = datetime.fromisoformat(last_iso)
            elapsed_hours = (datetime.now() - last_dt).total_seconds() / 3600.0
            if elapsed_hours < cooldown_hours:
                print(
                    f"⏭️ Campaña push en cooldown ({elapsed_hours:.1f}h < {cooldown_hours:.0f}h). Omitiendo para evitar fatiga."
                )
                print("===============================================")
                return
        except Exception:
            pass

    # Conectar a BD
    try:
        conn = psycopg2.connect(os.getenv("DATABASE_URL"))
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a la base de datos: {e}")
        return

    time_window = datetime.now() - timedelta(hours=7)

    # Contar nuevas ofertas totales
    try:
        cur.execute(
            "SELECT COUNT(*) FROM jobs WHERE is_active = TRUE AND created_at > %s",
            (time_window,)
        )
        total_jobs = cur.fetchone()[0]
    except Exception as e:
        print(f"❌ Error al contar nuevas ofertas: {e}")
        total_jobs = 0

    if total_jobs == 0:
        print("💤 No hay ofertas nuevas en las últimas 7 horas. No se envía notificación push.")
        cur.close(); conn.close()
        print("===============================================")
        return

    if total_jobs < 20:
        print(f"ℹ️ Solo {total_jobs} ofertas nuevas (umbral mínimo: 20). No se envía notificación.")
        cur.close(); conn.close()
        print("===============================================")
        return

    print(f"🚀 Detectadas {total_jobs} nuevas ofertas. Preparando notificaciones segmentadas...")

    # Conteo real por segmento usando build_keyword_sql_filter (evita LIKE '%ai%'/'%ml%' sobre description_snippet)
    from logic.classifier import build_keyword_sql_filter
    from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL

    segment_counts = []
    for segment in TECH_SEGMENTS:
        try:
            kw_sql, kw_params = build_keyword_sql_filter(list(segment["keywords"]), operator="OR")
            params = [time_window, *kw_params]
            cur.execute(f"""
                SELECT COUNT(*)
                FROM jobs
                WHERE {ACTIVE_MODERATED_JOB_SQL} AND created_at > %s
                  {f'AND {kw_sql}' if kw_sql else ''}
            """, tuple(params))
            count = int(cur.fetchone()[0] or 0)
        except Exception as e:
            print(f"⚠️ No se pudo contar segmento {segment['label']}: {e}")
            count = 0
        segment_counts.append((count, segment))

    cur.close()
    conn.close()

    notifications_to_send = []

    # 1. Notificaciones segmentadas por tech (si hay suficientes)
    for count, segment in segment_counts:
        if count >= 5:
            notifications_to_send.append({
                "heading": f"{segment['emoji']} Nuevas ofertas de {segment['label']}",
                "contents": f"Se publicaron {count} nuevas vacantes de {segment['label']} en las últimas horas. ¡Entra y postúlate!",
                "url": f"{BASE_URL}{segment['path']}",
                "segment": segment["label"],
                "slug": segment["slug"],
            })

    # 2. Notificación general siempre al final
    notifications_to_send.append({
        "heading": "💼 Nuevas ofertas de Empleo IT 🔥",
        "contents": f"Se han publicado {total_jobs} nuevas vacantes de programación y tecnología. ¡Entra y postúlate ahora!",
        "url": BASE_URL,
        "segment": "General",
        "slug": None,
    })

    # Enviar todas
    onesignal_url = "https://onesignal.com/api/v1/notifications"
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": f"Basic {api_key}" if api_key else ""
    }

    for notif in notifications_to_send:
        targeting = build_onesignal_targeting(notif.get("slug"))
        if notif.get("slug") is None:
            # Excluir del push general a usuarios que ya tienen segmento tech_pref notificado en este ciclo
            sent_slugs = [n["slug"] for n in notifications_to_send if n.get("slug")]
            if sent_slugs:
                excl_filters = []
                for idx_s, s_slug in enumerate(sent_slugs):
                    if idx_s > 0:
                        excl_filters.append({"operator": "AND"})
                    excl_filters.append({"field": "tag", "key": "tech_pref", "relation": "!=", "value": s_slug})
                targeting = {"filters": excl_filters}
        payload = {
            "app_id": app_id if app_id else "mock-app-id",
            **targeting,
            "headings": {"es": notif["heading"], "en": notif["heading"]},
            "contents": {"es": notif["contents"], "en": notif["contents"]},
            "url": notif["url"],
        }

        if not app_id or not api_key:
            print(f"  🤖 [SIMULACIÓN] [{notif['segment']}] → {notif['heading']}")
            continue

        try:
            response = requests.post(onesignal_url, json=payload, headers=headers, timeout=15)
            try:
                result = response.json()
            except ValueError:
                result = {"raw_text": (response.text or "")[:200]}
            if response.status_code == 200 and not result.get("errors"):
                print(f"  ✅ [{notif['segment']}] Notificación push enviada. ID: {result.get('id')}")
                try:
                    with open(lock_path, "w", encoding="utf-8") as lf:
                        lf.write(datetime.now().isoformat())
                except OSError:
                    pass
            else:
                print(f"  ⚠️ [{notif['segment']}] Error OneSignal ({response.status_code}): {result}")
                if response.status_code in (401, 403):
                    notify_admin_auth_error("OneSignal", response.status_code, str(result))
                    print("🛑 Circuit breaker activado por credencial OneSignal inválida (401/403).")
                    break
        except Exception as e:
            print(f"  ❌ [{notif['segment']}] Error de red: {e}")

    print("===============================================")


if __name__ == "__main__":
    send_push_notification()
