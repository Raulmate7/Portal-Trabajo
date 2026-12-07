import os
import sys
import time
import subprocess

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# Garantizar cwd en backend/ e importación de módulos locales aunque lo lance cron desde /root
_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(_BACKEND_DIR)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from logic.runtime_paths import get_runtime_dir

print("🚀 INICIANDO SISTEMA DE AGREGACIÓN DE EMPLEO...")
print("===============================================")

# SEC-064: Lock exclusivo no bloqueante en runtime dir (BACK-014)
_run_lock_fh = None
try:
    import fcntl
    _run_lock_path = os.path.join(get_runtime_dir(), "portal_run_all.lock")
    _run_lock_fh = open(_run_lock_path, "w")
    fcntl.flock(_run_lock_fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
except ImportError:
    pass
except BlockingIOError:
    print("⚠️ Otra instancia de run_all.py ya está en ejecución. Saliendo para evitar race conditions.")
    sys.exit(0)

# Detectar el ejecutable de Python a usar (preferir venv si existe)
python_bin = "venv/bin/python3" if os.path.exists("venv/bin/python3") else "python3"
print(f"⚙️ Usando ejecutable: {python_bin}")

FAILED_STEPS = []

def run_cmd(args, timeout_sec=180):
    """
    Ejecución segura de procesos mediante subprocess.run con timeout explícito y registro de fallos (SEC-063).
    Mitigación Vector 26: Previene Command Injection al no delegar en subshell (/bin/sh).
    """
    try:
        res = subprocess.run(args, check=False, timeout=timeout_sec)
        if res.returncode != 0:
            FAILED_STEPS.append((" ".join(args), res.returncode))
        return res.returncode
    except subprocess.TimeoutExpired:
        print(f"⏱️ Timeout ({timeout_sec}s) ejecutando comando: {' '.join(args)}")
        FAILED_STEPS.append((" ".join(args), 124))
        return 124
    except Exception as e:
        print(f"❌ Error ejecutando comando {args}: {e}")
        FAILED_STEPS.append((" ".join(args), 1))
        return 1

# 0. Ejecutar Migraciones de Base de Datos
print("\n[0/5] 🛠️ Ejecutando Migraciones de Base de Datos...")
run_cmd([python_bin, "consolidate_production_schema.py"])

# 1. Ejecutar el Scraper Internacional (WWR, Remotive, JobFluent, RemoteOK, WorkingNomads, Himalayas, Python.org)
print("\n[1/5] 🌎 Ejecutando Scrapers Internacionales (main.py)...")
exit_code = run_cmd([python_bin, "main.py"], timeout_sec=600)
if exit_code != 0:
    print("⚠️ Advertencia: Algún scraper internacional terminó con errores.")

# 2. Ejecutar el Scraper de Tecnoempleo (Nacional España - Scrapy)
print("\n[2/5] 🇪🇸 Ejecutando Tecnoempleo Scraper (scrapy crawl job_spider)...")
scrapy_bin = "venv/bin/scrapy" if os.path.exists("venv/bin/scrapy") else "scrapy"
exit_code = run_cmd([scrapy_bin, "crawl", "job_spider"], timeout_sec=600)
if exit_code != 0:
    print("⚠️ Advertencia: Tecnoempleo Scraper (Scrapy) terminó con errores.")

# 3. Ejecutar el Scraper de Stratos (Nacional España)
print("\n[3/5] 🇪🇸 Ejecutando Stratos Scraper (scraper_infoempleo.py)...")
exit_code = run_cmd([python_bin, "scraper_infoempleo.py"])
if exit_code != 0:
    print("⚠️ Advertencia: Stratos Scraper terminó con errores.")

# 4. Enviar Alertas a Telegram
# (Revisa la BD en busca de ofertas creadas en las últimas 7 horas y las envía)
print("\n[4/5] 📲 Enviando notificaciones a Telegram (telegram_bot.py)...")
exit_code = run_cmd([python_bin, "telegram_bot.py"])
if exit_code != 0:
    print("⚠️ Advertencia: Telegram bot terminó con errores.")

# 4.1. Enviar Digest Diario a Telegram
print("\n[4.1/7] 📊 Enviando digest diario a Telegram (telegram_digest.py)...")
exit_code = run_cmd([python_bin, "telegram_digest.py"])
if exit_code != 0:
    print("⚠️ Advertencia: Telegram digest terminó con errores.")

if os.getenv("ENABLE_SOCIAL_BOTS", "false").strip().lower() == "true":
    # 4.5. Publicar en LinkedIn
    print("\n[4.5/7] 💼 Publicando ofertas en LinkedIn (linkedin_bot.py)...")
    exit_code = run_cmd([python_bin, "linkedin_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: LinkedIn bot terminó con errores.")

    # 4.7. Publicar en Mastodon
    print("\n[4.7/7] 🐘 Publicando ofertas en Mastodon (mastodon_bot.py)...")
    exit_code = run_cmd([python_bin, "mastodon_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: Mastodon bot terminó con errores.")

    # 4.8. Publicar en Pinterest
    print("\n[4.8/7] 📌 Publicando ofertas en Pinterest (pinterest_bot.py)...")
    exit_code = run_cmd([python_bin, "pinterest_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: Pinterest bot terminó con errores.")

    # 4.9. Publicar en Threads (Meta)
    print("\n[4.9/7] 🧵 Publicando ofertas en Threads (threads_bot.py)...")
    exit_code = run_cmd([python_bin, "threads_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: Threads bot terminó con errores.")

    # 4.10. Publicar en YouTube Shorts
    print("\n[4.10/7] 🎬 Publicando ofertas en YouTube Shorts (youtube_shorts_bot.py)...")
    exit_code = run_cmd([python_bin, "youtube_shorts_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: YouTube Shorts bot terminó con errores.")

    # 4.11. Publicar en TikTok (video short)
    print("\n[4.11/7] 📱 Publicando ofertas en TikTok (tiktok_bot.py)...")
    exit_code = run_cmd([python_bin, "tiktok_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: TikTok bot terminó con errores.")

    # 4.12. Publicar en Bluesky (AT Protocol)
    print("\n[4.12/7] 🦋 Publicando ofertas en Bluesky (bluesky_bot.py)...")
    exit_code = run_cmd([python_bin, "bluesky_bot.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: Bluesky bot terminó con errores.")
else:
    print("\n[4.5-4.12] ⏸️ Bots sociales secundarios omitidos (ENABLE_SOCIAL_BOTS != 'true').")

# 5. Indexar en Google y Bing/Seznam (IndexNow)
print("\n[5/7] 🔍 Enviando nuevas ofertas a Google Indexing API e IndexNow (index_new_jobs.py)...")
exit_code = run_cmd([python_bin, "index_new_jobs.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de indexación terminó con errores.")

# 5.6 Auditoría de Indexación y Search Console (sin duplicar alerta Telegram gestionada por watchdog_maintainer)
print("\n[5.6/7] 🔍 Auditando salud de indexación (monitor_search_console.py)...")
run_cmd([python_bin, "monitor_search_console.py", "--no-telegram"])

# 6. Desactivar y Desindexar ofertas expiradas (>45 días)
print("\n[6/7] 🧹 Limpiando y desindexando ofertas expiradas (deactivate_expired_jobs.py)...")
exit_code = run_cmd([python_bin, "deactivate_expired_jobs.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de limpieza de expirados terminó con errores.")

# 6.1 Recalcular métricas SEO programáticas (seo_category_metrics)
print("\n[6.1/7] 📊 Recalculando métricas pSEO (build_seo_metrics.py)...")
exit_code = run_cmd([python_bin, "build_seo_metrics.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de métricas pSEO terminó con errores.")

# 7. Enviar Alertas Personalizadas por Email
print("\n[7/7] 📧 Enviando alertas personalizadas de empleo (send_custom_alerts.py)...")
exit_code = run_cmd([python_bin, "send_custom_alerts.py"])
if exit_code != 0:
    print("⚠️ Advertencia: Las alertas personalizadas terminaron con errores.")

# 7.1. Procesar Onboarding de Email (2 pasos)
print("\n[7.1/7] 📧 Procesando Onboarding de Email (send_welcome_onboarding.py)...")
exit_code = run_cmd([python_bin, "send_welcome_onboarding.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de onboarding terminó con errores.")

# 7.1.1. Procesar Reactivación y Limpieza de Email (Suscriptores Inactivos)
print("\n[7.1.1/7] 📧 Procesando Reactivación y Limpieza (send_reactivation.py)...")
exit_code = run_cmd([python_bin, "send_reactivation.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de reactivación terminó con errores.")

# 7.2. Enviar Alertas de Ofertas Destacadas al Instante
print("\n[7.2/7] 🚨 Enviando alertas de ofertas destacadas (send_instant_featured_alerts.py)...")
exit_code = run_cmd([python_bin, "send_instant_featured_alerts.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de alertas destacadas terminó con errores.")

# 7.3. Enviar Notificaciones Push
print("\n[7.3/7] 🔔 Enviando notificaciones push (send_push_notifications.py)...")
exit_code = run_cmd([python_bin, "send_push_notifications.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de notificaciones push terminó con errores.")

# 7.4. Generar Artículo de Blog Semanal (Gemini + SEO)
print("\n[7.4/7] ✍️ Comprobando y generando post de blog semanal (generate_weekly_article.py)...")
exit_code = run_cmd([python_bin, "generate_weekly_article.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de generación de blog semanal terminó con errores o no está configurado.")

# 7.4.1. Revalidar Artículos Evergreen Antiguos
print("\n[7.4.1/9] 🔄 Revalidando artículos evergreen antiguos (refresh_old_articles.py)...")
exit_code = run_cmd([python_bin, "refresh_old_articles.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de revalidación evergreen terminó con errores.")

# 7.5. Generar Artículo de Tendencias Semanal desde la BD
print("\n[7.5/9] 📈 Generando artículo de tendencias de empleo tech (generate_trends_post.py)...")
exit_code = run_cmd([python_bin, "generate_trends_post.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de tendencias semanales terminó con errores.")

# 7.5.1. Generar Press Release (datos exclusivos, desactivado salvo ENABLE_PRESS_RELEASE=true)
if os.getenv("ENABLE_PRESS_RELEASE", "false").lower() == "true":
    print("\n[7.5.1/9] 📰 Generando press release (generate_press_release.py)...")
    exit_code = run_cmd([python_bin, "generate_press_release.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: El script de press release terminó con errores.")
else:
    print("\n[7.5.1/9] ⏭️ generate_press_release omitido (ENABLE_PRESS_RELEASE != true).")

# 7.5.2. Generar Noticia de Actualidad IT (Google News feed)
print("\n[7.5.2/9] 📰 Generando noticia IT diaria para Google News (generate_news_post.py)...")
exit_code = run_cmd([python_bin, "generate_news_post.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de noticias IT terminó con errores.")

# 7.5.3. Generar Guion de Podcast Semanal (desactivado salvo ENABLE_PODCAST_SCRIPT=true)
if os.getenv("ENABLE_PODCAST_SCRIPT", "false").lower() == "true":
    print("\n[7.5.3/9] 🎙️ Generando guion de podcast semanal (generate_podcast_script.py)...")
    exit_code = run_cmd([python_bin, "generate_podcast_script.py"])
    if exit_code != 0:
        print("⚠️ Advertencia: El script de podcast terminó con errores.")
else:
    print("\n[7.5.3/9] ⏭️ generate_podcast_script omitido (ENABLE_PODCAST_SCRIPT != true).")

# 7.5.4. Generar Informe del Mercado IT
print("\n[7.5.4/9] 📊 Generando informe del mercado IT (generate_market_report.py)...")
exit_code = run_cmd([python_bin, "generate_market_report.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de informe del mercado IT terminó con errores.")

# 7.6. Enviar Recordatorios de Racha (Usuarios a punto de perder su racha diaria)
print("\n[7.6/9] 🔥 Enviando recordatorios de racha (send_streak_reminder.py)...")
exit_code = run_cmd([python_bin, "send_streak_reminder.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de recordatorios de racha terminó con errores.")

# 7.7. Enviar Recordatorios de Ofertas Guardadas (48h después de guardar)
print("\n[7.7/9] ⭐ Enviando recordatorios de ofertas guardadas (send_saved_jobs_reminder.py)...")
exit_code = run_cmd([python_bin, "send_saved_jobs_reminder.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de recordatorios de ofertas guardadas terminó con errores.")

# 7.8. Enviar Notificaciones de Referidos
print("\n[7.8/9] 👥 Enviando notificaciones de referidos (send_referral_notifications.py)...")
exit_code = run_cmd([python_bin, "send_referral_notifications.py"])
if exit_code != 0:
    print("⚠️ Advertencia: El script de notificaciones de referidos terminó con errores.")

print("\n===============================================")
if FAILED_STEPS:
    summary = ", ".join(f"{cmd} (exit {code})" for cmd, code in FAILED_STEPS)
    print(f"⚠️ PROCESO FINALIZADO CON {len(FAILED_STEPS)} PASO(S) FALLIDO(S): {summary}")
    sys.exit(1)
print("✅ PROCESO COMPLETADO. El sistema descansa.")
