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
import smtplib
import ssl
import time
import urllib.error
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Optional

from logic.legal import build_unsubscribe_headers, sanitize_header
from logic.privacy import mask_email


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

        self._smtp: Optional[smtplib.SMTP] = None
        self._sent_in_batch = 0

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
    ) -> None:
        from_val = self.resend_from if "<" in self.resend_from else f"Portal Trabajo IT <{self.resend_from}>"
        headers: dict[str, str] = {}
        if unsubscribe_url:
            headers.update(build_unsubscribe_headers(unsubscribe_url))

        payload = {
            "from": from_val,
            "to": [to_email],
            "subject": sanitize_header(subject),
            "html": html_body,
            "headers": headers,
        }
        data = json.dumps(payload).encode("utf-8")

        last_err: Optional[Exception] = None
        for attempt in range(3):
            req = urllib.request.Request(
                "https://api.resend.com/emails",
                data=data,
                headers={
                    "Authorization": f"Bearer {self.resend_api_key}",
                    "Content-Type": "application/json",
                    "User-Agent": "PortalEmpleoIT-Mailer/1.0",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    if 200 <= resp.status < 300:
                        return
                    raise RuntimeError(f"Resend HTTP {resp.status}")
            except urllib.error.HTTPError as http_err:
                body_text = ""
                try:
                    body_text = http_err.read().decode("utf-8", errors="ignore")[:240]
                except Exception:
                    pass
                if http_err.code in (400, 422) and ("bounce" in body_text.lower() or "invalid" in body_text.lower()):
                    raise PermanentEmailBounce(f"Resend {http_err.code}: {body_text}") from http_err
                last_err = RuntimeError(f"Resend HTTP {http_err.code}: {body_text}")
                if http_err.code not in (429, 500, 502, 503, 504):
                    break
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
    ) -> None:
        if self._smtp is None or self._sent_in_batch >= self.batch_size:
            self.close()
            self._open_smtp()

        msg = MIMEMultipart("alternative")
        sender = from_display or f"Portal Trabajo IT <{self.from_email}>"
        msg["From"] = sanitize_header(sender)
        msg["To"] = sanitize_header(to_email)
        msg["Subject"] = sanitize_header(subject)
        if unsubscribe_url:
            for k, v in build_unsubscribe_headers(unsubscribe_url).items():
                msg[k] = v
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
            try:
                self._send_via_resend(clean_to, subject, html_body, unsubscribe_url=unsubscribe_url)
                return True
            except PermanentEmailBounce as bounce_err:
                print(f"  🚫 Rebote duro (hard bounce) para {mask_email(clean_to)}: {bounce_err}")
                self._record_hard_bounce(clean_to)
                return False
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
