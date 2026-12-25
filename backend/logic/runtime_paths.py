import logging
import os
import tempfile
from pathlib import Path
from typing import Optional


DEFAULT_SERVER_RUNTIME_DIR = "/var/lib/portal_empleo/runtime"
_LOG = logging.getLogger("portal.runtime_paths")


def _ensure_private_tmp_dir(base: Path) -> Path:
    """R3-M10-027: En fallback /tmp usa sufijo por UID, modo 0o700 y rechaza symlinks/otros propietarios."""
    if base.is_symlink():
        raise RuntimeError(f"Ruta temporal insegura (symlink rechazado): {base}")
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    st = base.lstat()
    if st.st_uid != os.getuid():
        raise RuntimeError(f"Ruta temporal insegura (propietario inesperado): {base}")
    try:
        os.chmod(base, 0o700)
    except OSError:
        pass
    return base


def get_runtime_dir(subdir: Optional[str] = None) -> str:
    """Resolve the runtime output directory outside the Git working tree (M10-041, R3-M10-027).

    Never falls back into the repository tree when PORTAL_RUNTIME_DIR or
    /var/lib/portal_empleo exists in production and fails due to permissions.
    """
    configured = os.getenv("PORTAL_RUNTIME_DIR", "").strip()
    server_base = Path(DEFAULT_SERVER_RUNTIME_DIR)
    in_prod_env = bool(configured) or server_base.exists() or server_base.parent.exists()
    uid_tmp = Path(tempfile.gettempdir()) / f"portal_empleo_runtime_{os.getuid()}"

    if configured:
        base = Path(configured)
    elif (server_base.exists() and os.access(server_base, os.W_OK)) or (
        server_base.parent.exists() and os.access(server_base.parent, os.W_OK)
    ):
        base = server_base
    elif in_prod_env:
        base = _ensure_private_tmp_dir(uid_tmp)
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
        safe_tmp = _ensure_private_tmp_dir(uid_tmp)
        safe_target = safe_tmp / subdir if subdir else safe_tmp
        _LOG.warning("Error creando runtime dir '%s' (%s); usando %s", target, exc, safe_target)
        safe_target.mkdir(mode=0o700, parents=True, exist_ok=True)
        return str(safe_target)
