import os
from html import escape
from typing import Optional
from jinja2 import Environment, FileSystemLoader, select_autoescape  # pyrefly: ignore[missing-import]
from logic.legal import get_legal_footer_identity

TEMPLATES_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates", "emails")

_env = Environment(
    loader=FileSystemLoader(TEMPLATES_DIR),
    autoescape=select_autoescape(["html", "xml"]),
)


def render_email_html(
    subject: str,
    body_html: str,
    unsubscribe_url: str = "",
    preheader: str = "",
    legal_footer: Optional[str] = None,
) -> str:
    """Renderiza un correo HTML sobre la plantilla maestra _base.html con autoescape y pie LSSI-CE (FUNC-059)."""
    template = _env.get_template("_base.html")
    footer_html = legal_footer if legal_footer is not None else get_legal_footer_identity()
    base_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com").rstrip("/")
    return template.render(
        subject=subject,
        body_html=body_html,
        unsubscribe_url=unsubscribe_url,
        preheader=preheader,
        legal_footer=footer_html,
        privacy_url=f"{base_url}/privacy",
    )


def safe_text(value: str) -> str:
    return escape(value or "", quote=True)
