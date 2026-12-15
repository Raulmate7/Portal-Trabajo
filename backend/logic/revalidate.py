"""Cliente interno idempotente para invalidación ISR/Redis en /api/internal/revalidate (M09-014)."""

from __future__ import annotations

import os
from typing import Iterable, Optional

import requests


def trigger_revalidate(
    *,
    paths: Optional[Iterable[str]] = None,
    tags: Optional[Iterable[str]] = None,
    timeout: float = 5.0,
) -> bool:
    """Solicita revalidación local loopback en Next.js usando CRON_SECRET."""
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if not cron_secret:
        return False

    local_url = os.getenv("INTERNAL_REVALIDATE_URL", "http://127.0.0.1:3000/api/internal/revalidate").strip()
    payload: dict[str, list[str]] = {}
    if paths:
        payload["paths"] = [str(p) for p in paths if str(p).strip()]
    if tags:
        payload["tags"] = [str(t) for t in tags if str(t).strip()]
    if not payload:
        return False

    try:
        resp = requests.post(
            local_url,
            json=payload,
            headers={
                "Authorization": f"Bearer {cron_secret}",
                "x-cron-secret": cron_secret,
                "Content-Type": "application/json",
            },
            timeout=timeout,
        )
        return resp.status_code == 200
    except Exception:
        return False
