"""Configuración legal centralizada para pies de correo (LSSI-CE Art. 10 y RGPD)."""

import hashlib
import hmac
import html
import os
import re
import urllib.parse

_SPANISH_TAX_ID_RE = re.compile(
    r"^(?:\d{8}[A-HJ-NP-TV-Z]|[XYZ]\d{7}[A-HJ-NP-TV-Z]|[ABCDEFGHJKLMNPQRSUVW]\d{7}[0-9A-J])$",
    re.IGNORECASE,
)


def is_valid_spanish_tax_id(raw: str | None) -> bool:
    clean = re.sub(r"[\s-]", "", str(raw or "")).upper()
    return bool(_SPANISH_TAX_ID_RE.match(clean))


def generate_unsubscribe_link(email: str, base_url: str | None = None) -> str:
    """Genera enlace de cancelación de suscripción firmado con HMAC-SHA256 (M07-035)."""
    resolved_base = (base_url or os.getenv("FRONTEND_URL") or "https://portalempleoit.com").rstrip("/")
    secret = os.getenv("UNSUBSCRIBE_SECRET") or os.getenv("CRON_SECRET")
    if not secret:
        raise ValueError("❌ Error crítico: Ni UNSUBSCRIBE_SECRET ni CRON_SECRET están definidos en el entorno.")
    clean_email = (email or "").strip().lower()
    token = hmac.new(secret.encode(), clean_email.encode(), hashlib.sha256).hexdigest()
    return f"{resolved_base}/api/unsubscribe?email={urllib.parse.quote(clean_email)}&token={token}"


def get_legal_footer_identity() -> str:
    owner = os.getenv("LEGAL_OWNER") or os.getenv("NEXT_PUBLIC_LEGAL_OWNER") or "Raúl Mateo (Portal Trabajo IT)"
    nif = os.getenv("LEGAL_NIF") or os.getenv("NEXT_PUBLIC_LEGAL_NIF") or "Pendiente de configuración (LEGAL_NIF)"
    address = os.getenv("LEGAL_ADDRESS") or os.getenv("NEXT_PUBLIC_LEGAL_ADDRESS") or "Madrid, España"
    email = os.getenv("LEGAL_EMAIL") or os.getenv("NEXT_PUBLIC_LEGAL_EMAIL") or "contacto@portalempleoit.com"
    if "Pendiente" in nif or not is_valid_spanish_tax_id(nif):
        import logging
        logging.getLogger("portal.legal").warning(
            "LEGAL_NIF incompleto/placeholder o formato NIF/NIE/CIF inválido en entorno (LSSI-CE Art. 10)."
        )
        if os.getenv("LEGAL_STRICT_VALIDATION", "false").lower() == "true":
            raise RuntimeError("LEGAL_NIF no válido en entorno con LEGAL_STRICT_VALIDATION=true (LSSI-CE Art. 10).")
    return (
        f"<strong>Portal Trabajo IT</strong> · Titular: {html.escape(owner)} · "
        f"NIF: {html.escape(nif)} · {html.escape(address)} · {html.escape(email)}"
    )


def build_unsubscribe_headers(unsubscribe_url: str) -> dict[str, str]:
    """Genera cabeceras RFC 8058 (One-Click + mailto) para todos los correos automatizados."""
    mailto = os.getenv("UNSUBSCRIBE_MAILTO") or os.getenv("LEGAL_EMAIL") or "contacto@portalempleoit.com"
    return {
        "List-Unsubscribe": f"<mailto:{mailto}?subject=unsubscribe>, <{unsubscribe_url}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def sanitize_header(value: str | None, max_len: int = 200) -> str:
    """Elimina CR, LF y caracteres de control para prevenir Email Header Injection (SEC-039)."""
    if not value:
        return ""
    cleaned = re.sub(r"[\r\n\x00-\x1f\x7f]+", " ", str(value))
    return re.sub(r"\s{2,}", " ", cleaned).strip()[:max_len]
