"""Clase base común para los 6 agentes de Seguridad y Cumplimiento Legal."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.seclegal.findings import Finding, FindingSink, write_complex_file
from logic.privacy import redact_secrets


REPO_DIR = Path(__file__).resolve().parents[3]
PUBLIC_SITE_URL = os.getenv("PUBLIC_SITE_URL", "https://portalempleoit.com").rstrip("/")


CheckFn = Callable[[AgentContext], tuple[list[Finding], set[str]]]


class SecLegalAgent(BaseAgentRunner):
    """Ejecuta bloques de checks aislados, registra hallazgos en BD y actualiza PENDIENTES_COMPLEJOS.md."""

    domain: str = "security"
    default_max_runs_per_day: int = 40
    lock_ttl_seconds: int = 600

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        raise NotImplementedError("Cada agente sec/legal debe implementar checks(context)")

    def _is_bootstrap(self, context: AgentContext) -> bool:
        try:
            with context.conn.cursor() as cur:
                cur.execute(
                    "SELECT total_runs FROM agent_registry WHERE agent_key = %s LIMIT 1",
                    (self.agent_key,),
                )
                row = cur.fetchone()
                if row and row[0] is not None:
                    return int(row[0]) == 0
        except Exception:
            pass
        return False

    def execute(self, context: AgentContext) -> AgentRunResult:
        bootstrap = self._is_bootstrap(context)
        sink = FindingSink(
            conn=context.conn,
            agent_key=self.agent_key,
            domain=self.domain,
            run_id=context.run_id,
            bootstrap=bootstrap,
        )

        check_list = self.checks(context)
        ran_check_ids: set[str] = set()
        succeeded_groups = 0
        failed_groups = 0
        errors_by_group: dict[str, str] = {}

        for group_id, fn in check_list:
            try:
                findings, completed_ids = fn(context)
                for f in findings:
                    sink.report(f)
                ran_check_ids.update(completed_ids)
                ran_check_ids.add(f"check_error:{group_id}"[:80])
                succeeded_groups += 1
            except Exception as exc:
                failed_groups += 1
                safe_err = redact_secrets(str(exc))[:300]
                errors_by_group[group_id] = safe_err
                err_check_id = f"check_error:{group_id}"[:80]
                sink.report(
                    Finding(
                        check_id=err_check_id,
                        target=group_id,
                        severity="info",
                        complexity="low",
                        title=f"Error ejecutando bloque '{group_id}' en {self.agent_key}",
                        details={"group": group_id, "error": safe_err},
                        remediation="Revisar logs del agente o conectividad del bloque.",
                    )
                )
                ran_check_ids.add(err_check_id)

        closed = sink.close_missing(ran_check_ids)
        sink.emit_summary_event()

        complex_path: str | None = None
        try:
            complex_path = str(write_complex_file(context.conn))
        except Exception:
            complex_path = None

        status = "success" if failed_groups == 0 else ("partial" if succeeded_groups > 0 else "error")
        return AgentRunResult(
            status=status,
            items_processed=len(check_list),
            items_succeeded=succeeded_groups,
            items_failed=failed_groups,
            metrics={
                "domain": self.domain,
                "bootstrap": bootstrap,
                "reported_by_severity": dict(sink.reported_by_sev),
                "new_by_severity": dict(sink.new_by_sev),
                "reopened": sink.reopened_count,
                "auto_resolved": closed,
                "checks_ran": sorted(ran_check_ids),
                "errors": errors_by_group,
                "complex_export_path": complex_path,
            },
            error_message="; ".join(f"{k}: {v}" for k, v in errors_by_group.items()) if status == "error" else None,
        )
