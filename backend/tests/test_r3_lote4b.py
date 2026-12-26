import os
import unittest
from unittest.mock import patch

from logic import legal, privacy, ssrf, tdm


class TestR3Lote4B(unittest.TestCase):
    def test_ssrf_blocks_abbreviated_octal_hex_and_nat64_local(self):
        self.assertFalse(ssrf.is_safe_public_url("http://127.1/admin"))
        self.assertFalse(ssrf.is_safe_public_url("http://0x7f.0.0.1/"))
        self.assertFalse(ssrf.is_safe_public_url("http://2130706433/"))
        self.assertFalse(ssrf._is_public_ip("64:ff9b:1::1"))
        self.assertTrue(ssrf.is_safe_public_url("https://example.com/jobs"))

    def test_tdm_checks_policy_and_inverted_meta_attributes(self):
        self.assertEqual(tdm.DEFAULT_USER_AGENT, privacy.DEFAULT_USER_AGENT)
        self.assertTrue(tdm.has_html_tdm_reservation('<meta content="1" name="tdm-reservation">'))
        self.assertTrue(tdm.has_html_tdm_reservation('<meta content="noarchive" name="robots">'))
        self.assertTrue(tdm.has_html_tdm_reservation('<meta content="max-snippet:0" name="robots">'))
        with patch("logic.tdm._get_robot_parser", return_value=None):
            self.assertFalse(tdm.is_scraping_allowed("https://example.com/j", {"TDM-Policy": "https://example.com/policy.json"}))
            self.assertFalse(tdm.is_scraping_allowed("https://example.com/j", {"TDM-Reservation": " 0 , 1 "}))
            self.assertFalse(tdm.is_scraping_allowed("https://example.com/j", {"X-Robots-Tag": "max-snippet:0"}))
            self.assertTrue(tdm.is_scraping_allowed("https://example.com/j", {"X-Robots-Tag": "index, follow"}))

    def test_privacy_redacts_jwt_pem_and_env_secrets(self):
        raw = (
            "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij1234567890 "
            "-----BEGIN RSA " + "PRIVATE KEY-----\nMIIEowIBAAK\n-----END RSA " + "PRIVATE KEY----- "
            "SMTP_PASSWORD=supersecret ADMIN_SESSION_SECRET=abc123"
        )
        out = privacy.redact_secrets(raw)
        self.assertNotIn("eyJhbGciOiJIUzI1NiJ9", out)
        self.assertNotIn("MIIEowIBAAK", out)
        self.assertNotIn("supersecret", out)
        self.assertNotIn("abc123", out)

    def test_legal_tax_id_validation_and_html_escape(self):
        self.assertTrue(legal.is_valid_spanish_tax_id("12345678Z"))
        self.assertTrue(legal.is_valid_spanish_tax_id("B12345678"))
        self.assertFalse(legal.is_valid_spanish_tax_id("INVALID"))
        with patch.dict(
            os.environ,
            {
                "LEGAL_OWNER": "ACME <script>",
                "LEGAL_NIF": "12345678Z",
                "LEGAL_ADDRESS": "Calle Mayor 1",
                "LEGAL_EMAIL": "a@example.com",
            },
            clear=False,
        ):
            out = legal.get_legal_footer_identity()
            self.assertIn("&lt;script&gt;", out)
            self.assertNotIn("<script>", out)


if __name__ == "__main__":
    unittest.main()
