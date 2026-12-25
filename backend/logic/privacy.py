"""Utilidades de privacidad y minimización de PII en logs (RGPD Art. 5.1.c y Art. 32)."""

import re

DEFAULT_USER_AGENT = "PortalTrabajoIT-Bot/1.0 (+https://portalempleoit.com/bot)"


def mask_email(email_str: str) -> str:
    """Enmascara una dirección de correo electrónico antes de escribirla en logs de consola o CI."""
    if not email_str or "@" not in str(email_str):
        return "***"
    parts = str(email_str).strip().split("@", 1)
    user_part, domain = parts[0], parts[1]
    if not user_part:
        return f"***@{domain}"
    visible = user_part[:2] if len(user_part) > 2 else user_part[:1]
    return f"{visible}***@{domain}"


def redact_secrets(text: str) -> str:
    """Redacta URIs con credenciales, tokens Bearer, JWT, PEM y claves API/bot en logs y trazas (R3-M09-015)."""
    if not text:
        return ""
    cleaned = re.sub(r"([a-zA-Z0-9+.-]+://[^:\s/@]+:)([^@\s]+)(@)", r"\1***\3", str(text))
    cleaned = re.sub(r"(Bearer\s+)[A-Za-z0-9._\-]+", r"\1***", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(Basic\s+)[A-Za-z0-9+/=._\-]+", r"\1***", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(
        r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
        "[PRIVATE_KEY_REDACTED]",
        cleaned,
    )
    cleaned = re.sub(
        r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b",
        "[JWT_REDACTED]",
        cleaned,
    )
    cleaned = re.sub(
        r"([?&](?:key|token|secret|password|api_key|apikey|access_token|auth)=)[^&\s]+",
        r"\1***",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"(/bot\d+:)([A-Za-z0-9_-]+)", r"\1***", cleaned)
    cleaned = re.sub(r"\b\d{7,12}:AA[A-Za-z0-9_-]{20,}\b", "[TELEGRAM_BOT_TOKEN_REDACTED]", cleaned)
    cleaned = re.sub(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b", "[GITHUB_TOKEN_REDACTED]", cleaned)
    cleaned = re.sub(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b", "[GITHUB_TOKEN_REDACTED]", cleaned)
    cleaned = re.sub(r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b", "[STRIPE_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\bwhsec_[A-Za-z0-9]{16,}\b", "[STRIPE_WEBHOOK_REDACTED]", cleaned)
    cleaned = re.sub(r"\bgsk_[A-Za-z0-9]{20,}\b", "[GROQ_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\bnvapi-[A-Za-z0-9_-]{20,}\b", "[NVIDIA_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\bsk-or-v1-[A-Za-z0-9]{20,}\b", "[OPENROUTER_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\b(?:cfat|cfut)_[A-Za-z0-9_-]{20,}\b", "[CLOUDFLARE_TOKEN_REDACTED]", cleaned)
    cleaned = re.sub(
        r"((?:MYSQL_PASSWORD|SMTP_PASSWORD|ADMIN_SESSION_SECRET|INTERNAL_API_SECRET|CRON_SECRET|R2_SECRET_ACCESS_KEY)\s*[:=]\s*)\S+",
        r"\1***",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\bre_[A-Za-z0-9_]{16,}\b", "[RESEND_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\bAIza[0-9A-Za-z\-_]{25,}\b", "[GOOGLE_API_KEY_REDACTED]", cleaned)
    return cleaned


_DANGEROUS_MD_BLOCK_RE = None
_FENCED_OR_INLINE_CODE_RE = None


def sanitize_markdown_draft(md: str) -> str:
    """Elimina etiquetas/esquemas HTML peligrosos preservando bloques de código y citas Markdown (R3-M08-012)."""
    if not md:
        return ""
    import re

    global _DANGEROUS_MD_BLOCK_RE, _FENCED_OR_INLINE_CODE_RE
    if _FENCED_OR_INLINE_CODE_RE is None:
        _FENCED_OR_INLINE_CODE_RE = re.compile(r"(```[\s\S]*?```|`[^`\n]+`)")
    if _DANGEROUS_MD_BLOCK_RE is None:
        _DANGEROUS_MD_BLOCK_RE = re.compile(
            r"<\s*(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\s*/\s*\1\s*>",
            re.IGNORECASE,
        )

    parts = _FENCED_OR_INLINE_CODE_RE.split(str(md))
    out: list[str] = []
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            # Bloque fenced o código inline: conservar literalmente sin escapar <, >, &
            out.append(part)
            continue
        cleaned = _DANGEROUS_MD_BLOCK_RE.sub("", part)
        # Eliminar etiquetas peligrosas sueltas sin cerrar (ej. <script>, <img onerror=...>)
        cleaned = re.sub(
            r"<\s*/?\s*(?:script|style|iframe|object|embed|applet|form|input|button|textarea|select|link|meta|base|svg|math)\b[^>]*>",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
        # Eliminar manejadores inline on*= y esquemas javascript:/data:text/html
        cleaned = re.sub(r"\s+on[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"(?:javascript|vbscript)\s*:", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"data\s*:\s*text/html", "", cleaned, flags=re.IGNORECASE)
        # Quitar otras etiquetas HTML genéricas dejando intactas citas Markdown '>' y comparaciones 'a < b'
        cleaned = re.sub(r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?/?>", "", cleaned)
        out.append(cleaned)
    return "".join(out)
