import logging
import os
import tempfile
from pathlib import Path
from typing import Optional


DEFAULT_SERVER_RUNTIME_DIR = "/var/lib/portal_empleo/runtime"
_LOG = logging.getLogger("portal.runtime_paths")


def get_runtime_dir(subdir: Optional[str] = None) -> str:
    """Resolve the runtime output directory outside the Git working tree (M10-041).

    Never falls back into the repository tree when PORTAL_RUNTIME_DIR or
    /var/lib/portal_empleo exists in production and fails due to permissions.
    """
    configured = os.getenv("PORTAL_RUNTIME_DIR", "").strip()
    server_base = Path(DEFAULT_SERVER_RUNTIME_DIR)
    in_prod_env = bool(configured) or server_base.exists() or server_base.parent.exists()

    if configured:
        base = Path(configured)
    elif (server_base.exists() and os.access(server_base, os.W_OK)) or (
        server_base.parent.exists() and os.access(server_base.parent, os.W_OK)
    ):
        base = server_base
    elif in_prod_env:
        base = Path(tempfile.gettempdir()) / "portal_empleo_runtime"
        _LOG.warning("Fallback runtime dir fuera del árbol Git por permisos en servidor: %s", base)
    else:
        repo_root = Path(__file__).resolve().parents[2]
        base = repo_root / ".runtime"

    target = base / subdir if subdir else base
    try:
        target.mkdir(parents=True, exist_ok=True)
        return str(target)
    except OSError as exc:
        if not in_prod_env:
            raise
        safe_tmp = Path(tempfile.gettempdir()) / "portal_empleo_runtime"
        safe_target = safe_tmp / subdir if subdir else safe_tmp
        _LOG.warning("Error creando runtime dir '%s' (%s); usando %s", target, exc, safe_target)
        safe_target.mkdir(parents=True, exist_ok=True)
        return str(safe_target)
