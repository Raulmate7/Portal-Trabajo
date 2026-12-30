"""Adaptador desacoplado de proveedores de empleo de relleno (backfill/afiliación).

DESACTIVADO POR DEFECTO (`ENABLE_BACKFILL_FEEDS=true` explícito requerido).
No mezclar resultados de feeds externos sin licencia escrita ni contaminar las
estadísticas salariales propias de `portalempleoit.com`.

Restricciones contractuales conocidas (revisar antes de activar):
- Adzuna: exige licencia escrita para uso comercial/reventa y prohíbe almacenar
  agregados salariales sin autorización.
- Careerjet: vincula cada llamada API a una vista real del usuario y obliga a
  usar sus URLs de tracking.
- Jooble / Talent.com: requieren aprobación comercial y atribución obligatoria.
"""

from __future__ import annotations

import os
from abc import ABC, abstractmethod
from typing import Any


class JobFeedProvider(ABC):
    provider_name: str = "base"

    @abstractmethod
    def is_enabled(self) -> bool:
        """Indica si el proveedor está autorizado y habilitado por configuración."""

    @abstractmethod
    def fetch_backfill_jobs(self, *, query: str = "", location: str = "", limit: int = 10) -> list[dict[str, Any]]:
        """Devuelve vacantes de relleno solo en tiempo de consulta (sin persistir agregados)."""


class DisabledJobFeedProvider(JobFeedProvider):
    """Implementación segura por defecto: nunca llama a APIs externas ni devuelve datos."""

    provider_name = "disabled"

    def is_enabled(self) -> bool:
        return False

    def fetch_backfill_jobs(self, *, query: str = "", location: str = "", limit: int = 10) -> list[dict[str, Any]]:
        return []


def get_active_backfill_provider() -> JobFeedProvider:
    """Devuelve el proveedor activo únicamente si ENABLE_BACKFILL_FEEDS=true."""
    if os.getenv("ENABLE_BACKFILL_FEEDS", "").strip().lower() != "true":
        return DisabledJobFeedProvider()
    return DisabledJobFeedProvider()
