"""Agente de Seguridad 3: Vigía de Amenazas (secretos en repo/commits, fuerza bruta admin y logs Nginx)."""

from __future__ import annotations

import hashlib
import os
import re
import subprocess
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

from agents.base import AgentContext
from agents.seclegal.base_seclegal import REPO_DIR, CheckFn, SecLegalAgent
from agents.seclegal.findings import Finding
from agents.seclegal.state import load_state, save_state
import time


CRITICAL_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github_token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("stripe_live_key", re.compile(r"\b(?:sk|rk)_live_[0-9a-zA-Z]{20,}\b")),
    ("stripe_whsec", re.compile(r"\bwhsec_[A-Za-z0-9]{20,}\b")),
    ("telegram_bot_token", re.compile(r"\b\d{8,10}:[A-Za-z0-9_-]{35}\b")),
    ("private_key_block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
)

GENERIC_SECRET_PATTERN = re.compile(
    r"""(?i)\b(?:password|passwd|secret|api_key|token)\s*[:=]\s*(['"])([^'"\s]{16,})\1"""
)
PLACEHOLDER_SUBSTRINGS = ("change_me", "example", "xxx", "test", "dummy", "placeholder", "your_")

NGINX_COMBINED_RE = re.compile(
    r'^(?P<ip>\S+)\s+\S+\s+\S+\s+\[(?P<time>[^\]]+)\]\s+"(?P<method>[A-Z]+)\s+(?P<path>[^"\s]+)[^"]*"\s+(?P<status>\d{3})\s+\S+(?:\s+"[^"]*"\s+"(?P<ua>[^"]*)")?'
)
PROBE_PATH_RE = re.compile(
    r"(?:/(?:wp-admin|\.env|\.git|phpmyadmin|actuator)|169\.254\.169\.254|file://|gopher://)",
    re.IGNORECASE,
)
INTERNAL_SCANNER_UA_PREFIXES = ("PortalSecPerimeter/",)
MIN_BLOCKED_PROBE_ALERT = 20


def truncate_ip_24(ip_str: str) -> str:
    """Trunca una IPv4 a /24 (o IPv6 a /48) antes de persistir o notificar."""
    raw = (ip_str or "").strip()
    if "." in raw and raw.count(".") == 3:
        parts = raw.split(".")
        return f"{parts[0]}.{parts[1]}.{parts[2]}.0/24"
    if ":" in raw:
        parts = [p for p in raw.split(":") if p]
        return ":".join(parts[:3]) + "::/48"
    return "0.0.0.0/0"


def scan_text_for_secrets(rel_path: str, text: str) -> list[Finding]:
    """Escanea texto línea a línea buscando secretos sin guardar nunca el valor literal."""
    findings: list[Finding] = []
    norm_rel = rel_path.replace("\\", "/")
    is_test_path = "/tests/" in f"/{norm_rel}" or norm_rel.startswith("tests/") or "test_" in Path(norm_rel).name
    seen_fp_keys: set[str] = set()

    for line_no, line in enumerate((text or "").splitlines(), start=1):
        for rule_id, regex in CRITICAL_SECRET_PATTERNS:
            for m in regex.finditer(line):
                val = m.group(0)
                if is_test_path and any(tok in val.lower() for tok in ("fake", "dummy", "example", "000000", "0123456789")):
                    continue
                val_sha = hashlib.sha256(val.encode("utf-8")).hexdigest()[:12]
                target = f"{norm_rel}:{line_no}:{rule_id}:{val_sha}"
                if target in seen_fp_keys:
                    continue
                seen_fp_keys.add(target)
                findings.append(
                    Finding(
                        check_id="repo_secret_leak",
                        target=target,
                        severity="critical",
                        complexity="high",
                        title=f"Posible secreto ({rule_id}) detectado en {norm_rel}:{line_no}",
                        details={
                            "file": norm_rel,
                            "line": line_no,
                            "rule": rule_id,
                            "redacted": val[:4] + "…",
                        },
                        remediation="Revocar/rotar inmediatamente la credencial y retirarla del código e historial Git.",
                    )
                )

        if not is_test_path:
            for m in GENERIC_SECRET_PATTERN.finditer(line):
                val = m.group(2)
                low = val.lower()
                if any(ph in low for ph in PLACEHOLDER_SUBSTRINGS):
                    continue
                val_sha = hashlib.sha256(val.encode("utf-8")).hexdigest()[:12]
                target = f"{norm_rel}:{line_no}:generic_secret:{val_sha}"
                if target in seen_fp_keys:
                    continue
                seen_fp_keys.add(target)
                findings.append(
                    Finding(
                        check_id="repo_secret_leak",
                        target=target,
                        severity="medium",
                        complexity="medium",
                        title=f"Posible secreto hardcodeado en {norm_rel}:{line_no}",
                        details={
                            "file": norm_rel,
                            "line": line_no,
                            "rule": "generic_secret",
                            "redacted": val[:4] + "…",
                        },
                        remediation="Mover el valor a variables de entorno (.env) y rotar si fuese real.",
                    )
                )
    return findings


def analyze_nginx_lines(lines: list[str], now_utc: datetime | None = None) -> list[Finding]:
    """Analiza líneas en formato Nginx combined de los últimos 60 minutos sin exponer IPs crudas."""
    now = now_utc or datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=60)

    total_reqs = 0
    count_5xx = 0
    ip_4xx_counts: Counter[str] = Counter()
    probe_count = 0
    unblocked_probe_count = 0

    for line in lines:
        m = NGINX_COMBINED_RE.match(line)
        if not m:
            continue
        ua = (m.group("ua") or "").strip()
        if any(ua.startswith(pref) for pref in INTERNAL_SCANNER_UA_PREFIXES):
            continue
        try:
            dt = datetime.strptime(m.group("time"), "%d/%b/%Y:%H:%M:%S %z").astimezone(timezone.utc)
        except Exception:
            continue
        if dt < cutoff:
            continue

        total_reqs += 1
        status = int(m.group("status"))
        path = m.group("path")
        ip_raw = m.group("ip")

        if 500 <= status <= 599:
            count_5xx += 1
        elif 400 <= status <= 499:
            ip_4xx_counts[truncate_ip_24(ip_raw)] += 1

        if PROBE_PATH_RE.search(path):
            probe_count += 1
            if 200 <= status < 300:
                unblocked_probe_count += 1

    findings: list[Finding] = []
    if total_reqs >= 200 and (count_5xx / total_reqs) > 0.05:
        ratio = round((count_5xx / total_reqs) * 100.0, 2)
        findings.append(
            Finding(
                check_id="nginx_5xx_spike",
                target="nginx:5xx_ratio",
                severity="high",
                complexity="medium",
                title=f"Pico de errores 5xx en Nginx ({ratio}% sobre {total_reqs} peticiones/1h)",
                details={"requests_1h": total_reqs, "errors_5xx": count_5xx, "ratio_pct": ratio},
                remediation="Inspeccionar `/var/log/nginx/error.log` y logs de PM2.",
            )
        )

    for subnet, cnt in ip_4xx_counts.items():
        if cnt > 300:
            findings.append(
                Finding(
                    check_id="nginx_4xx_flood",
                    target=f"nginx:4xx:{subnet}",
                    severity="medium",
                    complexity="low",
                    title=f"Ráfaga de {cnt} respuestas 4xx desde {subnet} en 1h",
                    details={"subnet": subnet, "count_4xx": cnt},
                    remediation="Evaluar regla WAF/Rate Limit en Cloudflare o Nginx.",
                )
            )

    if unblocked_probe_count > 0 or probe_count >= MIN_BLOCKED_PROBE_ALERT:
        sev = "high" if unblocked_probe_count > 0 else ("medium" if probe_count > 100 else "low")
        findings.append(
            Finding(
                check_id="nginx_recon_probes",
                target="nginx:probes",
                severity=sev,
                complexity="low",
                title=f"Detectadas {probe_count} sondas de escaneo/SSRF en Nginx (1h)",
                details={"probe_count_1h": probe_count, "unblocked_probe_count_1h": unblocked_probe_count},
                remediation="Verificar que Cloudflare WAF/Nginx bloquean rutas sensibles y escáneres.",
            )
        )

    return findings


class SecThreatwatchAgent(SecLegalAgent):
    """Detección horaria de secretos en repo/git, fuerza bruta en admin y señales en Nginx."""

    agent_key = "sec_threatwatch"
    domain = "security"
    lock_ttl_seconds = 240
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("secrets_repo", self._check_secrets_repo),
            ("auth_bruteforce", self._check_auth_bruteforce),
            ("nginx_signals", self._check_nginx_signals),
        ]

    def _list_repo_files(self) -> list[Path]:
        if (REPO_DIR / ".git").exists():
            res = subprocess.run(
                ["git", "-C", str(REPO_DIR), "-c", f"safe.directory={REPO_DIR}", "ls-files"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0 and res.stdout.strip():
                return [REPO_DIR / line for line in res.stdout.splitlines() if line.strip()]

        files: list[Path] = []
        skip_dirs = {"node_modules", "venv", ".next", ".git", "__pycache__"}
        for root, dirs, filenames in os.walk(REPO_DIR):
            dirs[:] = [d for d in dirs if d not in skip_dirs]
            for fn in filenames:
                files.append(Path(root) / fn)
        return files

    def _get_git_head_and_dirty(self) -> tuple[str, bool]:
        if not (REPO_DIR / ".git").exists():
            return "", True
        head_res = subprocess.run(
            ["git", "-C", str(REPO_DIR), "-c", f"safe.directory={REPO_DIR}", "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        head_sha = (head_res.stdout or "").strip() if head_res.returncode == 0 else ""
        st_res = subprocess.run(
            ["git", "-C", str(REPO_DIR), "-c", f"safe.directory={REPO_DIR}", "status", "--porcelain"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        dirty = bool((st_res.stdout or "").strip()) if st_res.returncode == 0 else True
        return head_sha, dirty

    def _check_secrets_repo(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        findings: list[Finding] = []
        force_full = bool(context.config.get("force_full_scan", False))
        head_sha, is_dirty = self._get_git_head_and_dirty()
        cache = load_state("threatwatch_repo_scan_state", default={})
        now_ts = time.time()
        use_cached_repo = (
            not force_full
            and bool(head_sha)
            and not is_dirty
            and cache.get("head_sha") == head_sha
            and (now_ts - float(cache.get("ts") or 0)) < 86400
            and isinstance(cache.get("repo_findings"), list)
        )

        if use_cached_repo:
            repo_findings = [Finding(**f) for f in cache["repo_findings"] if isinstance(f, dict) and f.get("check_id")]
            findings.extend(repo_findings)
        else:
            repo_findings: list[Finding] = []
            for path in self._list_repo_files():
                if not path.is_file():
                    continue
                rel = str(path.relative_to(REPO_DIR)).replace("\\", "/")
                if any(seg in rel.split("/") for seg in ("node_modules", "venv", ".next")):
                    continue
                if path.name.startswith(".env") and not path.name.endswith(".example"):
                    repo_findings.append(
                        Finding(
                            check_id="repo_tracked_env",
                            target=rel,
                            severity="critical",
                            complexity="high",
                            title=f"Archivo .env rastreado en Git: {rel}",
                            details={"file": rel},
                            remediation="Eliminar del índice Git (`git rm --cached`) y rotar credenciales.",
                        )
                    )
                try:
                    if path.stat().st_size > 1_048_576:
                        continue
                    raw = path.read_bytes()
                except OSError:
                    continue
                if b"\x00" in raw[:4096]:
                    continue
                repo_findings.extend(scan_text_for_secrets(rel, raw.decode("utf-8", errors="replace")))

            findings.extend(repo_findings)
            if head_sha and not is_dirty:
                save_state(
                    "threatwatch_repo_scan_state",
                    {
                        "head_sha": head_sha,
                        "ts": now_ts,
                        "repo_findings": [f.to_dict() if hasattr(f, "to_dict") else vars(f) for f in repo_findings],
                    },
                )

        if (REPO_DIR / ".git").exists():
            max_diff_bytes = 2 * 1024 * 1024
            git_cmd = [
                "git",
                "-C",
                str(REPO_DIR),
                "-c",
                f"safe.directory={REPO_DIR}",
                "log",
                "-p",
                "--max-count=30",
                "--since=48.hours",
                "--no-color",
                "--",
                ".",
                ":(exclude)frontend/package-lock.json",
                ":(exclude)backend/tests/",
                ":(exclude)frontend/tests/",
                ":(exclude)graphify-out/",
                ":(exclude)*.map",
                ":(exclude)*.sql",
            ]
            proc = subprocess.Popen(
                git_cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
            )
            diff_chunks: list[str] = []
            read_bytes = 0
            timed_out = False
            try:
                assert proc.stdout is not None
                for line in proc.stdout:
                    diff_chunks.append(line)
                    read_bytes += len(line.encode("utf-8", errors="ignore"))
                    if read_bytes >= max_diff_bytes:
                        proc.terminate()
                        break
                proc.wait(timeout=25)
            except subprocess.TimeoutExpired:
                timed_out = True
                proc.kill()
                proc.wait(timeout=5)
            finally:
                stderr_txt = ""
                try:
                    if proc.stderr is not None:
                        stderr_txt = proc.stderr.read()[:200]
                except Exception:
                    pass
            diff_stdout = "".join(diff_chunks)
            if timed_out or (proc.returncode not in (0, -15) and read_bytes < max_diff_bytes):
                findings.append(
                    Finding(
                        check_id="git_log_scan_failed",
                        target="git_log_48h",
                        severity="warn",
                        complexity="low",
                        title=f"No se pudo inspeccionar historial git 48h (exit={proc.returncode})",
                        details={"stderr": stderr_txt, "timed_out": timed_out},
                        remediation="Verificar permisos / safe.directory de git en el servidor.",
                    )
                )
            elif diff_stdout:
                findings.extend(self._scan_git_diff_added_lines(diff_stdout))

        return findings, {"repo_secret_leak", "repo_tracked_env", "git_log_scan_failed"}

    def _scan_git_diff_added_lines(self, diff_stdout: str) -> list[Finding]:
        """Agrupa líneas añadidas por archivo del diff para preservar ruta y evitar falsos positivos en tests."""
        by_file: dict[str, list[str]] = {}
        cur_file = "unknown"
        for ln in (diff_stdout or "").splitlines():
            if ln.startswith("+++ b/"):
                cur_file = ln[6:].strip() or "unknown"
                continue
            if ln.startswith("+++ "):
                continue
            if ln.startswith("+"):
                by_file.setdefault(cur_file, []).append(ln[1:])

        findings: list[Finding] = []
        for rel_file, added in by_file.items():
            norm = rel_file.replace("\\", "/")
            if "/tests/" in f"/{norm}" or norm.startswith("tests/"):
                continue
            findings.extend(scan_text_for_secrets(f"git_log_48h:{norm}", "\n".join(added)))
        return findings

    def _check_auth_bruteforce(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        findings: list[Finding] = []
        with context.conn.cursor() as cur:
            cur.execute(
                """
                SELECT ip_hash, COUNT(*) AS fail_cnt
                FROM admin_audit_logs
                WHERE created_at >= NOW() - INTERVAL 1 HOUR
                  AND success = 0
                GROUP BY ip_hash
                """
            )
            rows = cur.fetchall()

            total_fails = 0
            for ip_hash, cnt in rows:
                n = int(cnt or 0)
                total_fails += n
                if n > 10:
                    safe_hash = str(ip_hash or "unknown")[:16]
                    findings.append(
                        Finding(
                            check_id="admin_bruteforce_ip",
                            target=f"ip_hash:{safe_hash}",
                            severity="high",
                            complexity="low",
                            title=f"{n} intentos admin fallidos en 1h desde ip_hash {safe_hash}…",
                            details={"ip_hash_prefix": safe_hash, "failures_1h": n},
                            remediation="Revisar Cloudflare Rate Limiting / IP block sobre /admin.",
                        )
                    )

            if total_fails > 50:
                findings.append(
                    Finding(
                        check_id="admin_bruteforce_global",
                        target="admin_audit_logs:1h",
                        severity="critical",
                        complexity="medium",
                        title=f"Ataque distribuido en /admin: {total_fails} fallos en la última hora",
                        details={"total_failures_1h": total_fails},
                        remediation="Activar modo Under Attack / bloqueo WAF en Cloudflare sobre /admin.",
                    )
                )

            cur.execute(
                """
                SELECT session_version, global_revoke_before, updated_at
                FROM admin_security_state
                WHERE updated_at >= NOW() - INTERVAL 1 HOUR
                LIMIT 1
                """
            )
            sec_row = cur.fetchone()
            if sec_row:
                findings.append(
                    Finding(
                        check_id="admin_security_state_changed",
                        target="admin_security_state",
                        severity="info",
                        complexity="low",
                        title="Cambio reciente en admin_security_state (última hora)",
                        details={"session_version": int(sec_row[0]), "global_revoke_before": int(sec_row[1])},
                        remediation="Confirmar que la rotación/revocación global de sesiones fue intencionada.",
                    )
                )

        return findings, {"admin_bruteforce_ip", "admin_bruteforce_global", "admin_security_state_changed"}

    def _check_nginx_signals(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        log_path = Path(str(context.config.get("nginx_access_log") or "/var/log/nginx/access.log"))
        try:
            with log_path.open("rb") as fh:
                fh.seek(0, os.SEEK_END)
                size = fh.tell()
                read_bytes = min(size, 5 * 1024 * 1024)
                fh.seek(max(0, size - read_bytes))
                tail_text = fh.read(read_bytes).decode("utf-8", errors="replace")
        except (FileNotFoundError, PermissionError, OSError) as exc:
            return [
                Finding(
                    check_id="nginx_signals",
                    target="source_unavailable",
                    severity="info",
                    complexity="low",
                    title=f"Log de Nginx no legible ({log_path}): {type(exc).__name__}",
                    details={"log_path": str(log_path), "reason": type(exc).__name__},
                    remediation="Añadir usuario `ecosierra` al grupo `adm` en ecosierraserver si se desea lectura de Nginx.",
                )
            ], set()

        findings = analyze_nginx_lines(tail_text.splitlines())
        return findings, {"nginx_5xx_spike", "nginx_4xx_flood", "nginx_recon_probes"}
