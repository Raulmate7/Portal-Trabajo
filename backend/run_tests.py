"""Runner unificado de tests backend con pytest (paridad local / CI, M10-025)."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def main() -> int:
    backend_dir = Path(__file__).resolve().parent
    os.chdir(backend_dir)
    if str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))
    os.environ["PYTHONPATH"] = str(backend_dir)

    print("🧪 Iniciando ejecución de tests automatizados (pytest) en Portal Trabajo IT...")
    print("=====================================================================")

    import pytest

    args = sys.argv[1:] or ["tests", "-q"]
    code = pytest.main(args)
    print("=====================================================================")
    if code == 0:
        print("✅ ¡Todos los tests pasaron con éxito!")
    else:
        print(f"❌ Algunos tests fallaron (exit={code}).")
    return int(code)


if __name__ == "__main__":
    raise SystemExit(main())
