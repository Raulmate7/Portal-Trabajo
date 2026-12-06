"""Persistencia JSON atómica en runtime para caché OSV, hashes ToS y estado de vigilancia."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from logic.runtime_paths import get_runtime_dir


def _state_path(name: str) -> Path:
    safe = re.sub(r"[^a-zA-Z0-9_.-]+", "_", name.strip()) or "default"
    base = Path(get_runtime_dir("security_legal")) / "state"
    base.mkdir(parents=True, exist_ok=True)
    return base / f"{safe}.json"


def load_state(name: str, default: Any = None) -> Any:
    """Carga estado JSON desde runtime; devuelve default si no existe o está corrupto."""
    path = _state_path(name)
    if not path.is_file():
        return {} if default is None else default
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        return data
    except Exception:
        return {} if default is None else default


def save_state(name: str, data: Any) -> Path:
    """Guarda estado JSON de forma atómica (archivo temporal en el mismo dir + os.replace)."""
    path = _state_path(name)
    payload = json.dumps(data, ensure_ascii=False, indent=2, default=str)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.stem}_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(payload)
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    return path
