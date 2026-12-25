"""Agente Legal 2: Delegado RGPD (retención, fugas PII, páginas legales y terceros)."""

from __future__ import annotations

import ipaddress
import json
import os
import re
from pathlib import Path
from typing import Any

import httpx

from agents.base import AgentContext
from agents.seclegal.base_seclegal import PUBLIC_SITE_URL, REPO_DIR, CheckFn, SecLegalAgent
from agents.seclegal.findings import Finding
from cleanup_retention import RETENTION_TASKS
from logic.privacy import DEFAULT_USER_AGENT
from logic.runtime_paths import get_runtime_dir


EMAIL_RE = re.compile(r"\b[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b")
IPV4_RE = re.compile(r"\b((?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3})\b")
DELETE_FROM_RE = re.compile(r"^\s*DELETE\s+FROM\s+(.+?)\s*;?\s*$", re.IGNORECASE | re.DOTALL)
HTTPS_HOST_RE = re.compile(r"""https://([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:[:/'"`\s]|$)""")

IGNORED_DISCOVERY_DOMAINS = {
    "portalempleoit.com",
    "www.portalempleoit.com",
    "schema.org",
    "www.w3.org",
    "w3.org",
    "localhost",
    "127.0.0.1",
    "github.com",
    "linkedin.com",
    "t.me",
    "wa.me",
    "aepd.es",
    "tu-empresa.com",
    "creativecommons.org",
    "twitter.com",
    "trk.udemy.com",
    "www.udemy.com",
    "coursera.pxf.io",
    "www.amazon.es",
    "www.jetbrains.com",
    "code.visualstudio.com",
    "m.do.co",
    "www.hostinger.es",
    "aws.amazon.com",
    "es.pycon.org",
    "bilbostack.com",
    "openexpoeurope.com",
    "t3chfest.es",
}


def delete_sql_to_count_sql(sql: str) -> str | None:
    """Convierte sentencias `DELETE FROM ... WHERE ...` en `SELECT COUNT(*) FROM ...`."""
    m = DELETE_FROM_RE.match(sql or "")
    if not m:
        return None
    return f"SELECT COUNT(*) FROM {m.group(1)}"


def _is_public_ipv4(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return ip_obj.version == 4 and ip_obj.is_global
    except ValueError:
        return False


def _scan_text_for_pii(
    text: str,
    email_allowlist: set[str],
    include_ips: bool = True,
) -> tuple[int, int, int | None]:
    """Devuelve (email_hits, ip_hits, first_line) sin devolver jamás los valores detectados."""
    email_hits = 0
    ip_hits = 0
    first_line: int | None = None

    for line_no, line in enumerate((text or "").splitlines(), start=1):
        for m in EMAIL_RE.finditer(line):
            dom = m.group(1).lower()
            if dom in email_allowlist or any(dom.endswith(f".{a}") for a in email_allowlist):
                continue
            email_hits += 1
            if first_line is None:
                first_line = line_no

        if include_ips:
            for m in IPV4_RE.finditer(line):
                ip_val = m.group(1)
                if _is_public_ipv4(ip_val):
                    ip_hits += 1
                    if first_line is None:
                        first_line = line_no
    return email_hits, ip_hits, first_line


def _extract_third_party_domains_from_frontend(frontend_dir: Path) -> set[str]:
    """Extrae dominios externos de llamadas SDK/API/CSP/Script en frontend."""
    found: set[str] = set()
    scan_files: list[Path] = []
    seen_paths: set[Path] = set()
    for sub in ("lib", "components", "app"):
        base = frontend_dir / sub
        if base.is_dir():
            for p in base.rglob("*"):
                if (
                    p.is_file()
                    and p.suffix in (".ts", ".tsx", ".js")
                    and not (set(p.parts) & {"tests", "node_modules", ".next"})
                    and p not in seen_paths
                ):
                    seen_paths.add(p)
                    scan_files.append(p)
    for fixed in ("next.config.ts", "middleware.ts", "app/layout.tsx"):
        fp = frontend_dir / fixed
        if fp.is_file() and fp not in seen_paths:
            seen_paths.add(fp)
            scan_files.append(fp)

    for path in scan_files:
        try:
            content = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for line in content.splitlines():
            stripped = line.strip()
            if stripped.startswith("//") or stripped.startswith("*"):
                continue
            if "fetch(" not in line and ".src" not in line and "connect-src" not in line and "script-src" not in line and "remotePatterns" not in line and "href=" not in line and "paypal" not in line.lower() and "stripe" not in line.lower():
                continue
            for m in HTTPS_HOST_RE.finditer(line):
                host = m.group(1).lower().strip(".")
                host_no_www = host[4:] if host.startswith("www.") else host
                if host in IGNORED_DISCOVERY_DOMAINS or host_no_www in IGNORED_DISCOVERY_DOMAINS:
                    continue
                if "portalempleoit" in host or host.endswith(".local"):
                    continue
                found.add(host)
    return found


class LegalPrivacyAgent(SecLegalAgent):
    """Audita retención RGPD, fugas de PII, páginas legales/cookies y terceros."""

    agent_key = "legal_privacy"
    domain = "legal"
    lock_ttl_seconds = 420
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("retention", self._check_retention),
            ("pii_leaks", self._check_pii_leaks),
            ("legal_pages", self._check_legal_pages),
            ("third_party_drift", self._check_third_party_drift),
            ("lssi_art10", self._check_lssi_monetization_compliance),
        ]

    def _check_retention(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        findings: list[Finding] = []
        permission_missing = False
        query_error = False

        with context.conn.cursor() as cur:
            for idx, (label, sql) in enumerate(RETENTION_TASKS):
                count_sql = delete_sql_to_count_sql(sql)
                if not count_sql:
                    continue
                try:
                    cur.execute(count_sql)
                    row = cur.fetchone()
                    cnt = int(row[0] or 0) if row else 0
                    if cnt > 0:
                        findings.append(
                            Finding(
                                check_id="rgpd_retention_overdue",
                                target=f"retention:{idx}",
                                severity="high",
                                complexity="low",
                                title=f"{label}: {cnt} filas fuera de plazo RGPD",
                                details={"task": label, "overdue_count": cnt},
                                remediation="Verificar ejecución de freshness / cleanup_retention.py en portal-agents.",
                            )
                        )
                except Exception as exc:
                    msg = str(exc).lower()
                    if "command denied" in msg or "1142" in msg or "permission" in msg:
                        permission_missing = True
                        findings.append(
                            Finding(
                                check_id="permission_missing",
                                target=f"retention:{idx}",
                                severity="info",
                                complexity="low",
                                title=f"Sin permiso SELECT para auditar retención en '{label}'",
                                details={"task": label},
                                remediation="Ejecutar `sudo bash scripts/hardening/apply_security_legal_grants.sh` en ecosierraserver.",
                            )
                        )
                    else:
                        query_error = True
                        findings.append(
                            Finding(
                                check_id="rgpd_retention_query_error",
                                target=f"retention:{idx}",
                                severity="warn",
                                complexity="low",
                                title=f"Error SQL auditando retención '{label}'",
                                details={"task": label, "error": str(exc)[:180]},
                                remediation="Revisar esquema o conectividad de portal_agents en MySQL.",
                            )
                        )

        ran_ids = {"rgpd_retention_overdue", "rgpd_retention_query_error"}
        if permission_missing:
            ran_ids.add("permission_missing")
        if query_error:
            ran_ids.discard("rgpd_retention_overdue")
        return findings, ran_ids

    def _check_pii_leaks(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        allowlist = {
            str(d).strip().lower()
            for d in (
                context.config.get("pii_email_allowlist")
                or ["portalempleoit.com", "example.com", "users.noreply.github.com"]
            )
        }
        findings: list[Finding] = []

        candidate_files: list[Path] = []
        log_dir = Path("/var/log/portal_empleo")
        if log_dir.is_dir():
            candidate_files.extend(sorted(log_dir.glob("*.log")))

        runtime_root = Path(get_runtime_dir())
        seclegal_dir = Path(get_runtime_dir("security_legal")).resolve()
        metrics_dir = Path(get_runtime_dir("metrics")).resolve()
        llm_dir = Path(get_runtime_dir("llm")).resolve()
        forensics_dir = Path(get_runtime_dir("forensics")).resolve()
        skip_dirs = (seclegal_dir, metrics_dir, llm_dir, forensics_dir)
        if runtime_root.is_dir():
            for p in runtime_root.rglob("*"):
                if not p.is_file():
                    continue
                resolved_p = p.resolve()
                if any(resolved_p.is_relative_to(d) for d in skip_dirs):
                    continue
                if p.suffix.lower() in (".log", ".txt", ".json", ".md", ".csv"):
                    candidate_files.append(p)

        for path in candidate_files:
            try:
                with path.open("rb") as fh:
                    fh.seek(0, os.SEEK_END)
                    size = fh.tell()
                    read_bytes = min(size, 2 * 1024 * 1024)
                    fh.seek(max(0, size - read_bytes))
                    text = fh.read(read_bytes).decode("utf-8", errors="replace")
            except OSError:
                continue

            email_hits, ip_hits, first_line = _scan_text_for_pii(text, allowlist, include_ips=True)
            if email_hits > 0 or ip_hits > 0:
                findings.append(
                    Finding(
                        check_id="pii_leak_log",
                        target=str(path),
                        severity="medium",
                        complexity="medium",
                        title=f"Posible fuga PII en archivo local {path.name} ({email_hits} emails, {ip_hits} IPs)",
                        details={
                            "file": str(path),
                            "first_line": first_line,
                            "email_hits": email_hits,
                            "public_ipv4_hits": ip_hits,
                        },
                        remediation="Aplicar mask_email/redact_secrets en el origen que escribe ese archivo y rotar el log.",
                    )
                )

        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, agent_key, title, details_json
                FROM agent_events
                WHERE created_at >= NOW() - INTERVAL 7 DAY
                ORDER BY id DESC
                LIMIT 500
                """
            )
            ev_rows = cur.fetchall()

        for ev_id, ev_agent, title, details_raw in ev_rows:
            blob = f"{title or ''}\n{details_raw or ''}"
            email_hits, _, _ = _scan_text_for_pii(blob, allowlist, include_ips=False)
            if email_hits > 0:
                findings.append(
                    Finding(
                        check_id="pii_leak_agent_events",
                        target=f"agent_events:{ev_id}",
                        severity="high",
                        complexity="medium",
                        title=f"Email detectado en agent_events #{ev_id} ({ev_agent})",
                        details={"event_id": int(ev_id), "source_agent": str(ev_agent), "email_hits": email_hits},
                        remediation="Eliminar PII de los parámetros de record_agent_event en el agente emisor.",
                    )
                )

        return findings, {"pii_leak_log", "pii_leak_agent_events"}

    @staticmethod
    def _get_with_transient_retry(client: httpx.Client, url: str) -> httpx.Response:
        resp = client.get(url, headers={"User-Agent": DEFAULT_USER_AGENT})
        if resp.status_code in (502, 503, 504):
            import time as _time

            _time.sleep(1.5)
            resp = client.get(url, headers={"User-Agent": DEFAULT_USER_AGENT})
        return resp

    def _check_legal_pages(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        base = str(context.config.get("public_site_url") or PUBLIC_SITE_URL).rstrip("/")
        required_routes = ("/aviso-legal", "/privacy", "/cookies", "/terminos")
        necessary_cookies = {str(c).strip().lower() for c in (context.config.get("necessary_cookies") or [])}
        findings: list[Finding] = []

        with httpx.Client(timeout=10.0, follow_redirects=True) as client:
            home_resp = self._get_with_transient_retry(client, f"{base}/")
            home_html = home_resp.text or ""

            for route in required_routes:
                resp = self._get_with_transient_retry(client, f"{base}{route}")
                if resp.status_code != 200:
                    findings.append(
                        Finding(
                            check_id="legal_page_unavailable",
                            target=route,
                            severity="high",
                            complexity="low",
                            title=f"Página legal {route} respondió HTTP {resp.status_code}",
                            details={"route": route, "status_code": resp.status_code},
                            remediation=f"Restaurar disponibilidad HTTP 200 de {route}.",
                        )
                    )
                # Soportar href relativo o absoluto (R3-M08-028)
                route_re = re.compile(
                    rf"""href\s*=\s*["'](?:https?://[^/"']+)?{re.escape(route)}(?:[/?#]["']|["'])""",
                    re.IGNORECASE,
                )
                if not route_re.search(home_html):
                    findings.append(
                        Finding(
                            check_id="legal_page_unlinked",
                            target=f"home->{route}",
                            severity="medium",
                            complexity="low",
                            title=f"La portada no enlaza de forma visible a {route}",
                            details={"route": route},
                            remediation=f"Incluir enlace permanente a {route} en el footer de la home.",
                        )
                    )

            raw_cookies = home_resp.headers.get_list("set-cookie") if hasattr(home_resp.headers, "get_list") else []
            for cookie_raw in raw_cookies:
                cname = cookie_raw.split(";", 1)[0].split("=", 1)[0].strip()
                if cname and cname.lower() not in necessary_cookies:
                    findings.append(
                        Finding(
                            check_id="cookie_without_consent",
                            target=f"cookie:{cname}",
                            severity="high",
                            complexity="medium",
                            title=f"Cookie '{cname}' emitida en visita inicial sin consentimiento previo (LSSI art. 22.2)",
                            details={"cookie_name": cname},
                            remediation="Diferir emisión de cookies no estrictamente necesarias hasta aceptación del banner, o registrarla en necessary_cookies si es técnica.",
                        )
                    )

        return findings, {"legal_page_unavailable", "legal_page_unlinked", "cookie_without_consent"}

    def _check_third_party_drift(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        tp_path = REPO_DIR / "docs" / "legal" / "third_parties.json"
        if not tp_path.is_file():
            return [], set()

        registered: dict[str, Any] = json.loads(tp_path.read_text(encoding="utf-8"))
        frontend_dir = REPO_DIR / "frontend"
        findings: list[Finding] = []

        if frontend_dir.is_dir():
            discovered = _extract_third_party_domains_from_frontend(frontend_dir)
            for domain in sorted(discovered):
                if domain not in registered and not any(domain.endswith(f".{k}") for k in registered):
                    findings.append(
                        Finding(
                            check_id="third_party_unregistered",
                            target=f"domain:{domain}",
                            severity="high",
                            complexity="medium",
                            title=f"Tercero externo no inventariado en third_parties.json: {domain}",
                            details={"domain": domain},
                            remediation="Documentar el proveedor en docs/legal/third_parties.json, /privacy, /cookies y el RAT.",
                        )
                    )

        base = str(context.config.get("public_site_url") or PUBLIC_SITE_URL).rstrip("/")
        ran_checks = {"third_party_unregistered"}
        try:
            with httpx.Client(timeout=10.0, follow_redirects=True) as client:
                priv_resp = client.get(f"{base}/privacy", headers={"User-Agent": DEFAULT_USER_AGENT})
            if priv_resp.status_code == 200:
                ran_checks.add("third_party_missing_in_privacy")
                priv_low = (priv_resp.text or "").lower()
                for domain, meta in registered.items():
                    if not isinstance(meta, dict) or not meta.get("in_privacy_policy"):
                        continue
                    keywords = [str(k).lower() for k in (meta.get("privacy_keywords") or [domain])]
                    if not any(kw in priv_low for kw in keywords):
                        findings.append(
                            Finding(
                                check_id="third_party_missing_in_privacy",
                                target=f"privacy:{domain}",
                                severity="medium",
                                complexity="medium",
                                title=f"Proveedor '{domain}' ausente en la política de privacidad (/privacy)",
                                details={"domain": domain, "provider": meta.get("provider")},
                                remediation=f"Incluir referencia informativa a {meta.get('provider') or domain} en /privacy (Art. 13 RGPD).",
                            )
                        )
        except Exception:
            # No marcar third_party_missing_in_privacy como completado si falla la descarga de /privacy
            pass

        return findings, ran_checks

    @staticmethod
    def _load_merged_legal_env() -> dict[str, str]:
        merged: dict[str, str] = {}
        try:
            from dotenv import dotenv_values

            for env_path in (REPO_DIR / "backend" / ".env", REPO_DIR / "frontend" / ".env.local"):
                if env_path.is_file() and os.access(env_path, os.R_OK):
                    for k, v in (dotenv_values(env_path) or {}).items():
                        if k and v is not None:
                            merged[str(k)] = str(v)
        except Exception:
            pass
        for k, v in os.environ.items():
            if v:
                merged[k] = v
        return merged

    def _check_lssi_monetization_compliance(self, _context: AgentContext) -> tuple[list[Finding], set[str]]:
        """Alerta si existe monetización activa (Stripe/AdSense/afiliados) sin NIF o domicilio LSSI-CE Art. 10."""
        env_map = self._load_merged_legal_env()
        findings: list[Finding] = []

        stripe_key = env_map.get("STRIPE_SECRET_KEY", "").strip()
        adsense_id = env_map.get("NEXT_PUBLIC_ADSENSE_CLIENT_ID", "").strip()
        monetization_sources: list[str] = []
        if stripe_key and not stripe_key.endswith("..."):
            monetization_sources.append("stripe")
        if re.match(r"^ca-pub-\d{8,}$", adsense_id):
            monetization_sources.append("adsense")
        for aff_key in (
            "NEXT_PUBLIC_AMAZON_TAG",
            "NEXT_PUBLIC_UDEMY_AFFILIATE_URL",
            "NEXT_PUBLIC_COURSERA_AFFILIATE_ID",
            "NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID",
            "NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL",
            "NEXT_PUBLIC_PLATZI_AFFILIATE_URL",
        ):
            val = env_map.get(aff_key, "").strip()
            if val and not val.startswith("TU_") and "XXXX" not in val:
                monetization_sources.append(aff_key.lower())
        if env_map.get("LEGAL_MONETIZATION_ACTIVE", "").strip().lower() == "true":
            monetization_sources.append("explicit_flag")

        if not monetization_sources:
            return [], {"lssi_art10_missing"}

        nif = (env_map.get("NEXT_PUBLIC_LEGAL_NIF") or env_map.get("LEGAL_NIF") or "").strip()
        address = (env_map.get("NEXT_PUBLIC_LEGAL_ADDRESS") or env_map.get("LEGAL_ADDRESS") or "").strip()
        nif_invalid = (not nif) or ("pendiente" in nif.lower()) or nif.upper() == "12345678Z"
        addr_invalid = (
            (not address)
            or ("domicilio de notificaciones:" in address.lower())
            or ("calle principal 1" in address.lower())
        )

        if nif_invalid or addr_invalid:
            missing_fields = []
            if nif_invalid:
                missing_fields.append("NIF/DNI (NEXT_PUBLIC_LEGAL_NIF / LEGAL_NIF)")
            if addr_invalid:
                missing_fields.append("domicilio fiscal (NEXT_PUBLIC_LEGAL_ADDRESS / LEGAL_ADDRESS)")
            findings.append(
                Finding(
                    check_id="lssi_art10_missing",
                    target="lssi:art10",
                    severity="high",
                    complexity="low",
                    title="Monetización activa sin NIF o domicilio fiscal válidos (LSSI-CE Art. 10)",
                    details={
                        "monetization_sources": sorted(set(monetization_sources)),
                        "missing_fields": missing_fields,
                    },
                    remediation="Definir NEXT_PUBLIC_LEGAL_NIF, LEGAL_NIF, NEXT_PUBLIC_LEGAL_ADDRESS y LEGAL_ADDRESS reales en entorno y recompilar frontend.",
                )
            )

        return findings, {"lssi_art10_missing"}
