---
title: Canales de Difusión Activos y Conectores Futuros
tags: [negocio, mensajeria, telegram, email, push]
updated: 2026-12-06
status: activo
---

# 📲 Canales de Difusión y Ventana de Notificaciones

Volver a [[00_INDICE]].

## 1. Canal Privado de Administración (Telegram Admin por Temas + DM 2FA)
- **Supergrupo privado con Temas (`TELEGRAM_ADMIN_GROUP_ID`):** Organiza las notificaciones en 6 secciones independientes mediante `message_thread_id` (con fallback automático a `TELEGRAM_ADMIN_ID` si no está configurado):
  1. `TELEGRAM_TOPIC_SECURITY` (**Crítico/P0 & Seguridad**): Caídas P0 24/7, `SECURITY_CRITICAL` (`securityLogger.ts`), errores de credenciales (`social_sanitize.py`) y hallazgos `sec_*` / `legal_*`.
  2. `TELEGRAM_TOPIC_BUSINESS` (**Negocio y Leads**): Nuevos candidatos de Talento Premium (sin PII) y solicitudes de publicación de empresas (`actions.ts`).
  3. `TELEGRAM_TOPIC_AGENTS` (**Oficina Agentes & Moderación**): Cuarentena IA (`offer_flagged_ai` con botones inline) y eventos operativos de agentes.
  4. `TELEGRAM_TOPIC_REPORTS` (**Resúmenes y Métricas**): Parte Diario (`13:00`) y Parte Semanal de métricas e ingresos (lunes).
  5. `TELEGRAM_TOPIC_DEPLOY` (**Despliegues CI/CD**): Resultados de deploy y auto-rollback desde `.github/workflows/deploy_server.yml`.
  6. `TELEGRAM_TOPIC_SEO` (**SEO y Search Console**): Alertas de `monitor_search_console.py` y actividad de `seo_writer` / `blog_pruner`.
- **Chat directo privado (`TELEGRAM_ADMIN_ID`):** Mantiene en exclusiva los códigos 2FA (`admin2fa.ts`) y sirve como identidad autorizada para comandos (`/status`, `/pause`, `/resume`, `/run`) y botones inline tanto en DM como en cualquier tema del supergrupo.
- **Entrega inmediata 24/7 en el Supergrupo (`TELEGRAM_ADMIN_GROUP_ID`):** Con el supergrupo configurado, `messenger` (cada 1 minuto) entrega de inmediato cualquier hallazgo o evento nuevo en su tema correspondiente sin esperar franja horaria (`sent_immediate`). Los resúmenes periódicos (Parte Diario a las `13:00` y Parte Semanal los lunes) mantienen su cadencia en `TELEGRAM_TOPIC_REPORTS`.
- **Fallback clásico DM:** Si `TELEGRAM_ADMIN_GROUP_ID` no está definido, se conserva la ventana diurna (`12:00 – 20:00`) con consolidación a las `12:00` y `20:00` y excepción nocturna solo para P0.

## 2. Canales Públicos y de Usuarios Activos
1. **Telegram público:** `telegram_bot.py` y `telegram_digest.py`.
2. **Email transaccional y alertas:** `mailer.py` (lunes 08:00), `send_custom_alerts.py`, `send_welcome_onboarding.py`, `send_reactivation.py`, `send_instant_featured_alerts.py`, `send_streak_reminder.py`, `send_saved_jobs_reminder.py`, `send_referral_notifications.py`.
   - **Regla RGPD obligatoria:** Excluir siempre `confirmed_at IS NULL`, `is_active = FALSE`, `email_suppression_list` y `users.email_notifications_enabled = FALSE`, usando tokens `v2.` (`tracking.py`).
3. **Web Push:** `send_push_notifications.py` (OneSignal).

## 3. Conectores Sociales Desacoplados (`is_enabled = FALSE`)
- LinkedIn (`linkedin_bot.py`), Bluesky (`bluesky_bot.py`), Mastodon (`mastodon_bot.py`), Pinterest (`pinterest_bot.py`), Threads (`threads_bot.py`), YouTube Shorts (`youtube_shorts_bot.py`), TikTok (`tiktok_bot.py`), Podcast (`generate_podcast_script.py`) y Notas de prensa (`generate_press_release.py`) quedan desactivados por defecto tras interfaz `SocialChannelAdapter` para evitar ruido y consumo de cuota hasta su activación comercial.
