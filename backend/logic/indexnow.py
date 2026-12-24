import os
import urllib.parse
from typing import List

import requests


def get_indexnow_key() -> str:
    return (os.getenv("INDEXNOW_KEY") or "").strip()


def submit_urls_to_indexnow(urls: List[str], frontend_url: str, timeout: int = 15) -> bool:
    """Envía URLs a IndexNow usando exclusivamente INDEXNOW_KEY de entorno (SEC-047)."""
    if not urls:
        return True

    key = get_indexnow_key()
    if not key:
        print("⚠️ INDEXNOW_KEY no configurado en el entorno; omitiendo envío a IndexNow.")
        return False

    clean_frontend = frontend_url.rstrip("/")
    host = urllib.parse.urlparse(clean_frontend).netloc
    chunk_size = 5000
    all_ok = True
    with requests.Session() as session:
        for i in range(0, len(urls), chunk_size):
            batch = urls[i : i + chunk_size]
            payload = {
                "host": host,
                "key": key,
                "keyLocation": f"{clean_frontend}/{key}.txt",
                "urlList": batch,
            }

            try:
                res = session.post(
                    "https://api.indexnow.org/indexnow",
                    json=payload,
                    headers={"Content-Type": "application/json; charset=utf-8"},
                    timeout=timeout,
                )
                if res.status_code in (200, 202):
                    print(f"✅ IndexNow envío exitoso (HTTP {res.status_code}) para {len(batch)} URLs.")
                else:
                    print(f"⚠️ IndexNow respuesta HTTP {res.status_code}: {res.text[:200]}")
                    all_ok = False
            except Exception as exc:
                print(f"❌ Error de red enviando a IndexNow: {exc}")
                all_ok = False

    return all_ok
