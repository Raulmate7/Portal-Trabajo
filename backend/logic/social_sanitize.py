"""Sanitización y moderación básica para bots sociales (SEC-032)."""

import re

from logic.telegram_admin import notify_telegram_topic

_URL_RE = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)
_CTRL_RE = re.compile(r"[\r\n\x00-\x1f\x7f]")
_SPAM_RE = re.compile(
    r"\b(crypto\s*airdrop|telegram\.me/|t\.me/|whatsapp\.com|casino|betting|onlyfans|forex\s*signal)\b",
    re.IGNORECASE,
)


def sanitize_social_text(value: str | None, max_len: int = 120) -> str:
    if not value:
        return ""
    cleaned = _URL_RE.sub("", str(value))
    cleaned = _CTRL_RE.sub(" ", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned[:max_len]


def is_safe_social_job(title: str | None, company: str | None) -> bool:
    combined = f"{title or ''} {company or ''}"
    if _SPAM_RE.search(combined):
        return False
    if _URL_RE.search(title or ""):
        return False
    return True


def notify_admin_auth_error(service: str, status_code: int, detail: str = "") -> None:
    """Envía alerta inmediata por Telegram redactando posibles secretos/tokens (R3-M07-025)."""
    if status_code not in (401, 403):
        return
    from logic.privacy import redact_secrets

    safe_detail = redact_secrets(str(detail or ""))[:120]
    msg = (
        f"🔐 Alerta de credencial/token en {service} (HTTP {status_code}). "
        f"Requiere renovación o revisión.\nDetalle: {safe_detail}"
    )
    notify_telegram_topic("security", msg, parse_mode=None, timeout=5)


def truncate_for_platform(text: str, max_chars: int) -> str:
    """Trunca texto respetando el límite de caracteres/grafemas de cada red social."""
    clean = str(text or "").strip()
    if len(clean) <= max_chars:
        return clean
    if max_chars <= 1:
        return clean[:max_chars]
    return clean[: max_chars - 1].rstrip() + "…"


def get_random_published_blog_post(cur) -> dict | None:
    """Obtiene un post publicado real desde blog_posts (evita listas estáticas desincronizadas R3-M07-030)."""
    try:
        cur.execute(
            """
            SELECT bp.slug, bp.title, COALESCE(bp.excerpt, '')
            FROM blog_posts bp
            LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
            WHERE bt.slug IS NULL
            ORDER BY RAND()
            LIMIT 1
            """
        )
        row = cur.fetchone()
        if not row:
            return None
        return {"slug": str(row[0]), "title": str(row[1]), "excerpt": str(row[2] or "")}
    except Exception:
        return None
