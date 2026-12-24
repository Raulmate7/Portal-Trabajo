"""Cliente interno idempotente para invalidación ISR/Redis en /api/internal/revalidate (R3-M07-015)."""

from __future__ import annotations

import os
import sys
import time
from typing import Iterable, Optional

import requests

_MAX_PATHS_PER_REQ = 50
_MAX_TAGS_PER_REQ = 20


def _dedupe(items: Optional[Iterable[str]]) -> list[str]:
    if not items:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        val = str(item or "").strip()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return out


def _post_chunk(url: str, payload: dict[str, list[str]], headers: dict[str, str], timeout: float) -> bool:
    for attempt in range(2):
        try:
            resp = requests.post(url, json=payload, headers=headers, timeout=timeout)
            if resp.status_code == 200:
                return True
            if resp.status_code in (502, 503, 504) and attempt == 0:
                time.sleep(0.5)
                continue
            print(f"⚠️ [revalidate] HTTP {resp.status_code} en {url}", file=sys.stderr)
            return False
        except Exception as exc:
            if attempt == 0:
                time.sleep(0.5)
                continue
            print(f"⚠️ [revalidate] error ({type(exc).__name__})", file=sys.stderr)
            return False
    return False


def trigger_revalidate(
    *,
    paths: Optional[Iterable[str]] = None,
    tags: Optional[Iterable[str]] = None,
    timeout: float = 5.0,
) -> bool:
    """Solicita revalidación local loopback en Next.js con chunking (50 paths / 20 tags) y 1 reintento."""
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if not cron_secret:
        return False

    local_url = os.getenv("INTERNAL_REVALIDATE_URL", "http://127.0.0.1:3000/api/internal/revalidate").strip()
    headers = {
        "Authorization": f"Bearer {cron_secret}",
        "x-cron-secret": cron_secret,
        "Content-Type": "application/json",
    }

    clean_paths = _dedupe(paths)
    clean_tags = _dedupe(tags)
    if not clean_paths and not clean_tags:
        return False

    all_ok = True
    path_chunks = [clean_paths[i : i + _MAX_PATHS_PER_REQ] for i in range(0, len(clean_paths), _MAX_PATHS_PER_REQ)] or [[]]
    tag_chunks = [clean_tags[i : i + _MAX_TAGS_PER_REQ] for i in range(0, len(clean_tags), _MAX_TAGS_PER_REQ)] or [[]]

    total_calls = max(len(path_chunks), len(tag_chunks))
    for i in range(total_calls):
        payload: dict[str, list[str]] = {}
        if i < len(path_chunks) and path_chunks[i]:
            payload["paths"] = path_chunks[i]
        if i < len(tag_chunks) and tag_chunks[i]:
            payload["tags"] = tag_chunks[i]
        if payload and not _post_chunk(local_url, payload, headers, timeout):
            all_ok = False
    return all_ok
