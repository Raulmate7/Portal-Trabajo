"""CLI único para lanzar agentes en subprocesos aislados (python -m agents.cli --run <key>)."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.blog_pruner import BlogPrunerAgent
from agents.enricher import EnricherAgent
from agents.error_sentinel import ErrorSentinelAgent
from agents.freshness import FreshnessAgent
from agents.legal_content import LegalContentAgent
from agents.legal_privacy import LegalPrivacyAgent
from agents.legal_sources import LegalSourcesAgent
from agents.maint_inspector import MaintInspectorAgent
from agents.messenger import MessengerAgent
from agents.quality_gate import QualityGateAgent
from agents.scout import ScoutAgent
from agents.sec_codeguard import SecCodeguardAgent
from agents.sec_perimeter import SecPerimeterAgent
from agents.sec_threatwatch import SecThreatwatchAgent
from agents.seo_writer import SeoWriterAgent
from agents.watchdog import WatchdogAgent


AGENT_REGISTRY_MAP = {
    "scout": ScoutAgent,
    "enricher": EnricherAgent,
    "freshness": FreshnessAgent,
    "seo_writer": SeoWriterAgent,
    "quality_gate": QualityGateAgent,
    "blog_pruner": BlogPrunerAgent,
    "watchdog_maintainer": WatchdogAgent,
    "maint_inspector": MaintInspectorAgent,
    "error_sentinel": ErrorSentinelAgent,
    "messenger": MessengerAgent,
    "sec_perimeter": SecPerimeterAgent,
    "sec_codeguard": SecCodeguardAgent,
    "sec_threatwatch": SecThreatwatchAgent,
    "legal_sources": LegalSourcesAgent,
    "legal_privacy": LegalPrivacyAgent,
    "legal_content": LegalContentAgent,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CLI de la Oficina Autónoma 24/7 — Portal Trabajo IT")
    parser.add_argument("--list", action="store_true", help="Lista los agentes disponibles")
    parser.add_argument("--run", type=str, help="Clave del agente a ejecutar (ej. scout, freshness)")
    parser.add_argument(
        "--trigger",
        type=str,
        default="schedule",
        choices=["schedule", "event", "manual_telegram", "manual_admin", "autofix_dryrun"],
        help="Origen de la ejecución",
    )
    parser.add_argument("--source", type=str, default=None, help="Filtro opcional de fuente/canal")
    parser.add_argument("--force", action="store_true", help="Ignora pausa del circuit breaker en esta ejecución")

    args = parser.parse_args(argv)
    if args.list:
        for key, cls in AGENT_REGISTRY_MAP.items():
            state = "activo (Fase 2)" if cls is not None else "planificado (Fase 3)"
            print(f"- {key}: {state}")
        return 0

    if not args.run:
        parser.print_help()
        return 2

    agent_key = args.run.strip().lower()
    if agent_key not in AGENT_REGISTRY_MAP:
        print(f"❌ Agente desconocido: {agent_key}")
        return 2

    cls = AGENT_REGISTRY_MAP[agent_key]
    if cls is None:
        print(f"ℹ️ Agente '{agent_key}' reservado para Fase 3.")
        return 0

    runner = cls()
    return runner.run_lifecycle(
        trigger_type=args.trigger,
        source_filter=args.source,
        ignore_schedule_pause=args.force,
    )


if __name__ == "__main__":
    raise SystemExit(main())
