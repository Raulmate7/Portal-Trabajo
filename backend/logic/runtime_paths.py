import os
from pathlib import Path
from typing import Optional


DEFAULT_SERVER_RUNTIME_DIR = "/var/lib/portal_empleo/runtime"


def get_runtime_dir(subdir: Optional[str] = None) -> str:
    """Resolve the runtime output directory outside the Git working tree when available.

    Priority:
    1. PORTAL_RUNTIME_DIR environment variable.
    2. /var/lib/portal_empleo/runtime if /var/lib/portal_empleo exists and is writable.
    3. <repo_root>/.runtime (ignored via .gitignore) for local development/CI.
    """
    configured = os.getenv("PORTAL_RUNTIME_DIR", "").strip()
    if configured:
        base = Path(configured)
    else:
        server_base = Path(DEFAULT_SERVER_RUNTIME_DIR)
        if server_base.exists() and os.access(server_base, os.W_OK):
            base = server_base
        elif server_base.parent.exists() and os.access(server_base.parent, os.W_OK):
            base = server_base
        else:
            repo_root = Path(__file__).resolve().parents[2]
            base = repo_root / ".runtime"

    target = base / subdir if subdir else base
    target.mkdir(parents=True, exist_ok=True)
    return str(target)
