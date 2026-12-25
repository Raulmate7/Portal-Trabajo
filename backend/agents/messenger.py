"""Agente 8: Mensajero y Difusión (messenger) — Ventana Telegram 12:00-20:00, comandos Admin y canales."""

from __future__ import annotations

import html
import json
import os
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import requests

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import build_agent_database_url, cleanup_resolved_telegram_messages, record_agent_event
from logic.telegram_admin import (
    ADMIN_TOPICS,
    get_telegram_token,
    is_instant_group_delivery_enabled,
    resolve_admin_destination,
    resolve_topic_for_agent,
    send_telegram_admin_message,
    send_telegram_admin_message_with_id,
    split_telegram_html_chunks,
)


MADRID_TZ = ZoneInfo("Europe/Madrid")
BACKEND_DIR = Path(__file__).resolve().parents[1]
WINDOW_START_HOUR = 12
WINDOW_END_HOUR = 20  # Activo de 12:00 a 19:59:59 Europe/Madrid
QUEUED_DIGEST_HOURS = (12, 20)
QUEUED_DIGEST_WINDOW_MINUTES = 15  # Margen de entrega en 12:00-12:14 y 20:00-20:14 Europe/Madrid


@dataclass(frozen=True)
class SocialChannelAdapter:
    """Adaptador desacoplado para canales sociales futuros (apagados por defecto)."""

    key: str
    script_name: str
    is_enabled: bool = False


OPTIONAL_SOCIAL_ADAPTERS: tuple[SocialChannelAdapter, ...] = (
    SocialChannelAdapter("linkedin", "linkedin_bot.py", is_enabled=False),
    SocialChannelAdapter("bluesky", "bluesky_bot.py", is_enabled=False),
    SocialChannelAdapter("mastodon", "mastodon_bot.py", is_enabled=False),
    SocialChannelAdapter("pinterest", "pinterest_bot.py", is_enabled=False),
    SocialChannelAdapter("threads", "threads_bot.py", is_enabled=False),
    SocialChannelAdapter("youtube_shorts", "youtube_shorts_bot.py", is_enabled=False),
    SocialChannelAdapter("tiktok", "tiktok_bot.py", is_enabled=False),
    SocialChannelAdapter("podcast", "generate_podcast_script.py", is_enabled=False),
    SocialChannelAdapter("press_release", "generate_press_release.py", is_enabled=False),
)


def is_in_active_window(now_madrid: datetime | None = None) -> bool:
    """Devuelve True solo dentro de la ventana 12:00-20:00 Europe/Madrid."""
    dt = now_madrid or datetime.now(MADRID_TZ)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=MADRID_TZ)
    else:
        dt = dt.astimezone(MADRID_TZ)
    return WINDOW_START_HOUR <= dt.hour < WINDOW_END_HOUR


def get_due_queued_digest_slot(now_madrid: datetime | None = None) -> tuple[str, str] | None:
    """Devuelve (slot_key, label) solo en las dos entregas diarias de cola (12:00 y 20:00 Europe/Madrid)."""
    dt = now_madrid or datetime.now(MADRID_TZ)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=MADRID_TZ)
    else:
        dt = dt.astimezone(MADRID_TZ)
    if dt.hour in QUEUED_DIGEST_HOURS and 0 <= dt.minute < QUEUED_DIGEST_WINDOW_MINUTES:
        label = f"{dt.hour:02d}:00"
        return f"{dt.date().isoformat()}_{label}", label
    return None


def send_telegram_admin(
    token: str,
    admin_chat_id: str,
    text_html: str,
    reply_markup: dict[str, Any] | None = None,
    message_thread_id: int | None = None,
) -> bool:
    return send_telegram_admin_message(
        token,
        admin_chat_id,
        text_html,
        reply_markup=reply_markup,
        message_thread_id=message_thread_id,
    )


_ORIGINAL_SEND_TELEGRAM_ADMIN = send_telegram_admin


def _send_telegram_with_ref(
    token: str,
    admin_chat_id: str,
    text_html: str,
    reply_markup: dict[str, Any] | None = None,
    message_thread_id: int | None = None,
) -> tuple[bool, str | None, int | None]:
    """Envía mensaje y devuelve (ok, chat_id, message_id), respetando mocks de tests sobre send_telegram_admin."""
    kwargs: dict[str, Any] = {}
    if reply_markup is not None:
        kwargs["reply_markup"] = reply_markup
    if message_thread_id is not None:
        kwargs["message_thread_id"] = message_thread_id
    if send_telegram_admin is not _ORIGINAL_SEND_TELEGRAM_ADMIN:
        ok = bool(send_telegram_admin(token, admin_chat_id, text_html, **kwargs))
        return ok, (str(admin_chat_id).strip() if ok and admin_chat_id else None), None
    ok, msg_id = send_telegram_admin_message_with_id(token, admin_chat_id, text_html, **kwargs)
    return ok, (str(admin_chat_id).strip() if ok and admin_chat_id else None), msg_id


class MessengerAgent(BaseAgentRunner):
    """Gestiona Telegram Admin (12-20h + silencio nocturno salvo P0), comandos y canales activos."""

    agent_key = "messenger"
    lock_ttl_seconds = 1200
    default_max_runs_per_day = 2000  # Polling continuo + triggers

    def _send_to_topic_with_ref(
        self,
        token: str,
        admin_id: str,
        text_html: str,
        *,
        topic: str | None = None,
        reply_markup: dict[str, Any] | None = None,
        chat_id_override: str | int | None = None,
        thread_id_override: int | None = None,
    ) -> tuple[bool, str | None, int | None]:
        target_chat_id, thread_id = resolve_admin_destination(
            admin_id,
            topic=topic,
            chat_id_override=chat_id_override,
            thread_id_override=thread_id_override,
        )
        kwargs: dict[str, Any] = {}
        if reply_markup is not None:
            kwargs["reply_markup"] = reply_markup
        if thread_id is not None:
            kwargs["message_thread_id"] = thread_id
        return _send_telegram_with_ref(token, target_chat_id, text_html, **kwargs)

    def _send_to_topic(
        self,
        token: str,
        admin_id: str,
        text_html: str,
        *,
        topic: str | None = None,
        reply_markup: dict[str, Any] | None = None,
        chat_id_override: str | int | None = None,
        thread_id_override: int | None = None,
    ) -> bool:
        ok, _chat_id, _msg_id = self._send_to_topic_with_ref(
            token,
            admin_id,
            text_html,
            topic=topic,
            reply_markup=reply_markup,
            chat_id_override=chat_id_override,
            thread_id_override=thread_id_override,
        )
        return ok

    def _run_legacy_channel(self, script_name: str, env: dict[str, str], timeout_sec: int = 120) -> tuple[bool, str]:
        python_bin = str(BACKEND_DIR / "venv" / "bin" / "python3")
        if not os.path.exists(python_bin):
            python_bin = sys.executable
        try:
            proc = subprocess.run(
                [python_bin, script_name],
                cwd=str(BACKEND_DIR),
                env=env,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
                check=False,
            )
            if proc.returncode == 0:
                return True, "ok"
            return False, (proc.stderr or proc.stdout or f"exit {proc.returncode}")[-240:]
        except subprocess.TimeoutExpired:
            return False, f"timeout>{timeout_sec}s"
        except Exception as exc:
            return False, str(exc)[:180]

    def _process_admin_commands(self, context: AgentContext, token: str, admin_id: str) -> int:
        if not token or not admin_id:
            return 0
        offset = int(context.config.get("telegram_update_offset", 0) or 0)
        try:
            resp = requests.get(
                f"https://api.telegram.org/bot{token}/getUpdates",
                params={"offset": offset, "timeout": 1, "limit": 20},
                timeout=6,
            )
            data = resp.json()
        except Exception:
            return 0

        if not data.get("ok"):
            return 0

        updates = data.get("result") or []
        if not updates:
            return 0

        handled = 0
        max_update_id = offset - 1
        python_bin = str(BACKEND_DIR / "venv" / "bin" / "python3")
        if not os.path.exists(python_bin):
            python_bin = sys.executable

        for upd in updates:
            uid = int(upd.get("update_id", 0))
            if uid > max_update_id:
                max_update_id = uid

            cb = upd.get("callback_query")
            if cb:
                cb_sender = str((cb.get("from") or {}).get("id") or "")
                cb_data = str(cb.get("data") or "")
                cb_msg = cb.get("message") or {}
                cb_chat_id = (cb_msg.get("chat") or {}).get("id")
                cb_thread_id = cb_msg.get("message_thread_id")

                if cb_sender == str(admin_id).strip() and cb_data.startswith("cb_resume:"):
                    target_agent = cb_data.split(":", 1)[1].strip().lower()
                    with context.conn.cursor() as cur:
                        cur.execute(
                            "UPDATE agent_registry SET is_enabled = TRUE, status = 'idle', consecutive_failures = 0 WHERE agent_key = %s",
                            (target_agent,),
                        )
                        changed = cur.rowcount
                    cb_reply = f"▶️ Circuit breaker reiniciado en {target_agent}" if changed else f"❓ Agente desconocido: {target_agent}"
                    try:
                        requests.post(
                            f"https://api.telegram.org/bot{token}/answerCallbackQuery",
                            json={"callback_query_id": cb.get("id"), "text": cb_reply},
                            timeout=6,
                        )
                    except Exception:
                        pass
                    self._send_to_topic(
                        token,
                        admin_id,
                        f"{cb_reply}",
                        topic="agents",
                        chat_id_override=cb_chat_id,
                        thread_id_override=cb_thread_id,
                    )
                    handled += 1
                    continue

                if cb_sender == str(admin_id).strip() and cb_data.startswith("ev_resolve:"):
                    raw_ev_id = cb_data.split(":", 1)[1].strip()
                    if raw_ev_id.isdigit():
                        ev_num = int(raw_ev_id)
                        with context.conn.cursor() as cur:
                            cur.execute(
                                "UPDATE agent_events SET review_status = 'approved' WHERE id = %s AND review_status = 'pending'",
                                (ev_num,),
                            )
                        cleanup_resolved_telegram_messages(context.conn, [ev_num])
                        cb_reply = f"✅ Incidencia #{ev_num} resuelta."
                    else:
                        cb_reply = "❌ ID de incidencia inválido."
                    try:
                        requests.post(
                            f"https://api.telegram.org/bot{token}/answerCallbackQuery",
                            json={"callback_query_id": cb.get("id"), "text": cb_reply},
                            timeout=6,
                        )
                    except Exception:
                        pass
                    self._send_to_topic(
                        token,
                        admin_id,
                        cb_reply,
                        topic="agents",
                        chat_id_override=cb_chat_id,
                        thread_id_override=cb_thread_id,
                    )
                    handled += 1
                    continue

                if cb_sender == str(admin_id).strip() and (
                    cb_data.startswith("flagged_approve:") or cb_data.startswith("flagged_reject:")
                ):
                    action_kind, target_job_id = cb_data.split(":", 1)
                    if action_kind == "flagged_approve":
                        resolved_ev_ids: list[int] = []
                        with context.conn.cursor() as cur:
                            cur.execute(
                                """
                                SELECT id FROM agent_events
                                WHERE event_type = 'offer_flagged_ai'
                                  AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = %s
                                """,
                                (target_job_id,),
                            )
                            resolved_ev_ids = [int(r[0]) for r in (cur.fetchall() or []) if r and r[0] is not None]
                            cur.execute(
                                "UPDATE jobs SET is_active = 1, moderation_status = 'manual_approved' WHERE id = %s",
                                (target_job_id,),
                            )
                            cur.execute(
                                """
                                UPDATE agent_events SET review_status = 'approved'
                                WHERE event_type = 'offer_flagged_ai'
                                  AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = %s
                                """,
                                (target_job_id,),
                            )
                        cleanup_resolved_telegram_messages(context.conn, resolved_ev_ids)
                        try:
                            from agents.scout import trigger_internal_revalidate

                            trigger_internal_revalidate(["/", "/trabajos/informatica-tecnologia", "/sitemaps/jobs-today.xml"])
                        except Exception:
                            pass
                        cb_reply = "✅ Oferta aprobada manualmente y publicada."
                    else:
                        resolved_ev_ids = []
                        with context.conn.cursor() as cur:
                            cur.execute(
                                """
                                SELECT id FROM agent_events
                                WHERE event_type = 'offer_flagged_ai'
                                  AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = %s
                                """,
                                (target_job_id,),
                            )
                            resolved_ev_ids = [int(r[0]) for r in (cur.fetchall() or []) if r and r[0] is not None]
                            cur.execute(
                                "UPDATE jobs SET is_active = 0, moderation_status = 'manual_rejected' WHERE id = %s",
                                (target_job_id,),
                            )
                            cur.execute(
                                """
                                UPDATE agent_events SET review_status = 'rejected'
                                WHERE event_type = 'offer_flagged_ai'
                                  AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = %s
                                """,
                                (target_job_id,),
                            )
                        cleanup_resolved_telegram_messages(context.conn, resolved_ev_ids)
                        cb_reply = "🗑️ Oferta descartada en moderación."
                    try:
                        requests.post(
                            f"https://api.telegram.org/bot{token}/answerCallbackQuery",
                            json={"callback_query_id": cb.get("id"), "text": cb_reply},
                            timeout=6,
                        )
                    except Exception:
                        pass
                    cb_msg = cb.get("message") or {}
                    cb_chat_id = (cb_msg.get("chat") or {}).get("id")
                    cb_thread_id = cb_msg.get("message_thread_id")
                    self._send_to_topic(
                        token,
                        admin_id,
                        f"{cb_reply} (<code>{html.escape(target_job_id)}</code>)",
                        topic="agents",
                        chat_id_override=cb_chat_id,
                        thread_id_override=cb_thread_id,
                    )
                    handled += 1
                continue

            msg = upd.get("message") or {}
            sender_id = str((msg.get("from") or {}).get("id") or (msg.get("chat") or {}).get("id") or "")
            text = (msg.get("text") or "").strip()
            if sender_id != str(admin_id).strip() or not text.startswith("/"):
                continue

            msg_chat_id = (msg.get("chat") or {}).get("id")
            msg_thread_id = msg.get("message_thread_id")
            parts = text.split()
            cmd = parts[0].split("@")[0].lower()
            arg = parts[1].strip().lower() if len(parts) > 1 else ""

            if cmd == "/status":
                with context.conn.cursor() as cur:
                    cur.execute(
                        "SELECT agent_key, status, is_enabled, consecutive_failures, level FROM agent_registry ORDER BY agent_key"
                    )
                    rows = cur.fetchall()
                    cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE")
                    active_jobs = int(cur.fetchone()[0] or 0)
                lines = [f"📊 <b>Oficina 24/7 — {active_jobs} ofertas activas</b>"]
                for k, st, en, fails, lvl in rows:
                    flag = "🟢" if en and st in ("idle", "running", "sleeping") else ("⏸️" if not en else "🔴")
                    lines.append(f"{flag} <code>{html.escape(str(k))}</code> · {html.escape(str(st))} (Nv.{lvl}, fallos:{fails})")
                self._send_to_topic(
                    token,
                    admin_id,
                    "\n".join(lines),
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/pause" and arg:
                with context.conn.cursor() as cur:
                    cur.execute("UPDATE agent_registry SET is_enabled = FALSE WHERE agent_key = %s", (arg,))
                    changed = cur.rowcount
                reply = f"⏸️ Agente <code>{html.escape(arg)}</code> pausado." if changed else f"❓ Agente desconocido: <code>{html.escape(arg)}</code>"
                self._send_to_topic(
                    token,
                    admin_id,
                    reply,
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/resume" and arg:
                with context.conn.cursor() as cur:
                    cur.execute(
                        "UPDATE agent_registry SET is_enabled = TRUE, status = 'idle', consecutive_failures = 0 WHERE agent_key = %s",
                        (arg,),
                    )
                    changed = cur.rowcount
                reply = f"▶️ Agente <code>{html.escape(arg)}</code> reanudado." if changed else f"❓ Agente desconocido: <code>{html.escape(arg)}</code>"
                self._send_to_topic(
                    token,
                    admin_id,
                    reply,
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/run" and arg:
                with context.conn.cursor() as cur:
                    cur.execute("SELECT 1 FROM agent_registry WHERE agent_key = %s LIMIT 1", (arg,))
                    exists = cur.fetchone() is not None
                if exists:
                    record_agent_event(
                        context.conn,
                        str(arg),
                        "info",
                        "manual_run_requested",
                        f"Ejecución manual solicitada vía Telegram: {arg}",
                        details={
                            "component": f"manual_run:{arg}",
                            "trigger": "manual_telegram",
                            "agent_key": str(arg),
                            "force": False,
                        },
                        run_id=context.run_id,
                        requires_human_review=False,
                        telegram_delivery="not_needed",
                    )
                    self._send_to_topic(
                        token,
                        admin_id,
                        f"🚀 Ejecución de <code>{html.escape(arg)}</code> encolada en el supervisor.",
                        chat_id_override=msg_chat_id,
                        thread_id_override=msg_thread_id,
                    )
                else:
                    self._send_to_topic(
                        token,
                        admin_id,
                        f"❓ Agente desconocido: <code>{html.escape(arg)}</code>",
                        chat_id_override=msg_chat_id,
                        thread_id_override=msg_thread_id,
                    )
                handled += 1

            elif cmd == "/help":
                help_msg = (
                    "🤖 <b>Comandos Admin · Oficina 24/7</b>\n"
                    "• <code>/status</code> — Estado de agentes y vacantes\n"
                    "• <code>/budgets</code> — Cuotas LLM gratuitas hoy\n"
                    "• <code>/quarantine</code> — Pendientes de revisión\n"
                    "• <code>/diagnostico</code> — Chequeo en vivo sin PII\n"
                    "• <code>/run &lt;agent&gt;</code> · <code>/pause &lt;agent&gt;</code> · <code>/resume &lt;agent&gt;</code>\n"
                    "• <code>/resolve &lt;event_id&gt;</code> — Aprobar incidencia"
                )
                self._send_to_topic(
                    token,
                    admin_id,
                    help_msg,
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/budgets":
                today_madrid = datetime.now(MADRID_TZ).date().isoformat()
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT scope_key, used_requests, max_requests, used_tokens, max_tokens
                        FROM agent_daily_budgets
                        WHERE budget_date = %s AND scope_key LIKE 'llm:%%'
                        ORDER BY scope_key
                        """,
                        (today_madrid,),
                    )
                    b_rows = cur.fetchall() or []
                lines = [f"💳 <b>Cuotas LLM Hoy ({today_madrid})</b>"]
                if b_rows:
                    for sk, ur, mr, ut, mt in b_rows:
                        lines.append(f"• <code>{html.escape(str(sk).replace('llm:', ''))}</code>: {int(ur or 0)}/{int(mr or 0)} req · {int(ut or 0)}/{int(mt or 0)} tok")
                else:
                    lines.append("Sin consumo registrado hoy.")
                self._send_to_topic(
                    token,
                    admin_id,
                    "\n".join(lines),
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/quarantine":
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT id, title, company
                        FROM jobs
                        WHERE moderation_status IN ('pending_ai', 'flagged_ai')
                        ORDER BY created_at DESC
                        LIMIT 5
                        """
                    )
                    q_rows = cur.fetchall() or []
                    cur.execute(
                        """
                        SELECT id, agent_key, severity, title
                        FROM agent_events
                        WHERE requires_human_review = 1 AND review_status = 'pending'
                        ORDER BY id DESC
                        LIMIT 5
                        """
                    )
                    ev_rows = cur.fetchall() or []
                lines = ["📥 <b>Cola pendiente de revisión</b>"]
                if q_rows:
                    lines.append("<b>Ofertas en cuarentena:</b>")
                    for qid, qtitle, qcomp in q_rows:
                        lines.append(f"  - <code>{html.escape(str(qid))}</code> {html.escape(str(qtitle)[:50])} ({html.escape(str(qcomp)[:30])})")
                if ev_rows:
                    lines.append("<b>Eventos pendientes:</b>")
                    for eid, eag, esev, ettl in ev_rows:
                        lines.append(f"  - <code>#{eid}</code> [{html.escape(str(esev))}] {html.escape(str(eag))}: {html.escape(str(ettl)[:60])}")
                if not q_rows and not ev_rows:
                    lines.append("Bandeja limpia (0 pendientes).")
                self._send_to_topic(
                    token,
                    admin_id,
                    "\n".join(lines),
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

            elif cmd == "/diagnostico":
                try:
                    from agents.server_doctor import format_telegram_summary, run_diagnosis

                    report = run_diagnosis(since="60m")
                    diag_text = format_telegram_summary(report)
                except Exception as exc:
                    diag_text = f"⚠️ Error en diagnóstico local: <code>{html.escape(str(exc)[:140])}</code>"
                chunks = [diag_text[i:i + 3800] for i in range(0, len(diag_text), 3800)] or [diag_text]
                for chunk in chunks:
                    self._send_to_topic(
                        token,
                        admin_id,
                        chunk,
                        chat_id_override=msg_chat_id,
                        thread_id_override=msg_thread_id,
                    )
                handled += 1

            elif cmd == "/resolve" and arg.isdigit():
                ev_num = int(arg)
                with context.conn.cursor() as cur:
                    cur.execute(
                        "UPDATE agent_events SET review_status = 'approved' WHERE id = %s AND review_status = 'pending'",
                        (ev_num,),
                    )
                    changed = cur.rowcount
                if changed:
                    cleanup_resolved_telegram_messages(context.conn, [ev_num])
                    rep_msg = f"✅ Incidencia <code>#{ev_num}</code> marcada como resuelta."
                else:
                    rep_msg = f"ℹ️ Incidencia <code>#{ev_num}</code> no encontrada o ya resuelta."
                self._send_to_topic(
                    token,
                    admin_id,
                    rep_msg,
                    chat_id_override=msg_chat_id,
                    thread_id_override=msg_thread_id,
                )
                handled += 1

        if max_update_id >= offset:
            with context.conn.cursor() as cur:
                cur.execute(
                    "UPDATE agent_registry SET config_json = JSON_SET(COALESCE(config_json, JSON_OBJECT()), '$.telegram_update_offset', %s) WHERE agent_key = %s",
                    (int(max_update_id + 1), self.agent_key),
                )

        return handled

    def _flush_queued_events(
        self,
        context: AgentContext,
        token: str,
        admin_id: str,
        *,
        immediate: bool,
        slot_label: str = "",
    ) -> tuple[int, bool]:
        """Envía los eventos en cola agrupados por sección; devuelve (total_enviados, todo_ok)."""
        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, severity, agent_key, event_type, title, details_json
                FROM agent_events
                WHERE telegram_delivery = 'queued_window'
                  AND severity != 'critical_p0'
                  AND (requires_human_review = 0 OR review_status = 'pending')
                ORDER BY created_at ASC
                LIMIT 100
                """
            )
            queued_rows = cur.fetchall()

        if not queued_rows:
            return 0, True

        all_ok = True
        delivered_ev_ids: list[int] = []
        sent_refs: list[tuple[list[int], str, int]] = []
        dest_buckets: dict[tuple[str, int | None], dict[str, Any]] = {}
        dest_order: list[tuple[str, int | None]] = []

        for ev_id, sev, ag, ev_type, ttl, raw_details in queued_rows:
            if ev_type == "offer_flagged_ai":
                details = {}
                if raw_details:
                    try:
                        details = json.loads(raw_details) if isinstance(raw_details, str) else dict(raw_details)
                    except Exception:
                        details = {}
                jid = str(details.get("job_id") or "")
                reason = str(details.get("reason") or "Revisión manual sugerida")
                if jid:
                    markup = {
                        "inline_keyboard": [[
                            {"text": "✅ Aprobar igualmente", "callback_data": f"flagged_approve:{jid}"},
                            {"text": "🗑️ Descartar", "callback_data": f"flagged_reject:{jid}"},
                        ]]
                    }
                    ok_flag, flag_chat_id, flag_msg_id = self._send_to_topic_with_ref(
                        token,
                        admin_id,
                        f"⚠️ <b>Cuarentena IA (posible falso negativo)</b>\n"
                        f"{html.escape(str(ttl))}\n"
                        f"Motivo: <i>{html.escape(reason[:180])}</i>",
                        topic="agents",
                        reply_markup=markup,
                    )
                    if ok_flag:
                        delivered_ev_ids.append(ev_id)
                        if flag_chat_id and flag_msg_id is not None:
                            sent_refs.append(([ev_id], flag_chat_id, flag_msg_id))
                    else:
                        all_ok = False
                    continue

            topic_key = resolve_topic_for_agent(str(ag or ""), str(sev or "info"), str(ev_type or ""))
            dest = resolve_admin_destination(admin_id, topic=topic_key)
            if dest not in dest_buckets:
                dest_buckets[dest] = {
                    "topic": topic_key,
                    "ev_ids": [],
                    "grouped": {},
                    "grouped_ev_ids": {},
                    "grouped_order": [],
                }
                dest_order.append(dest)

            bucket = dest_buckets[dest]
            bucket["ev_ids"].append(ev_id)
            gkey = (str(sev or "info"), str(ag or ""), str(ttl or ""))
            if gkey not in bucket["grouped"]:
                bucket["grouped"][gkey] = 0
                bucket["grouped_ev_ids"][gkey] = []
                bucket["grouped_order"].append(gkey)
            bucket["grouped"][gkey] += 1
            bucket["grouped_ev_ids"][gkey].append(ev_id)

        for dest in dest_order:
            target_chat_id, thread_id = dest
            bucket = dest_buckets[dest]
            topic_label = ADMIN_TOPICS.get(bucket["topic"], ("", ""))[1]
            kwargs_send: dict[str, Any] = {}
            if thread_id is not None:
                kwargs_send["message_thread_id"] = thread_id

            if immediate:
                header = (
                    f"🔔 <b>{topic_label}</b>"
                    if thread_id is not None and topic_label
                    else "🔔 <b>Aviso · Oficina 24/7</b>"
                )
                for g_idx, gkey in enumerate(bucket["grouped_order"]):
                    sev, ag, ttl = gkey
                    group_ids = bucket["grouped_ev_ids"][gkey]
                    count = bucket["grouped"][gkey]
                    icon = "🔴" if sev == "error" else ("⚠️" if sev == "warn" else "ℹ️")
                    suffix = f" (×{count})" if count > 1 else ""
                    line = f"{icon} <code>{html.escape(ag)}</code>: {html.escape(ttl)}{suffix}"
                    if g_idx > 0:
                        time.sleep(0.15)
                    ok_send, sent_chat, sent_msg_id = _send_telegram_with_ref(
                        token,
                        target_chat_id,
                        f"{header}\n{line}",
                        **kwargs_send,
                    )
                    if ok_send:
                        delivered_ev_ids.extend(group_ids)
                        if sent_chat and sent_msg_id is not None:
                            sent_refs.append((group_ids, sent_chat, sent_msg_id))
                    else:
                        all_ok = False
            else:
                if thread_id is not None and topic_label:
                    header = f"📬 <b>Resumen · {topic_label} ({slot_label} · Oficina 24/7)</b>"
                else:
                    header = f"📬 <b>Resumen de eventos en cola ({slot_label} · Oficina 24/7)</b>"

                # R3-M08-025: mapear ev_ids exactos a cada chunk para que no se sobrescriban telegram_message_id previos
                line_entries: list[tuple[str, list[int]]] = [(header, [])]
                for gkey in bucket["grouped_order"]:
                    sev, ag, ttl = gkey
                    count = bucket["grouped"][gkey]
                    icon = "🔴" if sev == "error" else ("⚠️" if sev == "warn" else "ℹ️")
                    suffix = f" (×{count})" if count > 1 else ""
                    line_entries.append(
                        (f"{icon} <code>{html.escape(ag)}</code>: {html.escape(ttl)}{suffix}", list(bucket["grouped_ev_ids"][gkey]))
                    )

                chunk_items: list[tuple[str, list[int]]] = []
                cur_lines: list[str] = []
                cur_ids: list[int] = []
                cur_len = 0
                for line_txt, line_ev_ids in line_entries:
                    add_len = len(line_txt) + (1 if cur_lines else 0)
                    if cur_lines and cur_len + add_len > 3800:
                        chunk_items.append(("\n".join(cur_lines), cur_ids))
                        cur_lines = [line_txt]
                        cur_ids = list(line_ev_ids)
                        cur_len = len(line_txt)
                    else:
                        cur_lines.append(line_txt)
                        cur_ids.extend(line_ev_ids)
                        cur_len += add_len
                if cur_lines:
                    chunk_items.append(("\n".join(cur_lines), cur_ids))

                bucket_ok = True
                for c_idx, (chunk_html, chunk_ev_ids) in enumerate(chunk_items):
                    if c_idx > 0:
                        time.sleep(0.15)
                    ok_send, sent_chat, sent_msg_id = _send_telegram_with_ref(
                        token,
                        target_chat_id,
                        chunk_html,
                        **kwargs_send,
                    )
                    if ok_send:
                        if chunk_ev_ids:
                            delivered_ev_ids.extend(chunk_ev_ids)
                            if sent_chat and sent_msg_id is not None:
                                sent_refs.append((chunk_ev_ids, sent_chat, sent_msg_id))
                    else:
                        bucket_ok = False
                        all_ok = False
                if bucket_ok and not delivered_ev_ids and bucket["ev_ids"]:
                    delivered_ev_ids.extend(bucket["ev_ids"])

        if delivered_ev_ids:
            delivery_state = "sent_immediate" if immediate else "sent_digest"
            ph = ", ".join(["%s"] * len(delivered_ev_ids))
            with context.conn.cursor() as cur:
                cur.execute(
                    f"UPDATE agent_events SET telegram_delivery = '{delivery_state}', telegram_sent_at = NOW() WHERE id IN ({ph})",
                    tuple(delivered_ev_ids),
                )
                for ref_ids, ref_chat, ref_msg_id in sent_refs:
                    if not ref_ids:
                        continue
                    rph = ", ".join(["%s"] * len(ref_ids))
                    cur.execute(
                        f"UPDATE agent_events SET telegram_chat_id = %s, telegram_message_id = %s WHERE id IN ({rph})",
                        (ref_chat, ref_msg_id, *ref_ids),
                    )
        return len(delivered_ev_ids), all_ok

    def _deliver_admin_notifications(self, context: AgentContext, token: str, admin_id: str, now_madrid: datetime) -> dict[str, int]:
        sent_p0 = 0
        sent_digest = 0
        daily_sent = 0
        in_window = is_in_active_window(now_madrid)
        instant_mode = is_instant_group_delivery_enabled()
        due_slot = None if instant_mode else get_due_queued_digest_slot(now_madrid)

        # 1. Excepción absoluta 24h: alertas critical_p0 pendientes
        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, agent_key, title
                FROM agent_events
                WHERE severity = 'critical_p0'
                  AND telegram_delivery IN ('immediate', 'queued_window')
                  AND (requires_human_review = 0 OR review_status = 'pending')
                ORDER BY created_at ASC
                LIMIT 10
                """
            )
            p0_rows = cur.fetchall()

        for ev_id, ev_agent, ev_title in p0_rows:
            base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
            msg = (
                f"🚨 <b>ALERTA P0 [{html.escape(str(ev_agent))}]</b>\n"
                f"{html.escape(str(ev_title))}\n"
                f"🔗 <a href=\"{base_url}/admin/oficina\">Abrir La Oficina Admin</a>"
            )
            p0_markup = {
                "inline_keyboard": [[{"text": "✅ Resolver P0", "callback_data": f"ev_resolve:{ev_id}"}]]
            }
            ok_p0, p0_chat, p0_msg_id = self._send_to_topic_with_ref(
                token,
                admin_id,
                msg,
                topic="security",
                reply_markup=p0_markup,
            )
            if ok_p0:
                with context.conn.cursor() as cur:
                    if p0_chat and p0_msg_id is not None:
                        cur.execute(
                            "UPDATE agent_events SET telegram_delivery = 'sent_immediate', telegram_sent_at = NOW(), telegram_chat_id = %s, telegram_message_id = %s WHERE id = %s",
                            (p0_chat, p0_msg_id, ev_id),
                        )
                    else:
                        cur.execute(
                            "UPDATE agent_events SET telegram_delivery = 'sent_immediate', telegram_sent_at = NOW() WHERE id = %s",
                            (ev_id,),
                        )
                sent_p0 += 1

        # 1.5 Resumen nocturno privado (22:00 Europe/Madrid) fuera del grupo si hay >0 alertas abiertas
        self._maybe_send_morning_dm_alerts(context, token, admin_id, now_madrid)

        # 2. En modo Supergrupo con Temas: entrega inmediata 24/7 en cuanto haya hallazgos
        if instant_mode:
            sent_digest, _ = self._flush_queued_events(context, token, admin_id, immediate=True)
        else:
            if not in_window and due_slot is None:
                return {"sent_p0": sent_p0, "sent_digest": 0, "daily_sent": 0}

            # Modo clásico DM: vaciar cola acumulada únicamente a las 12:00 y 20:00 Madrid
            if due_slot is not None:
                slot_key, slot_label = due_slot
                slot_already_sent = False
                try:
                    with context.conn.cursor() as cur:
                        cur.execute(
                            "SELECT state_value FROM metrics_ingest_state WHERE state_key = 'last_queued_digest_slot' LIMIT 1"
                        )
                        slot_row = cur.fetchone()
                        slot_already_sent = bool(slot_row and str(slot_row[0]) == slot_key)
                except Exception:
                    slot_already_sent = False

                if not slot_already_sent:
                    sent_digest, digest_ok = self._flush_queued_events(
                        context,
                        token,
                        admin_id,
                        immediate=False,
                        slot_label=slot_label,
                    )
                    if digest_ok:
                        try:
                            with context.conn.cursor() as cur:
                                cur.execute(
                                    """
                                    INSERT INTO metrics_ingest_state (state_key, state_value)
                                    VALUES ('last_queued_digest_slot', %s)
                                    ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
                                    """,
                                    (slot_key,),
                                )
                        except Exception:
                            pass

        if not in_window:
            return {"sent_p0": sent_p0, "sent_digest": sent_digest, "daily_sent": 0}

        # 3. Parte Diario a las 13:00 (1 vez por día dentro de 13:00-19:59 si no se envió aún hoy)
        if now_madrid.hour >= 13:
            today_str = now_madrid.date().isoformat()
            with context.conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT 1 FROM agent_events
                    WHERE agent_key = 'messenger'
                      AND event_type = 'daily_digest_sent'
                      AND DATE(created_at) = %s
                    LIMIT 1
                    """,
                    (today_str,),
                )
                already_sent = cur.fetchone() is not None

            if not already_sent:
                with context.conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) FROM jobs WHERE is_active = TRUE")
                    active_jobs = int(cur.fetchone()[0] or 0)
                    cur.execute(
                        "SELECT COUNT(*) FROM jobs WHERE moderation_status IN ('pending_ai', 'flagged_ai')"
                    )
                    pending_mod = int(cur.fetchone()[0] or 0)
                    cur.execute(
                        """
                        SELECT status, COUNT(*)
                        FROM agent_runs
                        WHERE started_at >= NOW() - INTERVAL 24 HOUR
                        GROUP BY status
                        """
                    )
                    run_stats = dict(cur.fetchall())

                digest_msg = (
                    f"☀️ <b>Parte Diario — Portal Trabajo IT ({today_str})</b>\n\n"
                    f"• Ofertas activas: <b>{active_jobs}</b>\n"
                    f"• Pendientes moderación: <b>{pending_mod}</b>\n"
                    f"• Ejecuciones 24h: ✅ {run_stats.get('success', 0)} · "
                    f"⚠️ {run_stats.get('partial', 0)} · ❌ {run_stats.get('error', 0)}\n"
                    f"• Gasto IA acumulado: <b>0,00 €</b>"
                )
                if self._send_to_topic(token, admin_id, digest_msg, topic="reports"):
                    record_agent_event(
                        context.conn,
                        self.agent_key,
                        "info",
                        "daily_digest_sent",
                        f"Parte diario enviado ({today_str})",
                        run_id=context.run_id,
                        telegram_delivery="sent_digest",
                    )
                    daily_sent = 1

            # Parte semanal de métricas y negocio (lunes dentro de la ventana 12:00-20:00 Madrid, separado del parte diario)
            if now_madrid.weekday() == 0 and daily_sent == 0:
                self._maybe_send_weekly_metrics_digest(context, token, admin_id, now_madrid)

        return {"sent_p0": sent_p0, "sent_digest": sent_digest, "daily_sent": daily_sent}

    def _maybe_send_morning_dm_alerts(
        self,
        context: AgentContext,
        token: str,
        admin_id: str,
        now_madrid: datetime,
    ) -> bool:
        """Envía a las 22:00 al chat privado (DM) el número de alertas abiertas, salvo si hay 0."""
        dm_id = (admin_id or "").strip()
        if not dm_id or now_madrid.hour != 22 or not (0 <= now_madrid.minute < 15):
            return False

        today_str = now_madrid.date().isoformat()
        try:
            with context.conn.cursor() as cur:
                cur.execute(
                    "SELECT state_value FROM metrics_ingest_state WHERE state_key = 'last_dm_open_alerts_date' LIMIT 1"
                )
                row = cur.fetchone()
                if row and str(row[0]) == today_str:
                    return False

                cur.execute(
                    """
                    SELECT severity, COUNT(*)
                    FROM agent_events
                    WHERE requires_human_review = 1
                      AND review_status = 'pending'
                    GROUP BY severity
                    """
                )
                sev_rows = cur.fetchall() or []
        except Exception:
            return False

        sev_counts: dict[str, int] = {str(s): int(c or 0) for s, c in sev_rows}
        open_events = sum(sev_counts.values())

        open_seclegal = 0
        try:
            with context.conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) FROM security_legal_findings WHERE status = 'open'")
                sec_row = cur.fetchone()
                open_seclegal = int(sec_row[0] or 0) if sec_row else 0
        except Exception:
            open_seclegal = 0

        if open_events == 0 and open_seclegal == 0:
            try:
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO metrics_ingest_state (state_key, state_value)
                        VALUES ('last_dm_open_alerts_date', %s)
                        ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
                        """,
                        (today_str,),
                    )
            except Exception:
                pass
            return False

        parts: list[str] = []
        if sev_counts.get("critical_p0", 0):
            parts.append(f"🚨 {sev_counts['critical_p0']} P0")
        if sev_counts.get("error", 0):
            parts.append(f"🔴 {sev_counts['error']} error(es)")
        if sev_counts.get("warn", 0):
            parts.append(f"⚠️ {sev_counts['warn']} aviso(s)")
        detail_str = f" ({', '.join(parts)})" if parts else ""

        lines = [
            f"🔔 <b>Alertas abiertas ({today_str} · 22:00)</b>",
            f"• En La Oficina: <b>{open_events}</b>{detail_str}",
        ]
        if open_seclegal > 0:
            lines.append(f"• En Seguridad/Legal: <b>{open_seclegal}</b>")

        sent = send_telegram_admin(token, dm_id, "\n".join(lines))
        if sent:
            try:
                with context.conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO metrics_ingest_state (state_key, state_value)
                        VALUES ('last_dm_open_alerts_date', %s)
                        ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
                        """,
                        (today_str,),
                    )
            except Exception:
                pass
        return bool(sent)

    def _maybe_send_weekly_metrics_digest(
        self,
        context: AgentContext,
        token: str,
        admin_id: str,
        now_madrid: datetime,
    ) -> bool:
        """Envía resumen semanal de visitas, top páginas, búsquedas sin oferta e ingresos (0 PII)."""
        iso_week = now_madrid.strftime("%Y-W%V")
        try:
            with context.conn.cursor() as cur:
                cur.execute(
                    "SELECT state_value FROM metrics_ingest_state WHERE state_key = 'last_weekly_metrics_digest_week' LIMIT 1"
                )
                row = cur.fetchone()
                if row and str(row[0]) == iso_week:
                    return False

                cur.execute(
                    """
                    SELECT COALESCE(SUM(views), 0), COALESCE(SUM(unique_visitors), 0), COALESCE(SUM(apply_clicks), 0)
                    FROM analytics_daily_pages
                    WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                    """
                )
                cur_row = cur.fetchone() or (0, 0, 0)
                views_7d = int(cur_row[0] or 0)
                uniques_7d = int(cur_row[1] or 0)
                applies_7d = int(cur_row[2] or 0)

                cur.execute(
                    """
                    SELECT COALESCE(SUM(views), 0)
                    FROM analytics_daily_pages
                    WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
                      AND metric_date < DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                    """
                )
                prev_views = int((cur.fetchone() or (0,))[0] or 0)

                cur.execute(
                    """
                    SELECT path, SUM(views) AS v
                    FROM analytics_daily_pages
                    WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                    GROUP BY path
                    ORDER BY v DESC
                    LIMIT 3
                    """
                )
                top_pages = cur.fetchall() or []

                cur.execute(
                    """
                    SELECT query_norm, SUM(zero_results_count) AS z
                    FROM analytics_daily_searches
                    WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                      AND zero_results_count > 0
                    GROUP BY query_norm
                    ORDER BY z DESC
                    LIMIT 2
                    """
                )
                gaps = cur.fetchall() or []

                cur.execute(
                    """
                    SELECT COALESCE(SUM(amount_net_cents), 0)
                    FROM payments_ledger
                    WHERE status IN ('succeeded', 'refunded', 'disputed')
                      AND occurred_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                    """
                )
                net_cents_7d = int((cur.fetchone() or (0,))[0] or 0)
        except Exception:
            return False

        delta_txt = ""
        if prev_views > 0:
            pct = round(((views_7d - prev_views) / prev_views) * 100)
            sign = "+" if pct >= 0 else ""
            delta_txt = f" ({sign}{pct}% vs semana previa)"

        lines = [
            f"📊 <b>Parte Semanal de Métricas ({iso_week})</b>\n",
            f"• Visitas 7d: <b>{views_7d}</b>{delta_txt} · {uniques_7d} únicos diarios",
            f"• Clics en Aplicar: <b>{applies_7d}</b>",
            f"• Ingresos netos 7d: <b>{net_cents_7d / 100:.2f} €</b>",
        ]
        if top_pages:
            lines.append("\n<b>Top 3 páginas:</b>")
            for p_path, p_views in top_pages:
                lines.append(f"  - <code>{html.escape(str(p_path))}</code> ({int(p_views or 0)})")
        if gaps:
            lines.append("\n<b>Búsquedas sin oferta:</b>")
            for q_txt, q_cnt in gaps:
                lines.append(f"  - <code>{html.escape(str(q_txt))}</code> ({int(q_cnt or 0)})")

        if not self._send_to_topic(token, admin_id, "\n".join(lines), topic="reports"):
            return False

        try:
            with context.conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO metrics_ingest_state (state_key, state_value)
                    VALUES ('last_weekly_metrics_digest_week', %s)
                    ON DUPLICATE KEY UPDATE state_value = VALUES(state_value)
                    """,
                    (iso_week,),
                )
            record_agent_event(
                context.conn,
                self.agent_key,
                "info",
                "weekly_metrics_digest_sent",
                f"Parte semanal de métricas enviado ({iso_week})",
                run_id=context.run_id,
                telegram_delivery="sent_digest",
            )
        except Exception:
            pass
        return True

    def _run_user_channels_if_due(self, context: AgentContext, now_madrid: datetime) -> dict[str, Any]:
        """Ejecuta canales activos de usuarios según horario o evento de scout."""
        # R3-M08-013: nunca lanzar emails masivos en manual_admin/manual_telegram genérico sin source_filter
        is_manual_generic = context.trigger_type in ("manual_admin", "manual_telegram") and not context.source_filter
        if is_manual_generic:
            return {"dispatched": [], "skipped_reason": "manual_generic_no_mass_email"}

        if context.trigger_type not in ("event", "manual_admin", "manual_telegram") and not context.source_filter:
            # En polling de 60s normal no dispara envíos masivos salvo que sea franja programada
            run_channels = now_madrid.hour == 8 and now_madrid.minute == 5
        else:
            run_channels = True

        if not run_channels:
            return {"dispatched": []}

        env = dict(os.environ)
        db_url = build_agent_database_url()
        if db_url:
            env["DATABASE_URL"] = db_url

        active_scripts = [
            "telegram_bot.py",
            "send_instant_featured_alerts.py",
            "send_push_notifications.py",
        ]
        if now_madrid.hour == 8 or bool(context.source_filter):
            active_scripts.extend(
                [
                    "telegram_digest.py",
                    "send_custom_alerts.py",
                    "send_welcome_onboarding.py",
                    "send_reactivation.py",
                    "send_streak_reminder.py",
                    "send_saved_jobs_reminder.py",
                    "send_referral_notifications.py",
                ]
            )
            if now_madrid.weekday() == 0 or context.source_filter == "mailer":  # Lunes o explícito
                active_scripts.append("mailer.py")

        dispatched: list[str] = []
        failed: dict[str, str] = {}
        for script in active_scripts:
            if context.source_filter and context.source_filter.lower() not in script.lower():
                continue
            ok, msg = self._run_legacy_channel(script, env)
            if ok:
                dispatched.append(script)
            else:
                failed[script] = msg

        disabled_adapters = [a.key for a in OPTIONAL_SOCIAL_ADAPTERS if not a.is_enabled]
        return {"dispatched": dispatched, "failed": failed, "disabled_social_adapters": disabled_adapters}

    def execute(self, context: AgentContext) -> AgentRunResult:
        now_madrid = datetime.now(MADRID_TZ)
        in_window = is_in_active_window(now_madrid)
        token = get_telegram_token()
        admin_id = os.getenv("TELEGRAM_ADMIN_ID", "").strip()

        cmds = self._process_admin_commands(context, token, admin_id)
        notif_stats = self._deliver_admin_notifications(context, token, admin_id, now_madrid)
        channel_stats = self._run_user_channels_if_due(context, now_madrid)
        failed_channels = channel_stats.get("failed") or {}

        processed = cmds + notif_stats["sent_p0"] + notif_stats["sent_digest"] + len(channel_stats.get("dispatched", [])) + len(failed_channels)
        succeeded = cmds + notif_stats["sent_p0"] + notif_stats["sent_digest"] + len(channel_stats.get("dispatched", []))

        return AgentRunResult(
            status="partial" if failed_channels else "success",
            items_processed=processed,
            items_succeeded=succeeded,
            items_failed=len(failed_channels),
            resting_status="idle" if (in_window or is_instant_group_delivery_enabled()) else "sleeping",
            metrics={
                "in_active_window": in_window,
                "instant_group_delivery": is_instant_group_delivery_enabled(),
                "commands_handled": cmds,
                **notif_stats,
                **channel_stats,
            },
        )
