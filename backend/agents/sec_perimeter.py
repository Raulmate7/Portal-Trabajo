"""Agente de Seguridad 1: Centinela Perímetro (cabeceras HTTP, TLS, rutas expuestas, puertos y permisos)."""

from __future__ import annotations

import os
import re
import socket
import ssl
import stat
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx

from agents.base import AgentContext
from agents.seclegal.base_seclegal import PUBLIC_SITE_URL, REPO_DIR, CheckFn, SecLegalAgent
from agents.seclegal.findings import Finding
from agents.seclegal.state import load_state, save_state

CRITICAL_HTTP_ROUTES: tuple[str, ...] = (
    "/",
    "/admin",
    "/api/health",
    "/api/jobs",
    "/salarios",
    "/empresas",
)
OS_UPDATES_TTL_SEC = 6 * 3600


MADRID_TZ = ZoneInfo("Europe/Madrid")

SENSITIVE_EXPOSED_PATHS = (
    "/.env",
    "/.git/config",
    "/backend/.env",
    "/.env.local",
    "/package-lock.json",
    "/server.js.map",
    "/_next/static/%2e%2e/%2e%2e/.env",
)


def evaluate_http_headers(route: str, headers: dict[str, str], set_cookies: list[str] | None = None) -> list[Finding]:
    """Evalúa cabeceras HTTP de seguridad y atributos Set-Cookie de forma pura."""
    findings: list[Finding] = []
    norm = {k.lower(): str(v) for k, v in (headers or {}).items()}

    if "strict-transport-security" not in norm:
        findings.append(
            Finding(
                check_id="http_header_missing",
                target=f"{route}:strict-transport-security",
                severity="high",
                complexity="low",
                title=f"Falta Strict-Transport-Security en {route}",
                details={"route": route, "header": "Strict-Transport-Security"},
                remediation="Configurar Strict-Transport-Security en next.config.ts / Nginx.",
            )
        )

    csp = norm.get("content-security-policy", "")
    if not csp:
        findings.append(
            Finding(
                check_id="http_header_missing",
                target=f"{route}:content-security-policy",
                severity="high",
                complexity="medium",
                title=f"Falta Content-Security-Policy en {route}",
                details={"route": route, "header": "Content-Security-Policy"},
                remediation="Verificar middleware.ts y Nginx para garantizar CSP activa.",
            )
        )
    else:
        csp_lower = csp.lower()
        if "'unsafe-eval'" in csp_lower:
            findings.append(
                Finding(
                    check_id="http_csp_weak",
                    target=f"{route}:unsafe-eval",
                    severity="medium",
                    complexity="medium",
                    title=f"CSP permite 'unsafe-eval' en {route}",
                    details={"route": route, "directive": "unsafe-eval"},
                    remediation="Eliminar 'unsafe-eval' de script-src en middleware.ts.",
                )
            )
        script_src_m = re.search(r"script-src\s+([^;]+)", csp_lower)
        if script_src_m:
            script_dir = script_src_m.group(1)
            requires_strict_nonce = route.startswith("/admin") or route in ("/login", "/registro")
            if requires_strict_nonce and "'unsafe-inline'" in script_dir and "'nonce-" not in script_dir:
                findings.append(
                    Finding(
                        check_id="http_csp_weak",
                        target=f"{route}:unsafe-inline",
                        severity="low",
                        complexity="medium",
                        title=f"CSP script-src usa 'unsafe-inline' sin nonce en {route}",
                        details={"route": route, "directive": "script-src unsafe-inline"},
                        remediation="Usar nonce criptográfico por petición en script-src.",
                    )
                )

    for hdr in ("x-content-type-options", "referrer-policy", "permissions-policy"):
        if hdr not in norm:
            findings.append(
                Finding(
                    check_id="http_header_missing",
                    target=f"{route}:{hdr}",
                    severity="low",
                    complexity="low",
                    title=f"Falta cabecera {hdr} en {route}",
                    details={"route": route, "header": hdr},
                    remediation=f"Añadir {hdr} en next.config.ts o Nginx.",
                )
            )

    has_frame_ancestors = "frame-ancestors" in csp.lower() if csp else False
    if not has_frame_ancestors and "x-frame-options" not in norm:
        findings.append(
            Finding(
                check_id="http_header_missing",
                target=f"{route}:frame-protection",
                severity="medium",
                complexity="low",
                title=f"Falta frame-ancestors / X-Frame-Options en {route}",
                details={"route": route},
                remediation="Definir X-Frame-Options: DENY o CSP frame-ancestors.",
            )
        )

    if "x-powered-by" in norm:
        findings.append(
            Finding(
                check_id="http_header_leak",
                target=f"{route}:x-powered-by",
                severity="low",
                complexity="low",
                title=f"Cabecera X-Powered-By expuesta en {route}",
                details={"route": route, "header": "X-Powered-By"},
                remediation="Establecer poweredByHeader: false en next.config.ts.",
            )
        )
    server_hdr = norm.get("server", "")
    if server_hdr and re.search(r"\d", server_hdr):
        findings.append(
            Finding(
                check_id="http_header_leak",
                target=f"{route}:server-version",
                severity="low",
                complexity="low",
                title=f"Cabecera Server revela versión en {route}",
                details={"route": route, "server": server_hdr[:60]},
                remediation="Activar `server_tokens off;` en Nginx.",
            )
        )

    for cookie_raw in set_cookies or []:
        parts = [p.strip() for p in cookie_raw.split(";") if p.strip()]
        if not parts:
            continue
        cookie_name = parts[0].split("=", 1)[0].strip()
        attr_lower = {p.split("=", 1)[0].strip().lower() for p in parts[1:]}
        if "secure" not in attr_lower:
            findings.append(
                Finding(
                    check_id="cookie_insecure",
                    target=f"{route}:{cookie_name}:secure",
                    severity="high",
                    complexity="low",
                    title=f"Cookie '{cookie_name}' sin atributo Secure en {route}",
                    details={"route": route, "cookie": cookie_name},
                    remediation="Añadir flag Secure a la cookie.",
                )
            )
        if any(k in cookie_name.lower() for k in ("session", "admin", "token", "auth")) and "httponly" not in attr_lower:
            findings.append(
                Finding(
                    check_id="cookie_insecure",
                    target=f"{route}:{cookie_name}:httponly",
                    severity="high",
                    complexity="low",
                    title=f"Cookie sensible '{cookie_name}' sin HttpOnly en {route}",
                    details={"route": route, "cookie": cookie_name},
                    remediation="Añadir flag HttpOnly a la cookie de sesión/auth.",
                )
            )
        if "samesite" not in attr_lower:
            findings.append(
                Finding(
                    check_id="cookie_insecure",
                    target=f"{route}:{cookie_name}:samesite",
                    severity="medium",
                    complexity="low",
                    title=f"Cookie '{cookie_name}' sin atributo SameSite en {route}",
                    details={"route": route, "cookie": cookie_name},
                    remediation="Definir SameSite=Lax o Strict en la cookie.",
                )
            )

    return findings


def parse_ss_listening(
    ss_output: str,
    allowed_bind_prefixes: list[str] | None = None,
    allowed_public_ports: list[int] | None = None,
) -> list[Finding]:
    """Parsea la salida de `ss -H -tln` y detecta puertos expuestos fuera de interfaces seguras."""
    prefixes = tuple(allowed_bind_prefixes if allowed_bind_prefixes is not None else ["100.", "127.", "::1", "fd7a:"])
    public_ports = set(int(p) for p in (allowed_public_ports or []))
    findings: list[Finding] = []
    seen_targets: set[str] = set()

    for line in (ss_output or "").splitlines():
        cols = line.split()
        if len(cols) < 4:
            continue
        local_addr = cols[3]
        if local_addr.startswith("["):
            m = re.match(r"^\[([^\]]+)\]:(\d+)$", local_addr)
            if not m:
                continue
            ip_part, port_str = m.group(1), m.group(2)
        else:
            if ":" not in local_addr:
                continue
            ip_part, port_str = local_addr.rsplit(":", 1)
            if not port_str.isdigit():
                continue

        ip_clean = ip_part.split("%", 1)[0]
        port = int(port_str)
        if ip_clean in ("*", "0.0.0.0", "::"):
            is_safe_bind = port in public_ports
        else:
            is_safe_bind = any(ip_clean.startswith(pref) for pref in prefixes) or (port in public_ports)

        if not is_safe_bind:
            target = f"{ip_clean}:{port}"
            if target in seen_targets:
                continue
            seen_targets.add(target)
            sev = "critical" if port in (3306, 6379) else "high"
            findings.append(
                Finding(
                    check_id="listening_port_exposed",
                    target=target,
                    severity=sev,
                    complexity="medium",
                    title=f"Puerto TCP {port} escuchando en interfaz no acotada ({ip_clean})",
                    details={"ip": ip_clean, "port": port},
                    remediation="Vincular el servicio a 127.0.0.1/::1 o a la IP Tailscale y bloquear con UFW.",
                )
            )
    return findings


class SecPerimeterAgent(SecLegalAgent):
    """Vigilancia horaria del perímetro HTTP, TLS, rutas sensibles, puertos y permisos."""

    agent_key = "sec_perimeter"
    domain = "security"
    lock_ttl_seconds = 240
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("http_headers", self._check_http_headers),
            ("exposed_paths", self._check_exposed_paths),
            ("tls", self._check_tls),
            ("listening_ports", self._check_listening_ports),
            ("env_permissions", self._check_env_permissions),
            ("os_updates", self._check_os_updates),
        ]

    @staticmethod
    def _get_with_transient_retry(
        client: httpx.Client,
        url: str,
        *,
        attempts: int = 3,
        backoff_seconds: float = 1.5,
    ) -> httpx.Response:
        """Reintenta brevemente ante fallos transitorios de arranque/reinicio del upstream (502/503/504)."""
        last_exc: Exception | None = None
        last_resp: httpx.Response | None = None
        for idx in range(attempts):
            try:
                resp = client.get(url, headers={"User-Agent": "PortalSecPerimeter/1.0"})
                if resp.status_code not in (502, 503, 504):
                    return resp
                last_resp = resp
            except httpx.TransportError as exc:
                last_exc = exc
            if idx + 1 < attempts:
                time.sleep(backoff_seconds)
        if last_resp is not None:
            return last_resp
        assert last_exc is not None
        raise last_exc

    def _check_http_headers(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        base = str(context.config.get("public_site_url") or PUBLIC_SITE_URL).rstrip("/")
        routes = tuple(context.config.get("http_routes") or CRITICAL_HTTP_ROUTES)
        findings: list[Finding] = []
        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            for route in routes:
                resp = self._get_with_transient_retry(client, f"{base}{route}")
                if resp.status_code in (502, 503, 504):
                    raise RuntimeError(f"Upstream {resp.status_code} en {route} tras reintentos")
                raw_cookies = resp.headers.get_list("set-cookie") if hasattr(resp.headers, "get_list") else []
                findings.extend(evaluate_http_headers(route, dict(resp.headers), raw_cookies))
        return findings, {"http_header_missing", "http_csp_weak", "http_header_leak", "cookie_insecure"}

    def _check_exposed_paths(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        base = str(context.config.get("public_site_url") or PUBLIC_SITE_URL).rstrip("/")
        findings: list[Finding] = []
        indicators = ("DATABASE_URL", "MYSQL_", "SECRET", "[core]", "repositoryformatversion", "\"lockfileVersion\"", "mappings")
        with httpx.Client(timeout=8.0, follow_redirects=False) as client:
            for path in SENSITIVE_EXPOSED_PATHS:
                if "%" in path:
                    # Evitar normalización RFC 3986 del cliente usando URL raw en http.client (R3-M08-023)
                    parsed = urlparse(base)
                    if not parsed.hostname:
                        continue
                    import http.client

                    conn_cls = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
                    port = parsed.port or (443 if parsed.scheme == "https" else 80)
                    hc = conn_cls(parsed.hostname, port, timeout=8.0)
                    try:
                        hc.request("GET", path, headers={"User-Agent": "PortalSecPerimeter/1.0"})
                        hresp = hc.getresponse()
                        raw_body = hresp.read(1500).decode("utf-8", errors="ignore")
                        status_code = hresp.status
                    finally:
                        hc.close()
                else:
                    resp = client.get(f"{base}{path}", headers={"User-Agent": "PortalSecPerimeter/1.0"})
                    status_code = resp.status_code
                    raw_body = (resp.text or "")[:1500]
                if status_code == 200:
                    if any(ind in raw_body for ind in indicators):
                        findings.append(
                            Finding(
                                check_id="exposed_sensitive_path",
                                target=path,
                                severity="critical",
                                complexity="low",
                                title=f"Archivo sensible accesible públicamente en {path}",
                                details={"path": path, "status_code": status_code},
                                remediation="Bloquear acceso en Nginx (location ~ /\\.) y revisar despliegue.",
                            )
                        )
        return findings, {"exposed_sensitive_path"}

    def _check_tls(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        base = str(context.config.get("public_site_url") or PUBLIC_SITE_URL)
        parsed = urlparse(base)
        host = parsed.hostname
        if not host or parsed.scheme != "https":
            return [], set()

        ctx = ssl.create_default_context()
        with socket.create_connection((host, 443), timeout=10) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert()

        not_after = cert.get("notAfter") if isinstance(cert, dict) else None
        if not not_after:
            return [], {"tls_expiry"}

        exp_ts = ssl.cert_time_to_seconds(not_after)
        days_left = (exp_ts - datetime.now(timezone.utc).timestamp()) / 86400.0
        findings: list[Finding] = []
        if days_left < 14:
            sev = "critical" if days_left < 3 else "high"
            findings.append(
                Finding(
                    check_id="tls_expiry",
                    target=f"{host}:443",
                    severity=sev,
                    complexity="low",
                    title=f"Certificado TLS de {host} caduca en {days_left:.1f} días",
                    details={"host": host, "days_left": round(days_left, 2), "not_after": not_after},
                    remediation="Renovar certificado TLS / revisar Cloudflare Edge Certificate o Certbot.",
                )
            )
        return findings, {"tls_expiry"}

    def _check_listening_ports(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        res = subprocess.run(["ss", "-H", "-tln"], capture_output=True, text=True, timeout=10, check=False)
        if res.returncode != 0:
            return [
                Finding(
                    check_id="listening_port_exposed",
                    target="source_unavailable",
                    severity="info",
                    complexity="low",
                    title="No se pudo ejecutar ss -H -tln para auditar puertos",
                    details={"returncode": res.returncode},
                )
            ], set()
        findings = parse_ss_listening(
            res.stdout,
            allowed_bind_prefixes=context.config.get("allowed_bind_prefixes"),
            allowed_public_ports=context.config.get("allowed_public_ports"),
        )
        return findings, {"listening_port_exposed"}

    def _check_env_permissions(self, _context: AgentContext) -> tuple[list[Finding], set[str]]:
        candidates: list[Path] = [REPO_DIR / "backend" / ".env"]
        candidates.extend((REPO_DIR / "frontend").glob(".env*"))
        etc_dir = Path("/etc/proyecto_empleo")
        if etc_dir.is_dir():
            candidates.extend(etc_dir.glob("*.env"))

        findings: list[Finding] = []
        for path in candidates:
            if path.name.endswith(".example") or not path.is_file():
                continue
            try:
                mode = stat.S_IMODE(os.stat(path).st_mode)
            except OSError:
                continue
            if mode & stat.S_IROTH:
                findings.append(
                    Finding(
                        check_id="env_file_permissions",
                        target=str(path),
                        severity="critical",
                        complexity="low",
                        title=f"Archivo de secretos legible por cualquier usuario ({oct(mode)}): {path.name}",
                        details={"path": str(path), "mode": oct(mode)},
                        remediation=f"Ejecutar `chmod 0640 {path}` (o `0600`).",
                    )
                )
            elif mode & stat.S_IWGRP:
                findings.append(
                    Finding(
                        check_id="env_file_permissions",
                        target=str(path),
                        severity="medium",
                        complexity="low",
                        title=f"Archivo de secretos con escritura de grupo ({oct(mode)}): {path.name}",
                        details={"path": str(path), "mode": oct(mode)},
                        remediation=f"Ajustar permisos con `chmod 0640 {path}` o `0600`.",
                    )
                )
        return findings, {"env_file_permissions"}

    def _check_os_updates(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        force = bool(context.config.get("force_os_updates", False))
        state = load_state("sec_perimeter_os_updates", default={})
        now_ts = time.time()
        last_ts = float(state.get("last_checked_ts") or 0)
        if not force and (now_ts - last_ts) < OS_UPDATES_TTL_SEC and isinstance(state.get("findings"), list):
            cached = [Finding(**f) for f in state["findings"] if isinstance(f, dict) and f.get("check_id")]
            return cached, {"os_security_updates", "os_reboot_required"}

        findings: list[Finding] = []
        apt_check = Path("/usr/lib/update-notifier/apt-check")
        if apt_check.is_file():
            proc = subprocess.run([str(apt_check)], capture_output=True, text=True, timeout=20, check=False)
            raw = (proc.stderr or proc.stdout or "").strip()
            m = re.match(r"^(\d+);(\d+)$", raw)
            if m:
                total_upg, sec_upg = int(m.group(1)), int(m.group(2))
                if sec_upg > 0:
                    findings.append(
                        Finding(
                            check_id="os_security_updates",
                            target="apt:security",
                            severity="high",
                            complexity="low",
                            title=f"{sec_upg} actualizaciones de seguridad pendientes en Ubuntu ({total_upg} totales)",
                            details={"security_updates": sec_upg, "total_updates": total_upg},
                            remediation="Ejecutar `sudo apt-get update && sudo apt-get upgrade` en ventana de mantenimiento.",
                        )
                    )

        if Path("/var/run/reboot-required").is_file():
            findings.append(
                Finding(
                    check_id="os_reboot_required",
                    target="host:reboot-required",
                    severity="medium",
                    complexity="low",
                    title="El servidor requiere reinicio pendiente (/var/run/reboot-required)",
                    details={"reboot_required": True},
                    remediation="Programar reinicio controlado de ecosierraserver.",
                )
            )
        save_state(
            "sec_perimeter_os_updates",
            {
                "last_checked_ts": now_ts,
                "findings": [f.to_dict() if hasattr(f, "to_dict") else vars(f) for f in findings],
            },
        )
        return findings, {"os_security_updates", "os_reboot_required"}
