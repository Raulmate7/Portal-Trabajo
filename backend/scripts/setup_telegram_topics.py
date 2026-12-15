#!/usr/bin/env python3
"""Asistente interactivo para crear los 6 Temas (Topics) del Supergrupo Admin en Telegram.

Uso:
    cd backend && venv/bin/python3 scripts/setup_telegram_topics.py
    cd backend && venv/bin/python3 scripts/setup_telegram_topics.py --chat-id -1001234567890
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import requests

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from logic.privacy import redact_secrets
from logic.telegram_admin import ADMIN_TOPICS, get_telegram_token


TOPIC_DEFINITIONS: list[tuple[str, str, int, str]] = [
    ("security", "🚨 Crítico y Seguridad", 0xFB6F5F, "Caídas P0, SECURITY_CRITICAL, credenciales y agentes sec_*/legal_*."),
    ("business", "💼 Negocio y Leads", 0x8EEE98, "Nuevos candidatos Talento Premium (sin PII) y solicitudes de empresas."),
    ("agents", "🤖 Oficina Agentes", 0x6FB9F0, "Cuarentena IA (Aprobar/Descartar) y cola operativa de agentes."),
    ("reports", "📊 Resúmenes y Métricas", 0xFFD67E, "Parte Diario (13:00) y Parte Semanal de métricas e ingresos."),
    ("deploy", "🚀 Despliegues CI/CD", 0xCB86DB, "Resultado de despliegues automáticos y auto-rollback en ecosierraserver."),
    ("seo", "🔍 SEO y Search Console", 0xFF93B2, "Alertas de schemas/sitemaps y actividad de seo_writer / blog_pruner."),
]


def _load_env_file(env_path: Path) -> None:
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def _tg_call(token: str, method: str, payload: dict | None = None) -> dict:
    url = f"https://api.telegram.org/bot{token}/{method}"
    try:
        resp = requests.post(url, json=payload or {}, timeout=15)
        return resp.json()
    except Exception as exc:
        raise RuntimeError(f"Error llamando a {method}: {redact_secrets(str(exc))}") from exc


def _detect_supergroup_chat_id(token: str) -> tuple[str | None, list[dict]]:
    data = _tg_call(token, "getUpdates", {"limit": 50, "timeout": 1})
    if not data.get("ok"):
        raise RuntimeError(f"Telegram getUpdates falló: {data.get('description', 'error desconocido')}")

    seen: dict[str, dict] = {}
    for upd in data.get("result") or []:
        for container_key in ("message", "edited_message", "my_chat_member", "chat_member"):
            container = upd.get(container_key)
            if isinstance(container, dict) and isinstance(container.get("chat"), dict):
                chat = container["chat"]
                cid = str(chat.get("id", ""))
                if cid:
                    seen[cid] = chat

    supergroups = [c for c in seen.values() if c.get("type") == "supergroup"]
    forum_groups = [c for c in supergroups if c.get("is_forum")]
    if len(forum_groups) == 1:
        return str(forum_groups[0]["id"]), list(seen.values())
    if len(supergroups) == 1:
        return str(supergroups[0]["id"]), list(seen.values())
    return None, list(seen.values())


def main() -> int:
    parser = argparse.ArgumentParser(description="Crea los 6 Topics de administración en el Supergrupo de Telegram.")
    parser.add_argument("--chat-id", help="ID del supergrupo (-100...). Si se omite, se detecta vía getUpdates.")
    parser.add_argument("--dry-run", action="store_true", help="Solo detecta y verifica permisos sin crear topics.")
    args = parser.parse_args()

    _load_env_file(BACKEND_DIR / ".env")
    _load_env_file(BACKEND_DIR.parent / "frontend" / ".env.local")

    token = get_telegram_token()
    if not token:
        print("❌ Falta TELEGRAM_TOKEN en el entorno o en backend/.env.", file=sys.stderr)
        return 1

    me_resp = _tg_call(token, "getMe")
    if not me_resp.get("ok"):
        print(f"❌ Token de Telegram inválido: {me_resp.get('description')}", file=sys.stderr)
        return 1
    bot_info = me_resp["result"]
    bot_id = bot_info["id"]
    print(f"🤖 Bot conectado: @{bot_info.get('username', bot_id)}")

    chat_id = (args.chat_id or os.getenv("TELEGRAM_ADMIN_GROUP_ID", "")).strip()
    if not chat_id:
        detected_id, candidates = _detect_supergroup_chat_id(token)
        if detected_id:
            chat_id = detected_id
        else:
            print("⚠️ No se pudo detectar un único supergrupo automáticamente.")
            if candidates:
                print("Chats encontrados en getUpdates:")
                for c in candidates:
                    print(
                        f"  • id={c.get('id')} | type={c.get('type')} | is_forum={c.get('is_forum')} | title={c.get('title') or c.get('username')}"
                    )
            print("\n👉 Envía un mensaje cualquiera (ej. 'hola') dentro del nuevo grupo con Temas activados y ejecuta de nuevo,")
            print("   o pasa el ID explícitamente con: --chat-id -100XXXXXXXXXX")
            return 2

    chat_resp = _tg_call(token, "getChat", {"chat_id": chat_id})
    if not chat_resp.get("ok"):
        print(f"❌ No se pudo leer el chat {chat_id}: {chat_resp.get('description')}", file=sys.stderr)
        return 1

    chat_data = chat_resp["result"]
    print(f"💬 Grupo destino: {chat_data.get('title', chat_id)} (id={chat_id}, type={chat_data.get('type')})")
    if not chat_data.get("is_forum"):
        print("❌ El grupo no tiene activados los Temas (Topics) o aún no es un supergrupo con foro.", file=sys.stderr)
        print("   Abre Ajustes del grupo -> Temas (Topics) -> Activar, y vuelve a ejecutar este script.", file=sys.stderr)
        return 3

    member_resp = _tg_call(token, "getChatMember", {"chat_id": chat_id, "user_id": bot_id})
    if member_resp.get("ok"):
        member = member_resp["result"]
        status = member.get("status")
        can_manage = member.get("can_manage_topics", False)
        if status not in ("administrator", "creator") or (status == "administrator" and not can_manage):
            print(
                f"❌ El bot tiene rol '{status}' (can_manage_topics={can_manage}). "
                "Debe ser Administrador con permiso de Administrar Temas.",
                file=sys.stderr,
            )
            return 4

    if args.dry_run:
        print("✅ Verificación superada (--dry-run): el grupo y permisos del bot están listos.")
        return 0

    created_env: dict[str, int] = {}
    for topic_key, title, color, desc in TOPIC_DEFINITIONS:
        env_var = ADMIN_TOPICS[topic_key][0]
        existing_raw = os.getenv(env_var, "").strip()
        if existing_raw.isdigit() and int(existing_raw) > 0:
            existing_tid = int(existing_raw)
            probe = _tg_call(
                token,
                "sendChatAction",
                {"chat_id": chat_id, "message_thread_id": existing_tid, "action": "typing"},
            )
            if probe.get("ok"):
                created_env[env_var] = existing_tid
                print(f"  ♻️ Reutilizado ({topic_key}): {title} -> {env_var}={existing_tid}")
                continue

        res = _tg_call(
            token,
            "createForumTopic",
            {"chat_id": chat_id, "name": title, "icon_color": color},
        )
        if not res.get("ok"):
            print(f"❌ Error creando tema '{title}': {res.get('description')}", file=sys.stderr)
            return 5
        thread_id = int(res["result"]["message_thread_id"])
        created_env[env_var] = thread_id
        print(f"  ✅ Creado: {title} -> {env_var}={thread_id}")

        _tg_call(
            token,
            "sendMessage",
            {
                "chat_id": chat_id,
                "message_thread_id": thread_id,
                "text": f"<b>{title}</b> conectado.\n{desc}",
                "parse_mode": "HTML",
            },
        )

    print("\n" + "=" * 72)
    print("📋 COPIA ESTAS VARIABLES EN backend/.env Y frontend/.env.local:")
    print("=" * 72)
    print(f'TELEGRAM_ADMIN_GROUP_ID="{chat_id}"')
    for topic_key, _, _, _ in TOPIC_DEFINITIONS:
        env_var = ADMIN_TOPICS[topic_key][0]
        print(f'{env_var}="{created_env[env_var]}"')

    print("\n📋 SECRETOS EN GITHUB ACTIONS (Settings -> Secrets and variables -> Actions):")
    print(f"  • TELEGRAM_ADMIN_GROUP_ID = {chat_id}")
    print(f"  • TELEGRAM_TOPIC_DEPLOY   = {created_env['TELEGRAM_TOPIC_DEPLOY']}")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
