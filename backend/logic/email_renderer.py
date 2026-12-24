from functools import lru_cache
from html import escape
import os
from typing import Optional

from logic.legal import get_legal_footer_identity

TEMPLATES_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates", "emails")

try:
    from jinja2 import Environment, FileSystemLoader, select_autoescape  # pyrefly: ignore[missing-import]

    _env = Environment(
        loader=FileSystemLoader(TEMPLATES_DIR),
        autoescape=select_autoescape(["html", "xml"]),
    )
except ImportError:
    _env = None


@lru_cache(maxsize=1)
def _load_base_template_cached() -> str:
    base_path = os.path.join(TEMPLATES_DIR, "_base.html")
    with open(base_path, "r", encoding="utf-8") as fh:
        return fh.read()


def _render_base_fallback(
    *,
    subject: str,
    body_html: str,
    unsubscribe_url: str,
    preheader: str,
    legal_footer: str,
    privacy_url: str,
) -> str:
    raw = _load_base_template_cached()
    preheader_block = (
        f'<p style="margin:6px 0 0;font-size:13px;color:#e0e7ff;">{escape(preheader, quote=True)}</p>'
        if preheader
        else ""
    )
    legal_block = f'<p style="margin:0 0 6px;">{legal_footer}</p>' if legal_footer else ""
    unsub_block = (
        f'<p style="margin:0;"><a href="{escape(unsubscribe_url, quote=True)}" style="color:#4f46e5;text-decoration:underline;">Darse de baja en un clic</a> · <a href="{escape(privacy_url, quote=True)}" style="color:#64748b;">Política de Privacidad</a></p>'
        if unsubscribe_url
        else ""
    )
    replacements = {
        "{{ subject }}": escape(subject or "", quote=True),
        "{{ header_bg | default('linear-gradient(135deg,#312e81,#4f46e5)') }}": "linear-gradient(135deg,#312e81,#4f46e5)",
        "{{ brand_name | default('Portal Trabajo IT') }}": "Portal Trabajo IT",
        "{{ contact_email | default('contacto@portalempleoit.com') }}": "contacto@portalempleoit.com",
        "{% if preheader %}\n              <p style=\"margin:6px 0 0;font-size:13px;color:#e0e7ff;\">{{ preheader }}</p>\n              {% endif %}": preheader_block,
        "{% block content %}{{ body_html | safe }}{% endblock %}": body_html or "",
        "{% if legal_footer %}\n              <p style=\"margin:0 0 6px;\">{{ legal_footer | safe }}</p>\n              {% endif %}": legal_block,
        "{% if unsubscribe_url %}\n              <p style=\"margin:0;\"><a href=\"{{ unsubscribe_url }}\" style=\"color:#4f46e5;text-decoration:underline;\">Darse de baja en un clic</a> · <a href=\"{{ privacy_url | default('https://portalempleoit.com/privacy') }}\" style=\"color:#64748b;\">Política de Privacidad</a></p>\n              {% endif %}": unsub_block,
    }
    for token, val in replacements.items():
        raw = raw.replace(token, val)
    return raw


def render_email_html(
    subject: str,
    body_html: str,
    unsubscribe_url: str = "",
    preheader: str = "",
    legal_footer: Optional[str] = None,
) -> str:
    """Renderiza un correo HTML sobre la plantilla maestra _base.html con autoescape y pie LSSI-CE (FUNC-059)."""
    footer_html = legal_footer if legal_footer is not None else get_legal_footer_identity()
    base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
    privacy_url = f"{base_url}/privacy"
    if _env is not None:
        template = _env.get_template("_base.html")
        return template.render(
            subject=subject,
            body_html=body_html,
            unsubscribe_url=unsubscribe_url,
            preheader=preheader,
            legal_footer=footer_html,
            privacy_url=privacy_url,
        )
    return _render_base_fallback(
        subject=subject,
        body_html=body_html,
        unsubscribe_url=unsubscribe_url,
        preheader=preheader,
        legal_footer=footer_html,
        privacy_url=privacy_url,
    )


def safe_text(value: str) -> str:
    return escape(value or "", quote=True)
