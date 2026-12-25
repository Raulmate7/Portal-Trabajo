import asyncio
import base64
import inspect
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from agents import maintainer
from agents.llm_router import sanitize_pii_for_llm
from logic.privacy import redact_secrets
from logic.ssrf import async_safe_http_get, async_safe_http_head


class _FakeAsyncClient:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    async def head(self, url, headers=None, **kwargs):
        self.calls.append(("HEAD", url))
        return self.responses.pop(0)

    async def get(self, url, headers=None, **kwargs):
        self.calls.append(("GET", url))
        return self.responses.pop(0)

    async def request(self, method, url, headers=None, **kwargs):
        self.calls.append((method, url))
        return self.responses.pop(0)


class TestSecurityHighBackend(unittest.TestCase):
    def test_async_ssrf_blocks_redirect_to_localhost_and_metadata(self):
        client = _FakeAsyncClient(
            [
                SimpleNamespace(status_code=302, headers={"Location": "http://127.0.0.1:8080/admin"}),
            ]
        )
        with patch("logic.ssrf.resolve_and_validate_public_ips", return_value=["93.184.216.34"]):
            with self.assertRaises(TypeError):
                asyncio.run(async_safe_http_head(client, "https://example.com/job"))
            with self.assertRaises(ValueError):
                asyncio.run(async_safe_http_head(client, "https://example.com/job", allow_unpinned_client=True))
        self.assertEqual(client.calls[0], ("HEAD", "https://example.com/job"))

    def test_async_ssrf_blocks_metadata_redirect_and_excess_hops(self):
        client = _FakeAsyncClient(
            [
                SimpleNamespace(status_code=301, headers={"Location": "http://169.254.169.254/latest/meta-data"}),
            ]
        )
        with patch("logic.ssrf.resolve_and_validate_public_ips", return_value=["93.184.216.34"]):
            with self.assertRaises(ValueError):
                asyncio.run(async_safe_http_get(client, "https://example.com/feed.xml", allow_unpinned_client=True))

        loop_client = _FakeAsyncClient(
            [SimpleNamespace(status_code=302, headers={"Location": "https://example.com/next"}) for _ in range(5)]
        )
        with patch("logic.ssrf.resolve_and_validate_public_ips", return_value=["93.184.216.34"]):
            with self.assertRaises(ValueError):
                asyncio.run(
                    async_safe_http_get(loop_client, "https://example.com/start", max_redirects=2, allow_unpinned_client=True)
                )

    def test_redact_secrets_and_pii_sanitization(self):
        raw = (
            "Err https://api.telegram.org/bot123456789:AAHfakeBotTokenSecret1234567890/sendMessage "
            "ghp_abcdefghijklmnopqrstuvwxyz123456 "
            "sk_live_FAKEKEY0000000000000000 whsec_0123456789abcdef012345 "
            "re_abc123def456ghi789 gsk_12345678901234567890abcd "
            "AIzaSyDummyKeyForTest1234567890abcdef "
            "user@example.com 192.168.1.50 2001:0db8:85a3:0000:0000:8a2e:0370:7334 "
            "+34 612 345 678 12345678Z"
        )
        redacted = redact_secrets(raw)
        self.assertNotIn("AAHfakeBotTokenSecret", redacted)
        self.assertNotIn("ghp_abcdefghijklmnopqrstuvwxyz", redacted)
        self.assertNotIn("sk_live_FAKEKEY", redacted)
        self.assertNotIn("whsec_0123456789", redacted)
        self.assertNotIn("re_abc123def456", redacted)
        self.assertNotIn("gsk_12345678901234567890", redacted)
        self.assertNotIn("AIzaSyDummyKey", redacted)

        sanitized = sanitize_pii_for_llm(raw)
        self.assertNotIn("user@example.com", sanitized)
        self.assertNotIn("192.168.1.50", sanitized)
        self.assertNotIn("2001:0db8", sanitized)
        self.assertNotIn("612 345 678", sanitized)
        self.assertNotIn("12345678Z", sanitized)

    def test_maintainer_uses_git_extraheader_without_askpass_file(self):
        src = inspect.getsource(maintainer._open_github_autofix_pr)
        self.assertIn("GIT_CONFIG_COUNT", src)
        self.assertIn("http.https://github.com/.extraheader", src)
        self.assertNotIn("git_askpass.sh", src)
        self.assertNotIn("https://x-access-token:", src)

    def test_async_ssrf_httpx_ip_pinning_and_max_bytes(self):
        import httpx
        from logic import ssrf

        # No debe haber definiciones duplicadas en ssrf.py
        ssrf_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "logic", "ssrf.py")
        with open(ssrf_path, encoding="utf-8") as fh:
            ssrf_src = fh.read()
        self.assertEqual(ssrf_src.count("async def async_safe_http_request("), 1)

        seen = []

        async def _run():
            async def handler(request: httpx.Request) -> httpx.Response:
                seen.append((str(request.url), request.headers.get("host"), request.extensions.get("sni_hostname")))
                return httpx.Response(200, content=b"A" * 100)

            transport = httpx.MockTransport(handler)
            async with httpx.AsyncClient(transport=transport) as client:
                with patch("logic.ssrf.resolve_and_validate_public_ips", return_value=["93.184.216.34"]):
                    ok_resp = await async_safe_http_get(client, "https://example.com/ok", max_bytes=200)
                    self.assertEqual(ok_resp.content, b"A" * 100)
                    with self.assertRaises(ValueError):
                        await async_safe_http_get(client, "https://example.com/big", max_bytes=50)

        asyncio.run(_run())
        self.assertTrue(seen[0][0].startswith("https://93.184.216.34/"))
        self.assertEqual(seen[0][1], "example.com")
        self.assertEqual(seen[0][2], "example.com")


if __name__ == "__main__":
    unittest.main()
