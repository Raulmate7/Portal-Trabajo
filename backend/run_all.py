import argparse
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
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from logic.runtime_paths import get_runtime_dir

PHASE_TIMEOUTS: dict[str, int] = {
    "migrations": 180,
    "ingest": 600,
    "ingest_national": 240,
    "notify": 420,
    "social": 180,
    "seo": 300,
    "editorial": 420,
}

FAILED_STEPS: list[tuple[str, int]] = []


def acquire_run_lock():
    """Lock exclusivo no bloqueante en runtime dir (SEC-064 / BACK-014)."""
    try:
        import fcntl
        lock_path = os.path.join(get_runtime_dir(), "portal_run_all.lock")
        lock_fh = open(lock_path, "w")
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return lock_fh
    except ImportError:
        return None
    except BlockingIOError:
        return False


def get_python_bins() -> tuple[str, str]:
    python_bin = "venv/bin/python3" if os.path.exists("venv/bin/python3") else "python3"
    scrapy_bin = "venv/bin/scrapy" if os.path.exists("venv/bin/scrapy") else "scrapy"
    return python_bin, scrapy_bin


def build_execution_plan(
    python_bin: str,
    scrapy_bin: str,
    *,
    with_migrations: bool = False,
    enable_social_bots: bool = False,
    enable_press_release: bool = False,
    enable_podcast_script: bool = False,
) -> list[dict]:
    """Construye plan modular de fases con timeouts diferenciados (M07-010)."""
    plan: list[dict] = []
    if with_migrations:
        plan.append({
            "phase": "migrations",
            "label": "[0] Migraciones DDL (opt-in)",
            "cmd": [python_bin, "consolidate_production_schema.py"],
            "timeout": PHASE_TIMEOUTS["migrations"],
        })

    plan.extend([
        {
            "phase": "ingest",
            "label": "[1] Scrapers Internacionales (main.py)",
            "cmd": [python_bin, "main.py"],
            "timeout": PHASE_TIMEOUTS["ingest"],
        },
        {
            "phase": "ingest",
            "label": "[2] Tecnoempleo Scraper (scrapy crawl job_spider)",
            "cmd": [scrapy_bin, "crawl", "job_spider"],
            "timeout": PHASE_TIMEOUTS["ingest"],
        },
        {
            "phase": "ingest",
            "label": "[3] Stratos Scraper (scraper_infoempleo.py)",
            "cmd": [python_bin, "scraper_infoempleo.py"],
            "timeout": PHASE_TIMEOUTS["ingest_national"],
        },
        {
            "phase": "notify",
            "label": "[4] Notificaciones Telegram (telegram_bot.py)",
            "cmd": [python_bin, "telegram_bot.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[4.1] Digest Diario Telegram (telegram_digest.py)",
            "cmd": [python_bin, "telegram_digest.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
    ])

    if enable_social_bots:
        for script in (
            "linkedin_bot.py",
            "mastodon_bot.py",
            "pinterest_bot.py",
            "threads_bot.py",
            "youtube_shorts_bot.py",
            "tiktok_bot.py",
            "bluesky_bot.py",
        ):
            plan.append({
                "phase": "social",
                "label": f"[social] {script}",
                "cmd": [python_bin, script],
                "timeout": PHASE_TIMEOUTS["social"],
            })

    plan.extend([
        {
            "phase": "seo",
            "label": "[5] Limpieza de Expirados (deactivate_expired_jobs.py)",
            "cmd": [python_bin, "deactivate_expired_jobs.py"],
            "timeout": PHASE_TIMEOUTS["seo"],
        },
        {
            "phase": "seo",
            "label": "[5.5] Indexación Google/IndexNow (index_new_jobs.py)",
            "cmd": [python_bin, "index_new_jobs.py"],
            "timeout": PHASE_TIMEOUTS["seo"],
        },
        {
            "phase": "seo",
            "label": "[5.6] Auditoría Indexación (monitor_search_console.py)",
            "cmd": [python_bin, "monitor_search_console.py", "--no-telegram"],
            "timeout": PHASE_TIMEOUTS["seo"],
        },
        {
            "phase": "seo",
            "label": "[6.1] Métricas pSEO (build_seo_metrics.py)",
            "cmd": [python_bin, "build_seo_metrics.py"],
            "timeout": PHASE_TIMEOUTS["seo"],
        },
        {
            "phase": "notify",
            "label": "[7] Alertas Personalizadas (send_custom_alerts.py)",
            "cmd": [python_bin, "send_custom_alerts.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.1] Onboarding Email (send_welcome_onboarding.py)",
            "cmd": [python_bin, "send_welcome_onboarding.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.1.1] Reactivación Email (send_reactivation.py)",
            "cmd": [python_bin, "send_reactivation.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.2] Alertas Instantáneas Destacadas (send_instant_featured_alerts.py)",
            "cmd": [python_bin, "send_instant_featured_alerts.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.3] Notificaciones Push (send_push_notifications.py)",
            "cmd": [python_bin, "send_push_notifications.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "editorial",
            "label": "[7.4] Artículo Semanal (generate_weekly_article.py)",
            "cmd": [python_bin, "generate_weekly_article.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        },
        {
            "phase": "editorial",
            "label": "[7.4.1] Revalidación Evergreen (refresh_old_articles.py)",
            "cmd": [python_bin, "refresh_old_articles.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        },
        {
            "phase": "editorial",
            "label": "[7.5] Artículo de Tendencias (generate_trends_post.py)",
            "cmd": [python_bin, "generate_trends_post.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        },
    ])

    if enable_press_release:
        plan.append({
            "phase": "editorial",
            "label": "[7.5.1] Press Release (generate_press_release.py)",
            "cmd": [python_bin, "generate_press_release.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        })

    plan.append({
        "phase": "editorial",
        "label": "[7.5.2] Noticia IT Diaria (generate_news_post.py)",
        "cmd": [python_bin, "generate_news_post.py"],
        "timeout": PHASE_TIMEOUTS["editorial"],
    })

    if enable_podcast_script:
        plan.append({
            "phase": "editorial",
            "label": "[7.5.3] Guion Podcast (generate_podcast_script.py)",
            "cmd": [python_bin, "generate_podcast_script.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        })

    plan.extend([
        {
            "phase": "editorial",
            "label": "[7.5.4] Informe Mercado IT (generate_market_report.py)",
            "cmd": [python_bin, "generate_market_report.py"],
            "timeout": PHASE_TIMEOUTS["editorial"],
        },
        {
            "phase": "notify",
            "label": "[7.6] Recordatorios de Racha (send_streak_reminder.py)",
            "cmd": [python_bin, "send_streak_reminder.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.7] Recordatorios Ofertas Guardadas (send_saved_jobs_reminder.py)",
            "cmd": [python_bin, "send_saved_jobs_reminder.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
        {
            "phase": "notify",
            "label": "[7.8] Notificaciones de Referidos (send_referral_notifications.py)",
            "cmd": [python_bin, "send_referral_notifications.py"],
            "timeout": PHASE_TIMEOUTS["notify"],
        },
    ])
    return plan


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


def main(argv: list[str] | None = None) -> int:
    os.chdir(_BACKEND_DIR)
    parser = argparse.ArgumentParser(description="Orquestador modular de ingesta, alertas y contenido.")
    parser.add_argument(
        "--with-migrations",
        action="store_true",
        default=os.getenv("RUN_SCHEMA_MIGRATIONS", "false").strip().lower() == "true",
        help="Ejecuta consolidate_production_schema.py antes de las fases (desactivado por defecto).",
    )
    parser.add_argument(
        "--phase",
        choices=("all", "migrations", "ingest", "notify", "social", "seo", "editorial"),
        default="all",
        help="Ejecuta únicamente una fase concreta del pipeline.",
    )
    args = parser.parse_args(argv)

    print("🚀 INICIANDO SISTEMA DE AGREGACIÓN DE EMPLEO...")
    print("===============================================")

    lock_res = acquire_run_lock()
    if lock_res is False:
        print("⚠️ Otra instancia de run_all.py ya está en ejecución. Saliendo para evitar race conditions.")
        return 0

    python_bin, scrapy_bin = get_python_bins()
    print(f"⚙️ Usando ejecutable: {python_bin}")

    if not args.with_migrations:
        print("\n[0] ⏭️ Migraciones DDL omitidas (M07-010; usa --with-migrations o RUN_SCHEMA_MIGRATIONS=true).")

    plan = build_execution_plan(
        python_bin,
        scrapy_bin,
        with_migrations=args.with_migrations,
        enable_social_bots=os.getenv("ENABLE_SOCIAL_BOTS", "false").strip().lower() == "true",
        enable_press_release=os.getenv("ENABLE_PRESS_RELEASE", "false").strip().lower() == "true",
        enable_podcast_script=os.getenv("ENABLE_PODCAST_SCRIPT", "false").strip().lower() == "true",
    )

    FAILED_STEPS.clear()
    for step in plan:
        if args.phase != "all" and step["phase"] != args.phase:
            continue
        print(f"\n{step['label']} (timeout={step['timeout']}s)...")
        exit_code = run_cmd(step["cmd"], timeout_sec=step["timeout"])
        if exit_code != 0:
            print(f"⚠️ Advertencia: {step['label']} terminó con código {exit_code}.")

    print("\n===============================================")
    if FAILED_STEPS:
        summary = ", ".join(f"{cmd} (exit {code})" for cmd, code in FAILED_STEPS)
        print(f"⚠️ PROCESO FINALIZADO CON {len(FAILED_STEPS)} PASO(S) FALLIDO(S): {summary}")
        return 1
    print("✅ PROCESO COMPLETADO. El sistema descansa.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
