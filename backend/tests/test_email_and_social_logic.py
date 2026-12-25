import unittest
from unittest.mock import patch

from logic import email_renderer, email_transport, social_sanitize


class TestEmailAndSocialLogic(unittest.TestCase):
    def test_email_renderer_escapes_text_and_includes_footer(self):
        self.assertEqual(email_renderer.safe_text('<b>"x"</b>'), "&lt;b&gt;&quot;x&quot;&lt;/b&gt;")
        html = email_renderer.render_email_html(
            subject="Alerta <script>",
            body_html="<p>Oferta Python</p>",
            unsubscribe_url="https://portalempleoit.com/api/unsubscribe?t=abc",
            preheader="Nuevas vacantes",
            legal_footer="Portal Trabajo IT · NIF test",
        )
        self.assertIn("Oferta Python", html)
        self.assertIn("Darse de baja en un clic", html)
        self.assertIn("Portal Trabajo IT · NIF test", html)
        self.assertNotIn("<script>", html)

    def test_email_transport_plain_text_and_resend_bounce_classification(self):
        plain = email_transport.html_to_plain_text(
            "<html><title>No mostrar</title><body><p>Hola <a href='https://portalempleoit.com'>Portal</a></p></body></html>",
            unsubscribe_url="https://portalempleoit.com/darse-de-baja",
        )
        self.assertNotIn("No mostrar", plain)
        self.assertIn("Portal (https://portalempleoit.com)", plain)
        self.assertIn("https://portalempleoit.com/darse-de-baja", plain)

        self.assertFalse(
            email_transport._is_resend_recipient_bounce(400, '{"name":"invalid_api_key","message":"API key invalid"}')
        )
        self.assertTrue(
            email_transport._is_resend_recipient_bounce(422, '{"name":"validation_error","message":"Invalid recipient email address"}')
        )

    def test_social_sanitize_blocks_spam_urls_and_redacts_auth_alerts(self):
        self.assertEqual(social_sanitize.sanitize_social_text("Dev\nhttps://evil.com  Senior"), "Dev Senior")
        self.assertFalse(social_sanitize.is_safe_social_job("Crypto Airdrop Dev", "SpamCo"))
        self.assertFalse(social_sanitize.is_safe_social_job("Role https://evil.com", "Co"))
        self.assertTrue(social_sanitize.is_safe_social_job("Senior Python Engineer", "Acme Tech"))
        self.assertEqual(social_sanitize.truncate_for_platform("abcdef", 4), "abc…")

        with patch("logic.social_sanitize.notify_telegram_topic") as mock_tg:
            social_sanitize.notify_admin_auth_error("Twitter", 401, "Bearer super_secret_token_123456")
            mock_tg.assert_called_once()
            sent_msg = mock_tg.call_args.args[1]
            self.assertNotIn("super_secret_token_123456", sent_msg)


if __name__ == "__main__":
    unittest.main()
