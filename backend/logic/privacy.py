"""Utilidades de privacidad y minimización de PII en logs (RGPD Art. 5.1.c y Art. 32)."""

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
    """Redacta URIs con credenciales, tokens Bearer y claves API/bot en logs y trazas (SEC-056/059)."""
    if not text:
        return ""
    import re
    cleaned = re.sub(r"([a-zA-Z0-9+.-]+://[^:\s/@]+:)([^@\s]+)(@)", r"\1***\3", str(text))
    cleaned = re.sub(r"(Bearer\s+)[A-Za-z0-9._\-]+", r"\1***", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(Basic\s+)[A-Za-z0-9+/=._\-]+", r"\1***", cleaned, flags=re.IGNORECASE)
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
    cleaned = re.sub(r"(MYSQL_PASSWORD\s*[:=]\s*)\S+", r"\1***", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bre_[A-Za-z0-9_]{16,}\b", "[RESEND_KEY_REDACTED]", cleaned)
    cleaned = re.sub(r"\bAIza[0-9A-Za-z\-_]{25,}\b", "[GOOGLE_API_KEY_REDACTED]", cleaned)
    return cleaned
