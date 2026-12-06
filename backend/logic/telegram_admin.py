"""Enrutamiento centralizado de notificaciones Telegram Admin por Temas (Topics)."""

from __future__ import annotations

import os
from typing import Any

import requests

from logic.privacy import redact_secrets


ADMIN_TOPICS: dict[str, tuple[str, str]] = {
    "security": ("TELEGRAM_TOPIC_SECURITY", "🚨 Crítico y Seguridad"),
    "business": ("TELEGRAM_TOPIC_BUSINESS", "💼 Negocio y Leads"),
    "agents": ("TELEGRAM_TOPIC_AGENTS", "🤖 Oficina Agentes"),
    "reports": ("TELEGRAM_TOPIC_REPORTS", "📊 Resúmenes y Métricas"),
    "deploy": ("TELEGRAM_TOPIC_DEPLOY", "🚀 Despliegues CI/CD"),
    "seo": ("TELEGRAM_TOPIC_SEO", "🔍 SEO y Search Console"),
}


def get_telegram_token() -> str:
    """Devuelve el token del bot desde TELEGRAM_TOKEN (con fallback a TELEGRAM_BOT_TOKEN)."""
    return (os.getenv("TELEGRAM_TOKEN") or os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()


def is_instant_group_delivery_enabled() -> bool:
    """Indica si los hallazgos deben enviarse de inmediato 24/7 al Supergrupo sin esperar franja."""
    override = os.getenv("TELEGRAM_INSTANT_DELIVERY", "").strip().lower()
    if override in ("1", "true", "yes", "on"):
        return True
    if override in ("0", "false", "no", "off"):
        return False
    return bool(os.getenv("TELEGRAM_ADMIN_GROUP_ID", "").strip())


def resolve_topic_for_agent(agent_key: str, severity: str = "info", event_type: str = "") -> str:
    """Determina la sección (topic) adecuada para un evento o agente."""
    ag = (agent_key or "").strip().lower()
    sev = (severity or "info").strip().lower()
    ev = (event_type or "").strip().lower()

    if (
        sev == "critical_p0"
        or ag.startswith(("sec_", "legal_"))
        or ev in ("portal_outage_p0", "security_critical", "credential_error")
    ):
        return "security"
    if ag in ("seo_writer", "seo_pruner", "blog_pruner") or ag.startswith("seo_") or "seo" in ev:
        return "seo"
    if ev in ("daily_digest_sent", "weekly_metrics_digest_sent"):
        return "reports"
    return "agents"


def resolve_admin_destination(
    fallback_admin_id: str | None = None,
    *,
    topic: str | None = None,
    chat_id_override: str | int | None = None,
    thread_id_override: int | None = None,
) -> tuple[str, int | None]:
    """Resuelve (chat_id, message_thread_id) para un tema dado con fallback seguro al DM."""
    if chat_id_override is not None and str(chat_id_override).strip():
        return str(chat_id_override).strip(), thread_id_override

    group_id = os.getenv("TELEGRAM_ADMIN_GROUP_ID", "").strip()
    if group_id and topic and topic in ADMIN_TOPICS:
        env_key = ADMIN_TOPICS[topic][0]
        raw_thread = os.getenv(env_key, "").strip()
        if raw_thread.isdigit() and int(raw_thread) > 0:
            return group_id, int(raw_thread)

    dm_id = (fallback_admin_id if fallback_admin_id is not None else os.getenv("TELEGRAM_ADMIN_ID", "")).strip()
    return dm_id, None


def send_telegram_admin_message_with_id(
    token: str,
    chat_id: str,
    text_html: str,
    *,
    reply_markup: dict[str, Any] | None = None,
    message_thread_id: int | None = None,
    parse_mode: str | None = "HTML",
    timeout: int = 10,
) -> tuple[bool, int | None]:
    """Envía un mensaje a Telegram Admin y devuelve (ok, message_id) sin exponer secretos."""
    if not token or not chat_id:
        return False, None

    payload: dict[str, Any] = {
        "chat_id": str(chat_id).strip(),
        "text": str(text_html)[:4000],
        "disable_web_page_preview": True,
    }
    if parse_mode:
        payload["parse_mode"] = parse_mode
    if reply_markup:
        payload["reply_markup"] = reply_markup
    if message_thread_id is not None:
        payload["message_thread_id"] = int(message_thread_id)

    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json=payload,
            timeout=timeout,
        )
        if resp.status_code != 200:
            return False, None
        data = resp.json()
        if not bool(data.get("ok")):
            return False, None
        raw_msg_id = (data.get("result") or {}).get("message_id")
        msg_id = int(raw_msg_id) if raw_msg_id is not None else None
        return True, msg_id
    except Exception as exc:
        _ = redact_secrets(str(exc))
        return False, None


def send_telegram_admin_message(
    token: str,
    chat_id: str,
    text_html: str,
    *,
    reply_markup: dict[str, Any] | None = None,
    message_thread_id: int | None = None,
    parse_mode: str | None = "HTML",
    timeout: int = 10,
) -> bool:
    """Envía un mensaje a Telegram Admin (DM o tema de supergrupo) sin exponer secretos en errores."""
    ok, _msg_id = send_telegram_admin_message_with_id(
        token,
        chat_id,
        text_html,
        reply_markup=reply_markup,
        message_thread_id=message_thread_id,
        parse_mode=parse_mode,
        timeout=timeout,
    )
    return ok


def delete_telegram_admin_message(
    token: str,
    chat_id: str | int,
    message_id: int,
    *,
    timeout: int = 10,
) -> bool:
    """Elimina un mensaje previo en Telegram Admin (best-effort, sin exponer secretos)."""
    clean_token = (token or "").strip()
    clean_chat = str(chat_id or "").strip()
    if not clean_token or not clean_chat or not message_id:
        return False
    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{clean_token}/deleteMessage",
            json={"chat_id": clean_chat, "message_id": int(message_id)},
            timeout=timeout,
        )
        return resp.status_code == 200 and bool(resp.json().get("ok"))
    except Exception as exc:
        _ = redact_secrets(str(exc))
        return False


def notify_telegram_topic(
    topic: str,
    text_html: str,
    *,
    token: str | None = None,
    fallback_admin_id: str | None = None,
    reply_markup: dict[str, Any] | None = None,
    parse_mode: str | None = "HTML",
    timeout: int = 10,
) -> bool:
    """Atajo de alto nivel para enviar una alerta a una sección concreta con fallback al DM."""
    bot_token = (token or get_telegram_token()).strip()
    target_chat_id, thread_id = resolve_admin_destination(fallback_admin_id, topic=topic)
    return send_telegram_admin_message(
        bot_token,
        target_chat_id,
        text_html,
        reply_markup=reply_markup,
        message_thread_id=thread_id,
        parse_mode=parse_mode,
        timeout=timeout,
    )
