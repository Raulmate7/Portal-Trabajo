"""Tests de regresión para Ola 1 · Lote 1D (M07 y M08 P0)."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from pydantic import BaseModel

from agents.llm_router import FreeLLMRouter, LLMCallMeta
from agents.server_doctor import format_telegram_summary, run_diagnosis
from logic.email_transport import EmailTransportClient, _is_resend_recipient_bounce
from logic.salary_parser import extract_salary_from_text, parse_salary


class _DummySchema(BaseModel):
    ok: bool


class TestR3Lote1D(unittest.TestCase):
    def test_m08_001_generate_structured_returns_2_tuple_and_preserves_errors(self):
        router = FreeLLMRouter(conn=None, agent_key="quality_gate")
        with patch("agents.llm_router.resolve_chain", return_value=[("gemini", "mock-model")]), \
             patch.object(router, "_provider_has_key", return_value=True), \
             patch.object(router, "_is_provider_billing_disabled", return_value=False), \
             patch.object(router, "_reserve_budget", return_value=True), \
             patch.object(router, "_call_gemini_interactions", side_effect=RuntimeError("gemini-402")):
            parsed, meta = router.generate_structured("calibrated_judge", "JSON test", _DummySchema, use_cache=False)
        self.assertIsNone(parsed)
        self.assertIsInstance(meta, LLMCallMeta)
        self.assertEqual(meta.errors, router.last_errors)
        self.assertEqual(len(meta.errors), 1)
        self.assertIn("gemini-402", meta.errors[0])

    def test_m08_002_server_doctor_telegram_summary_exists_and_escapes_html(self):
        self.assertTrue(callable(run_diagnosis))
        report = {
            "overall_status": "yellow",
            "since": "60m",
            "findings_count": 1,
            "areas": {
                "web": {
                    "label": "Web & <Túnel>",
                    "status": "yellow",
                    "findings": [
                        {"severity": "warn", "event_type": "portal_health_degraded", "title": "Check <script>alert(1)</script>"}
                    ],
                }
            },
            "top_fingerprints": [{"fingerprint": "abc123", "count": 4, "sample": "err user@example.com"}],
        }
        summary = format_telegram_summary(report)
        self.assertNotIn("<script>", summary)
        self.assertIn("&lt;script&gt;", summary)
        self.assertIn("portal_health_degraded", summary)
        self.assertNotIn("user@example.com", summary)

    def test_m08_003_emitters_use_immediate_for_critical_p0(self):
        for rel in (
            "agents/watchdog.py",
            "agents/maint_inspector.py",
            "agents/error_sentinel.py",
            "agents/seclegal/findings.py",
        ):
            src = (BACKEND_DIR / rel).read_text(encoding="utf-8")
            self.assertIn('telegram_delivery="immediate"', src, rel)
        messenger_src = (BACKEND_DIR / "agents/messenger.py").read_text(encoding="utf-8")
        self.assertIn("IN ('immediate', 'queued_window')", messenger_src)
        self.assertIn("from agents.server_doctor import format_telegram_summary, run_diagnosis", messenger_src)

    def test_m07_002_salary_parser_no_false_cad_aud_or_users_range(self):
        self.assertEqual(parse_salary("30.000 - 45.000 € según mercado")[2], "EUR")
        self.assertEqual(parse_salary("40.000 € certificado")[2], "EUR")
        self.assertEqual(parse_salary("auditoría 50.000 €")[2], "EUR")
        self.assertEqual(parse_salary("CAD 80,000 - 100,000")[2], "CAD")
        self.assertEqual(parse_salary("AUD 90,000")[2], "AUD")
        # No extraer rango de usuarios como salario
        self.assertEqual(extract_salary_from_text("Manejamos entre 10.000 y 20.000 usuarios activos")[0], None)
        # Sí extraer si hay contexto salarial explícito
        v_min, v_max, cur, _ = extract_salary_from_text("Salario bruto anual entre 35.000 y 45.000")
        self.assertEqual((v_min, v_max, cur), (35000.0, 45000.0, "EUR"))

    def test_m07_003_referral_notifications_uses_subscriber_email(self):
        src = (BACKEND_DIR / "send_referral_notifications.py").read_text(encoding="utf-8")
        self.assertIn("FROM email_deliveries WHERE LOWER(TRIM(subscriber_email)) = LOWER(TRIM(%s))", src)
        self.assertIn("INSERT IGNORE INTO email_deliveries (campaign_key, subscriber_email, status) VALUES (%s, %s, 'sent')", src)
        self.assertNotIn("FROM email_deliveries WHERE LOWER(TRIM(email))", src)
        self.assertNotIn("INSERT IGNORE INTO email_deliveries (email,", src)
        self.assertIn("build_track_click_url", src)

    def test_m07_004_resend_bounce_classification_and_idempotency(self):
        self.assertFalse(_is_resend_recipient_bounce(422, '{"name":"invalid_api_key","message":"API key is invalid"}'))
        self.assertFalse(_is_resend_recipient_bounce(422, '{"name":"validation_error","message":"Invalid from address"}'))
        self.assertFalse(_is_resend_recipient_bounce(404, '{"name":"not_found","message":"Email not found"}'))
        self.assertTrue(_is_resend_recipient_bounce(422, '{"name":"validation_error","message":"Recipient email address is suppressed"}'))
        self.assertTrue(_is_resend_recipient_bounce(422, '{"name":"validation_error","message":"The `to` field is invalid"}'))

        import requests
        client = EmailTransportClient()
        client.resend_api_key = "re_test_key"
        client.smtp_user = "u@example.com"
        client.smtp_pass = "secret"
        with patch.object(client, "_send_via_resend", side_effect=requests.exceptions.ReadTimeout("timeout")), \
             patch.object(client, "_send_via_smtp") as mock_smtp:
            with self.assertRaises(requests.exceptions.ReadTimeout):
                client.send("user@example.com", "Test Subject", "<p>hi</p>")
            mock_smtp.assert_not_called()

        # Verificar cabeceras Date y Message-ID en SMTP
        src = (BACKEND_DIR / "logic/email_transport.py").read_text(encoding="utf-8")
        self.assertIn('msg["Date"]', src)
        self.assertIn('msg["Message-ID"]', src)
        self.assertIn("Idempotency-Key", src)


if __name__ == "__main__":
    unittest.main()
