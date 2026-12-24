"""
Transporte unificado de correo transaccional/newsletter (BACK-020, BACK-035).

Soporta:
1. Envío vía API HTTP de Resend (si `RESEND_API_KEY` está configurada) con reintentos y backoff exponencial.
2. Fallback automático a SMTP autenticado (`EMAIL_USER`/`SMTP_USER` + `EMAIL_PASSWORD`/`SMTP_PASS`)
   con reconexión por micro-lotes (`BATCH_SIZE = 50`), TLS verificada y backoff exponencial.
3. Registro automático de rebotes duros (`SMTPRecipientsRefused` / 422 bounce) en `email_suppression_list`.
4. Sanitización de cabeceras (RFC 5322) y cabeceras `List-Unsubscribe` / `List-Unsubscribe-Post` (RFC 8058).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import smtplib
import ssl
import time
import email.utils
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Optional

from bs4 import BeautifulSoup
import requests

from logic.legal import build_unsubscribe_headers, sanitize_header
from logic.privacy import mask_email


_NON_RECIPIENT_RESEND_ERRORS = (
    "invalid_api_key",
    "missing_api_key",
    "restricted_api_key",
    "not_found",
    "rate_limit_exceeded",
    "application_error",
    "internal_server_error",
    "invalid_from_address",
    "missing_required_field",
    "invalid_access",
)
_RECIPIENT_BOUNCE_RE = re.compile(
    r"(?:\bhard\s*bounce\b|\bbounced?\b|\bsuppressed\b|\bunsubscribed\b|"
    r"\brecipient\b.*\b(?:invalid|blocked|rejected|does\s+not\s+exist)\b|"
    r"\bto\b.*\b(?:invalid|email\s+address)\b|"
    r"\binvalid\s+`?to`?\b|\binvalid\s+recipient\b|\bdoes\s+not\s+exist\b)",
    re.IGNORECASE,
)


def _is_resend_recipient_bounce(status_code: int, body_text: str) -> bool:
    """Solo trata 400/422 de Resend como hard bounce cuando el error apunta explícitamente al destinatario."""
    if status_code not in (400, 422):
        return False
    name = ""
    message = body_text or ""
    try:
        parsed = json.loads(body_text or "")
        if isinstance(parsed, dict):
            name = str(parsed.get("name") or "").strip().lower()
            message = str(parsed.get("message") or body_text or "").strip()
    except Exception:
        pass
    if name in _NON_RECIPIENT_RESEND_ERRORS:
        return False
    msg_lower = message.lower()
    if any(tok in msg_lower for tok in ("from address", "api key", "reply_to", "reply-to", "domain is not verified")):
        return False
    return bool(_RECIPIENT_BOUNCE_RE.search(message))


def html_to_plain_text(html_body: str, unsubscribe_url: str = "") -> str:
    """Convierte HTML de email a alternativa text/plain preservando enlaces útiles y baja (M07-035)."""
    soup = BeautifulSoup(html_body or "", "html.parser")
    for tag in soup(["script", "style", "img", "title"]):
        tag.decompose()
    for a in soup.find_all("a", href=True):
        label = a.get_text(" ", strip=True)
        href = str(a["href"]).strip()
        if href and label and href not in label:
            a.replace_with(f"{label} ({href})")
    text = soup.get_text("\n", strip=True)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if unsubscribe_url and unsubscribe_url not in text:
        text = f"{text}\n\n---\nDarme de baja: {unsubscribe_url}".strip()
    return text


class PermanentEmailBounce(Exception):
    """Error permanente de destinatario (hard bounce)."""


class EmailTransportClient:
    """Cliente reutilizable para envío por lotes con Resend + fallback SMTP."""

    def __init__(
        self,
        batch_size: int = 50,
        conn: Optional[Any] = None,
        cur: Optional[Any] = None,
    ) -> None:
        self.batch_size = max(1, batch_size)
        self.conn = conn
        self.cur = cur

        self.resend_api_key = (os.getenv("RESEND_API_KEY") or "").strip()
        self.resend_from = (
            os.getenv("RESEND_FROM_EMAIL")
            or os.getenv("FROM_EMAIL")
            or os.getenv("EMAIL_USER")
            or os.getenv("SMTP_USER")
            or "Portal Trabajo IT <noreply@portalempleoit.com>"
        ).strip()

        self.smtp_host = (os.getenv("SMTP_HOST") or "smtp.gmail.com").strip()
        self.smtp_port = int(os.getenv("SMTP_PORT") or "587")
        self.smtp_user = (os.getenv("EMAIL_USER") or os.getenv("SMTP_USER") or "").strip()
        self.smtp_pass = (os.getenv("EMAIL_PASSWORD") or os.getenv("SMTP_PASS") or "").strip()
        self.from_email = (os.getenv("FROM_EMAIL") or self.smtp_user or "contacto@portalempleoit.com").strip()
        self.reply_to = (os.getenv("REPLY_TO_EMAIL") or os.getenv("LEGAL_EMAIL") or "contacto@portalempleoit.com").strip()

        self._smtp: Optional[smtplib.SMTP] = None
        self._sent_in_batch = 0
        self._last_resend_ts = 0.0
        self._http_session: requests.Session = requests.Session()

    def is_configured(self) -> bool:
        return bool(self.resend_api_key or (self.smtp_user and self.smtp_pass))

    def has_smtp(self) -> bool:
        return bool(self.smtp_user and self.smtp_pass)

    def _record_hard_bounce(self, email: str) -> None:
        if not self.cur or not self.conn:
            return
        try:
            email_hash = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()
            self.cur.execute(
                "INSERT IGNORE INTO email_suppression_list (email_hash, reason, created_at) VALUES (%s, 'hard_bounce', NOW())",
                (email_hash,),
            )
            self.conn.commit()
        except Exception:
            try:
                self.conn.rollback()
            except Exception:
                pass

    def _open_smtp(self) -> smtplib.SMTP:
        if not self.has_smtp():
            raise RuntimeError("Credenciales SMTP no configuradas.")
        ssl_ctx = ssl.create_default_context()
        if self.smtp_port == 465:
            srv: smtplib.SMTP = smtplib.SMTP_SSL(self.smtp_host, self.smtp_port, timeout=30, context=ssl_ctx)
        else:
            srv = smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=30)
            srv.ehlo()
            srv.starttls(context=ssl_ctx)
            srv.ehlo()
        srv.login(self.smtp_user, self.smtp_pass)
        self._smtp = srv
        self._sent_in_batch = 0
        return srv

    def ensure_ready(self) -> None:
        """Valida conectividad inicial antes de empezar un lote."""
        if not self.is_configured():
            raise RuntimeError("Ni RESEND_API_KEY ni credenciales SMTP están configuradas en .env.")
        if not self.resend_api_key and self.has_smtp():
            self._open_smtp()

    def close(self) -> None:
        if self._smtp is not None:
            try:
                self._smtp.quit()
            except Exception:
                pass
            self._smtp = None
            self._sent_in_batch = 0
        try:
            self._http_session.close()
        except Exception:
            pass

    def __enter__(self) -> "EmailTransportClient":
        return self

    def __exit__(self, _exc_type, _exc_val, _exc_tb) -> None:
        self.close()

    def _send_via_resend(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        unsubscribe_url: str = "",
        text_body: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> None:
        from_val = self.resend_from if "<" in self.resend_from else f"Portal Trabajo IT <{self.resend_from}>"
        headers: dict[str, str] = {}
        if unsubscribe_url:
            headers.update(build_unsubscribe_headers(unsubscribe_url))
            headers["Precedence"] = "bulk"

        plain_text = text_body if text_body is not None else html_to_plain_text(html_body, unsubscribe_url)
        payload = {
            "from": from_val,
            "to": [to_email],
            "reply_to": sanitize_header(self.reply_to),
            "subject": sanitize_header(subject),
            "html": html_body,
            "text": plain_text,
            "headers": headers,
        }
        data = json.dumps(payload).encode("utf-8")
        idem_key = idempotency_key or hashlib.sha256(
            f"{to_email.strip().lower()}|{subject}|{int(time.time() // 3600)}".encode("utf-8")
        ).hexdigest()[:32]

        last_err: Optional[Exception] = None
        for attempt in range(3):
            if os.getenv("DISABLE_EMAIL_PACING", "false").lower() != "true" and self._last_resend_ts > 0:
                elapsed = time.monotonic() - self._last_resend_ts
                if elapsed < 0.55:
                    time.sleep(0.55 - elapsed)
            try:
                resp = self._http_session.post(
                    "https://api.resend.com/emails",
                    data=data,
                    headers={
                        "Authorization": f"Bearer {self.resend_api_key}",
                        "Content-Type": "application/json",
                        "User-Agent": "PortalEmpleoIT-Mailer/1.0",
                        "Idempotency-Key": idem_key,
                    },
                    timeout=15,
                )
                self._last_resend_ts = time.monotonic()
                if 200 <= resp.status_code < 300:
                    return
                body_text = (resp.text or "")[:400]
                if _is_resend_recipient_bounce(resp.status_code, body_text):
                    raise PermanentEmailBounce(f"Resend {resp.status_code}: {body_text[:240]}")
                last_err = RuntimeError(f"Resend HTTP {resp.status_code}: {body_text[:240]}")
                if resp.status_code == 429:
                    retry_hdr = getattr(resp, "headers", {}).get("Retry-After")
                    try:
                        wait_s = min(30.0, max(1.0, float(retry_hdr))) if retry_hdr else (2 ** attempt)
                    except (TypeError, ValueError):
                        wait_s = 2 ** attempt
                    if attempt < 2:
                        time.sleep(wait_s)
                        continue
                if resp.status_code not in (429, 500, 502, 503, 504):
                    break
            except PermanentEmailBounce:
                raise
            except Exception as err:
                last_err = err
            if attempt < 2:
                time.sleep(2 ** attempt)

        raise last_err or RuntimeError("Fallo desconocido enviando vía Resend")

    def _send_via_smtp(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        unsubscribe_url: str = "",
        from_display: Optional[str] = None,
        text_body: Optional[str] = None,
    ) -> None:
        if self._smtp is None or self._sent_in_batch >= self.batch_size:
            self.close()
            self._open_smtp()

        msg = MIMEMultipart("alternative")
        sender = from_display or f"Portal Trabajo IT <{self.from_email}>"
        msg["From"] = sanitize_header(sender)
        msg["To"] = sanitize_header(to_email)
        msg["Reply-To"] = sanitize_header(self.reply_to)
        msg["Subject"] = sanitize_header(subject)
        msg["Date"] = email.utils.formatdate(localtime=True)
        msg["Message-ID"] = email.utils.make_msgid(domain="portalempleoit.com")
        if unsubscribe_url:
            for k, v in build_unsubscribe_headers(unsubscribe_url).items():
                msg[k] = v
            msg["Precedence"] = "bulk"
        plain_text = text_body if text_body is not None else html_to_plain_text(html_body, unsubscribe_url)
        msg.attach(MIMEText(plain_text, "plain", "utf-8"))
        msg.attach(MIMEText(html_body, "html", "utf-8"))

        for attempt in range(3):
            try:
                assert self._smtp is not None
                self._smtp.send_message(msg)
                self._sent_in_batch += 1
                return
            except smtplib.SMTPRecipientsRefused as bounce_err:
                raise PermanentEmailBounce(str(bounce_err)) from bounce_err
            except (smtplib.SMTPServerDisconnected, smtplib.SMTPException, OSError) as smtp_err:
                if attempt == 2:
                    raise smtp_err
                time.sleep(2 ** attempt)
                self.close()
                self._open_smtp()

    def send(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        unsubscribe_url: str = "",
        from_display: Optional[str] = None,
    ) -> bool:
        """
        Envía un correo usando Resend si está configurado (con fallback automático a SMTP).
        Devuelve True si se entregó o False si ocurrió un hard bounce (registrado en supresión).
        """
        clean_to = (to_email or "").strip()
        if not clean_to:
            return False

        if self.resend_api_key:
            idem_key = hashlib.sha256(
                f"{clean_to.lower()}|{subject}|{int(time.time() // 3600)}".encode("utf-8")
            ).hexdigest()[:32]
            try:
                self._send_via_resend(
                    clean_to,
                    subject,
                    html_body,
                    unsubscribe_url=unsubscribe_url,
                    idempotency_key=idem_key,
                )
                return True
            except PermanentEmailBounce as bounce_err:
                print(f"  🚫 Rebote duro (hard bounce) para {mask_email(clean_to)}: {bounce_err}")
                self._record_hard_bounce(clean_to)
                return False
            except requests.exceptions.ReadTimeout as read_err:
                print(f"  ⚠️ Resend ReadTimeout para {mask_email(clean_to)} (sin fallback SMTP para evitar duplicados): {read_err}")
                raise
            except Exception as resend_err:
                if not self.has_smtp():
                    raise resend_err
                print(f"  ⚠️ Resend falló para {mask_email(clean_to)} ({resend_err}); usando fallback SMTP...")

        if self.has_smtp():
            try:
                self._send_via_smtp(
                    clean_to,
                    subject,
                    html_body,
                    unsubscribe_url=unsubscribe_url,
                    from_display=from_display,
                )
                return True
            except PermanentEmailBounce as bounce_err:
                print(f"  🚫 Rebote duro (hard bounce) para {mask_email(clean_to)}: {bounce_err}")
                self._record_hard_bounce(clean_to)
                return False

        raise RuntimeError("No hay transporte de correo disponible (ni RESEND_API_KEY ni SMTP).")


def send_email_with_fallback(
    to_email: str,
    subject: str,
    html_body: str,
    unsubscribe_url: str = "",
    conn: Optional[Any] = None,
    cur: Optional[Any] = None,
) -> bool:
    """Helper puntual para enviar un correo único usando `EmailTransportClient`."""
    with EmailTransportClient(conn=conn, cur=cur) as transport:
        return transport.send(
            to_email=to_email,
            subject=subject,
            html_body=html_body,
            unsubscribe_url=unsubscribe_url,
        )
