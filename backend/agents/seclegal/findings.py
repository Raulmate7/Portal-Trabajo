"""Gestión centralizada de hallazgos de seguridad y legales con deduplicación, estados y exportación."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Optional

from agents.db import cleanup_resolved_telegram_messages, record_agent_event
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir


VALID_SEVERITIES = ("critical", "high", "medium", "low", "info")
VALID_COMPLEXITIES = ("low", "medium", "high")
VALID_DOMAINS = ("security", "legal")
SEVERITY_RANK: dict[str, int] = {
    "info": 0,
    "low": 1,
    "medium": 2,
    "high": 3,
    "critical": 4,
}


def _sanitize_value(val: Any) -> Any:
    if isinstance(val, str):
        return redact_secrets(val)
    if isinstance(val, dict):
        return {str(k): _sanitize_value(v) for k, v in val.items()}
    if isinstance(val, (list, tuple)):
        return [_sanitize_value(v) for v in val]
    return val


@dataclass
class Finding:
    check_id: str
    target: str
    severity: str
    complexity: str
    title: str
    details: dict[str, Any] = field(default_factory=dict)
    remediation: str = ""

    def __post_init__(self) -> None:
        self.check_id = str(self.check_id).strip()[:80]
        self.target = redact_secrets(str(self.target).strip())[:255]
        self.severity = self.severity if self.severity in VALID_SEVERITIES else "medium"
        self.complexity = self.complexity if self.complexity in VALID_COMPLEXITIES else "low"
        self.title = redact_secrets(str(self.title).strip())[:255]
        self.details = _sanitize_value(self.details or {})
        self.remediation = redact_secrets(str(self.remediation or "").strip())


def compute_fingerprint(agent_key: str, finding: Finding) -> str:
    """Genera un identificador SHA-256 estable por (agente, check_id, target)."""
    raw = f"{agent_key}|{finding.check_id}|{finding.target}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


class FindingSink:
    """Registra hallazgos en MySQL, gestiona reaperturas/riesgo aceptado y encola alertas."""

    def __init__(
        self,
        conn: Any,
        agent_key: str,
        domain: str,
        run_id: Optional[int] = None,
        bootstrap: bool = False,
    ) -> None:
        if domain not in VALID_DOMAINS:
            raise ValueError(f"Dominio inválido: {domain}")
        self.conn = conn
        self.agent_key = agent_key
        self.domain = domain
        self.run_id = run_id
        self.bootstrap = bootstrap

        self.seen_fingerprints: set[str] = set()
        self.reported_by_sev: dict[str, int] = {s: 0 for s in VALID_SEVERITIES}
        self.new_by_sev: dict[str, int] = {s: 0 for s in VALID_SEVERITIES}
        self.reopened_count: int = 0
        self.closed_count: int = 0

    def report(self, finding: Finding) -> Optional[int]:
        fp = compute_fingerprint(self.agent_key, finding)
        self.seen_fingerprints.add(fp)
        self.reported_by_sev[finding.severity] = self.reported_by_sev.get(finding.severity, 0) + 1

        prev_id: Optional[int] = None
        prev_status: Optional[str] = None
        prev_sev: Optional[str] = None
        prev_notified: Optional[str] = None

        with self.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, status, severity, notified_severity
                FROM security_legal_findings
                WHERE fingerprint = %s
                LIMIT 1
                """,
                (fp,),
            )
            row = cur.fetchone()
            if row:
                prev_id = int(row[0]) if row[0] is not None else None
                prev_status = str(row[1])
                prev_sev = str(row[2])
                prev_notified = str(row[3]) if row[3] else None

            if prev_status is None:
                next_status = "open"
                self.new_by_sev[finding.severity] = self.new_by_sev.get(finding.severity, 0) + 1
            elif prev_status == "resolved":
                next_status = "open"
                self.reopened_count += 1
            elif prev_status in ("accepted_risk", "false_positive"):
                if SEVERITY_RANK[finding.severity] > SEVERITY_RANK.get(prev_sev or "info", 0):
                    next_status = "open"
                    self.reopened_count += 1
                else:
                    next_status = prev_status
            else:
                next_status = "open"

            details_json = json.dumps(finding.details, ensure_ascii=False, default=str) if finding.details else None
            cur.execute(
                """
                INSERT INTO security_legal_findings (
                    fingerprint, agent_key, domain, check_id, target, severity, complexity,
                    status, title, details_json, remediation, occurrences, first_seen_at, last_seen_at,
                    resolved_at, resolution_note, notified_severity
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1, NOW(), NOW(), NULL, NULL, NULL)
                ON DUPLICATE KEY UPDATE
                    severity = VALUES(severity),
                    complexity = VALUES(complexity),
                    status = VALUES(status),
                    title = VALUES(title),
                    details_json = VALUES(details_json),
                    remediation = VALUES(remediation),
                    occurrences = occurrences + 1,
                    last_seen_at = NOW(),
                    resolved_at = IF(VALUES(status) = 'open', NULL, resolved_at),
                    resolution_note = IF(VALUES(status) = 'open' AND status = 'resolved', NULL, resolution_note)
                """,
                (
                    fp,
                    self.agent_key,
                    self.domain,
                    finding.check_id,
                    finding.target,
                    finding.severity,
                    finding.complexity,
                    next_status,
                    finding.title,
                    details_json,
                    finding.remediation or None,
                ),
            )
            finding_id = prev_id
            if finding_id is None:
                last_id = getattr(cur, "lastrowid", None)
                if last_id:
                    finding_id = int(last_id)
                else:
                    cur.execute(
                        "SELECT id FROM security_legal_findings WHERE fingerprint = %s LIMIT 1",
                        (fp,),
                    )
                    id_row = cur.fetchone()
                    if id_row and id_row[0] is not None:
                        finding_id = int(id_row[0])

        # Política de aviso: en bootstrap se silencia todo aviso individual y se emite un único resumen final.
        if not self.bootstrap and next_status == "open":
            prev_notified_rank = SEVERITY_RANK.get(prev_notified, -1) if prev_notified else -1
            curr_rank = SEVERITY_RANK[finding.severity]
            if curr_rank > prev_notified_rank and finding.severity in ("critical", "high"):
                ev_sev = "critical_p0" if finding.severity == "critical" else "error"
                req_review = finding.severity == "critical"
                created_event_id = record_agent_event(
                    self.conn,
                    self.agent_key,
                    ev_sev,
                    f"seclegal_{finding.check_id}",
                    finding.title,
                    details={
                        "component": self.agent_key,
                        "domain": self.domain,
                        "check_id": finding.check_id,
                        "finding_id": finding_id,
                        "target": finding.target,
                        "severity": finding.severity,
                        "complexity": finding.complexity,
                    },
                    run_id=self.run_id,
                    requires_human_review=req_review,
                    telegram_delivery="immediate" if ev_sev == "critical_p0" else "queued_window",
                )
                if created_event_id:
                    with self.conn.cursor() as cur:
                        cur.execute(
                            "UPDATE security_legal_findings SET notified_severity = %s WHERE fingerprint = %s",
                            (finding.severity, fp),
                        )

        return finding_id

    def close_missing(self, check_ids_ran: Iterable[str]) -> int:
        ran = sorted({str(c).strip() for c in check_ids_ran if str(c).strip()})
        if not ran:
            return 0

        placeholders = ", ".join(["%s"] * len(ran))
        with self.conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT id, fingerprint
                FROM security_legal_findings
                WHERE agent_key = %s
                  AND status = 'open'
                  AND check_id IN ({placeholders})
                """,
                (self.agent_key, *ran),
            )
            open_rows = cur.fetchall()

        to_close_ids = [int(row[0]) for row in open_rows if str(row[1]) not in self.seen_fingerprints]
        if not to_close_ids:
            return 0

        id_placeholders = ", ".join(["%s"] * len(to_close_ids))
        with self.conn.cursor() as cur:
            cur.execute(
                f"""
                UPDATE security_legal_findings
                SET status = 'resolved',
                    resolved_at = NOW(),
                    resolution_note = 'auto: no reproducido'
                WHERE id IN ({id_placeholders})
                """,
                tuple(to_close_ids),
            )
        self.closed_count += len(to_close_ids)

        # Resolver también los agent_events asociados y limpiar sus mensajes de Telegram (pending y not_needed)
        try:
            all_ev_ids: list[int] = []
            pending_ev_ids: list[int] = []
            with self.conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT id, review_status FROM agent_events
                    WHERE agent_key = %s
                      AND ((requires_human_review = 1 AND review_status = 'pending') OR telegram_message_id IS NOT NULL)
                      AND CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) IN ({id_placeholders})
                    """,
                    (self.agent_key, *to_close_ids),
                )
                for row in cur.fetchall() or []:
                    if not row or row[0] is None:
                        continue
                    eid = int(row[0])
                    all_ev_ids.append(eid)
                    if len(row) < 2 or str(row[1]) == "pending":
                        pending_ev_ids.append(eid)
                if pending_ev_ids:
                    ev_ph = ", ".join(["%s"] * len(pending_ev_ids))
                    cur.execute(
                        f"""
                        UPDATE agent_events
                        SET review_status = 'approved'
                        WHERE id IN ({ev_ph})
                          AND requires_human_review = 1
                          AND review_status = 'pending'
                        """,
                        tuple(pending_ev_ids),
                    )
            if all_ev_ids:
                cleanup_resolved_telegram_messages(self.conn, all_ev_ids)
        except Exception:
            pass

        return len(to_close_ids)

    def emit_summary_event(self) -> None:
        total_reported = sum(self.reported_by_sev.values())
        if self.bootstrap:
            if total_reported > 0:
                record_agent_event(
                    self.conn,
                    self.agent_key,
                    "warn",
                    "seclegal_bootstrap_summary",
                    (
                        f"Primer escaneo {self.agent_key}: {total_reported} hallazgos "
                        f"({self.reported_by_sev['critical']} critical, "
                        f"{self.reported_by_sev['high']} high, "
                        f"{self.reported_by_sev['medium']} medium)"
                    ),
                    details={
                        "component": self.agent_key,
                        "domain": self.domain,
                        "counts": dict(self.reported_by_sev),
                    },
                    run_id=self.run_id,
                    requires_human_review=False,
                    telegram_delivery="queued_window",
                )
            return

        non_urgent_new = (
            self.new_by_sev.get("medium", 0)
            + self.new_by_sev.get("low", 0)
            + self.new_by_sev.get("info", 0)
        )
        if non_urgent_new > 0 or self.closed_count > 0:
            record_agent_event(
                self.conn,
                self.agent_key,
                "info",
                "seclegal_run_summary",
                (
                    f"{self.agent_key}: {total_reported} activos, "
                    f"{sum(self.new_by_sev.values())} nuevos, {self.closed_count} auto-resueltos"
                ),
                details={
                    "component": self.agent_key,
                    "domain": self.domain,
                    "reported": dict(self.reported_by_sev),
                    "new": dict(self.new_by_sev),
                    "closed": self.closed_count,
                },
                run_id=self.run_id,
                requires_human_review=False,
                telegram_delivery="not_needed",
            )


def _format_details_safe(raw_details: Any) -> str:
    if not raw_details:
        return "{}"
    if isinstance(raw_details, str):
        try:
            parsed = json.loads(raw_details)
        except Exception:
            return redact_secrets(raw_details)[:1200]
    else:
        parsed = raw_details
    return redact_secrets(json.dumps(parsed, ensure_ascii=False, indent=2, default=str))[:1600]


def export_complex_markdown(conn: Any) -> str:
    """Exporta los hallazgos abiertos de complejidad media/alta a un Markdown sin PII."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, agent_key, domain, check_id, target, severity, complexity,
                   title, details_json, remediation, occurrences, last_seen_at
            FROM security_legal_findings
            WHERE status = 'open' AND complexity IN ('medium', 'high')
            ORDER BY domain ASC, FIELD(severity, 'critical', 'high', 'medium', 'low', 'info'), last_seen_at DESC
            """
        )
        rows = cur.fetchall()

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    lines: list[str] = [
        "# Hallazgos Complejos Pendientes — Seguridad y Cumplimiento Legal",
        "",
        f"Generado automáticamente: `{now_iso}`",
        f"Total pendientes (complejidad media/alta): **{len(rows)}**",
        "",
        "> Este informe excluye PII, secretos completos e IPs sin truncar. "
        "Puedes copiar el bloque *Prompt sugerido* de cada hallazgo en tu modelo de pago para implementar la solución.",
        "",
    ]
    if not rows:
        lines.append("No hay hallazgos abiertos de complejidad media o alta en este momento.")
        return "\n".join(lines) + "\n"

    current_domain: Optional[str] = None
    for row in rows:
        (
            fid,
            agent_key,
            domain,
            check_id,
            target,
            severity,
            complexity,
            title,
            raw_details,
            remediation,
            occurrences,
            last_seen,
        ) = row

        if domain != current_domain:
            current_domain = domain
            label = "Ciberseguridad" if domain == "security" else "Cumplimiento Legal"
            lines.append(f"## Dominio: {label}")
            lines.append("")

        safe_title = redact_secrets(str(title or ""))
        safe_target = redact_secrets(str(target or ""))
        safe_rem = redact_secrets(str(remediation or "Revisar detalle técnico y aplicar remediación en código."))
        evidence = _format_details_safe(raw_details)

        lines.extend(
            [
                f"### [#{fid}] [{str(severity).upper()} | Complejidad {complexity}] {safe_title}",
                "",
                f"- **Agente / Check:** `{agent_key}` / `{check_id}`",
                f"- **Target:** `{safe_target}`",
                f"- **Ocurrencias:** {occurrences} · **Última detección:** {last_seen}",
                f"- **Remediación sugerida:** {safe_rem}",
                "",
                "**Evidencia técnica (saneada):**",
                "```json",
                evidence,
                "```",
                "",
                "**Prompt sugerido para tu IA:**",
                "```text",
                (
                    f"En el repositorio portalempleoit.com (Next.js 15 + Python + MySQL 8 en ecosierraserver), "
                    f"el agente `{agent_key}` detectó el hallazgo #{fid} ({domain}/{check_id}, severidad {severity}) "
                    f"sobre `{safe_target}`: {safe_title}. "
                    f"Remediación base: {safe_rem}. "
                    f"Analiza los archivos afectados, respeta AGENTS.md (sin PII a terceros, esquema aditivo) "
                    f"y propón el parche completo con tests."
                ),
                "```",
                "",
            ]
        )

    return "\n".join(lines) + "\n"


COMPLEX_TS_PREFIXES = ("Generado automáticamente:", "Última actualización:")


def _strip_complex_timestamp(md_text: str) -> str:
    return "\n".join(ln for ln in (md_text or "").splitlines() if not ln.startswith(COMPLEX_TS_PREFIXES))


def write_complex_file(conn: Any) -> Path:
    """Escribe PENDIENTES_COMPLEJOS.md en runtime de forma atómica solo si cambió su contenido útil."""
    out_dir = Path(get_runtime_dir("security_legal"))
    out_dir.mkdir(parents=True, exist_ok=True)
    target_path = out_dir / "PENDIENTES_COMPLEJOS.md"
    content = export_complex_markdown(conn)
    if target_path.is_file():
        try:
            existing = target_path.read_text(encoding="utf-8")
            if _strip_complex_timestamp(existing) == _strip_complex_timestamp(content):
                return target_path
        except OSError:
            pass
    fd, tmp_name = tempfile.mkstemp(prefix=".pendientes_", suffix=".tmp", dir=str(out_dir))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.replace(tmp_name, target_path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    return target_path
