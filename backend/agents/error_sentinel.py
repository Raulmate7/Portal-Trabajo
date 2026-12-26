"""Agente 16: Centinela de Errores (error_sentinel, observabilidad determinista 0 tokens)."""

from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import re
import shutil
import subprocess
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Optional
from zoneinfo import ZoneInfo

import requests

from agents.base import AgentContext, AgentRunResult, BaseAgentRunner
from agents.db import record_agent_event, resolve_pending_agent_events
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir


MADRID_TZ = ZoneInfo("Europe/Madrid")

MAX_LOG_READ_BYTES = 5 * 1024 * 1024  # 5 MB por archivo y ejecución
MAX_SAMPLES_PER_FINGERPRINT = 3
MAX_SAMPLE_CHARS = 240

DEFAULT_PM2_ERROR_LOG = Path("/home/ecosierra/.pm2/logs/portal-trabajo-error.log")
DEFAULT_PORTAL_LOG_DIR = Path("/var/log/portal_empleo")
DEFAULT_NGINX_ERROR_LOG = Path("/var/log/nginx/error.log")
DEFAULT_NGINX_ACCESS_LOG = Path("/var/log/nginx/access.log")

DEFAULT_JOURNAL_UNITS: tuple[str, ...] = (
    "portal-web",
    "portal-agents",
    "nginx",
    "mysql",
    "redis-server",
    "cloudflared",
)

DEFAULT_SMOKE_ROUTES: tuple[str, ...] = (
    "/",
    "/api/health",
    "/salarios",
    "/trabajo-remoto",
    "/blog",
    "/ofertas-hoy",
    "/sitemap.xml",
    "/robots.txt",
    "/feed.xml",
)
APP_ERROR_SPIKE_CLEAN_RUNS_TO_RESOLVE = 4

MANAGED_EVENT_TYPES: dict[str, tuple[str, ...]] = {
    "app_logs": ("app_error_spike", "log_unreadable"),
    "nginx_error": ("nginx_upstream_errors", "log_unreadable"),
    "nginx_5xx": ("http_5xx_rate_high", "log_unreadable"),
    "journal": ("journal_errors", "log_unreadable"),
    "resources": ("memory_pressure", "swap_pressure", "load_high", "inode_pressure"),
    "mysql": ("mysql_connections_high", "mysql_aborted_spike"),
    "route_smoke": ("route_smoke_failed", "route_slow"),
}

# oom_kill_detected requiere confirmación humana en /admin/oficina o Telegram (no se auto-resuelve)
NON_AUTO_RESOLVE_EVENT_TYPES: frozenset[str] = frozenset({"oom_kill_detected"})

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
_IPV4_RE = re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b")
_IPV6_CANDIDATE_RE = re.compile(r"(?<![A-Za-z0-9:/])[0-9A-Fa-f:]{2,45}(?:%[A-Za-z0-9_.\-]+)?(?![A-Za-z0-9:])")
_COOKIE_HEADER_RE = re.compile(r"(?i)\b((?:set-)?cookie\s*:\s*)[^\r\n]+")
_SESSION_KV_RE = re.compile(r"(?i)\b((?:session|sessionid|sid|csrf|xsrf|jwt|auth_token)=)[^;\s&\"']+")

_APP_ERROR_RE = re.compile(
    r"(?:\b(?:ERROR|CRITICAL|FATAL)\b|Traceback \(most recent call last\):|"
    r"Unhandled(?:Promise)?Rejection|Unhandled exception|ECONNREFUSED|ETIMEDOUT|"
    r"\b(?:EACCES|EPERM|ENOENT)\b|\bError in [A-Za-z0-9_.]+:|\[\s*Error:|"
    r"\bER_[A-Z0-9_]+\b|OperationalError|Segmentation fault|"
    r"\b(?:TypeError|ReferenceError|SyntaxError|RangeError):)"
)
_APP_IGNORED_RE = re.compile(r"Attempt\s+\d+/\d+\s+succeeded", re.IGNORECASE)
_APP_IMMEDIATE_RE = re.compile(
    r"(?:Traceback \(most recent call last\):|Unhandled(?:Promise)?Rejection|Unhandled exception|\bCRITICAL\b|\bFATAL\b|Segmentation fault)"
)
_NGINX_UPSTREAM_RE = re.compile(
    r"(?:upstream timed out|connect\(\) failed|no live upstreams|recv\(\) failed|\b(?:crit|emerg|alert)\b)",
    re.IGNORECASE,
)
_NGINX_STATUS_RE = re.compile(r'"\s+(\d{3})\s+')

_FP_ISO_TS_RE = re.compile(r"\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+\-]\d{2}:?\d{2})?")
_FP_SYSLOG_TS_RE = re.compile(r"^(?:[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}|\d{4}/\d{2}/\d{2}\s+\d{2}:\d{2}:\d{2})")
_FP_UUID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
_FP_HEX_RE = re.compile(r"\b(?:0x)?[0-9a-fA-F]{8,}\b")
_FP_NUM_RE = re.compile(r"\b\d+\b")
_FP_WS_RE = re.compile(r"\s+")


def _replace_ipv6(match: re.Match[str]) -> str:
    token = match.group(0)
    if "::" not in token and token.count(":") < 3:
        return token
    base = token.split("%", 1)[0]
    try:
        ipaddress.IPv6Address(base)
        return "[IP_REDACTED]"
    except ValueError:
        return token


def redact_log_text(text: str) -> str:
    """Redacta secretos, credenciales, emails, IPs y cookies antes de persistir o enviar."""
    if not text:
        return ""
    cleaned = redact_secrets(str(text))
    cleaned = _COOKIE_HEADER_RE.sub(r"\1[COOKIE_REDACTED]", cleaned)
    cleaned = _SESSION_KV_RE.sub(r"\1[SESSION_REDACTED]", cleaned)
    cleaned = _EMAIL_RE.sub("[EMAIL_REDACTED]", cleaned)
    cleaned = _IPV4_RE.sub("[IP_REDACTED]", cleaned)
    cleaned = _IPV6_CANDIDATE_RE.sub(_replace_ipv6, cleaned)
    return cleaned


def fingerprint_line(line: str) -> str:
    """Genera una huella estable sha1[:12] normalizando timestamps, UUIDs, hex, IPs y números."""
    norm = redact_log_text(line)
    norm = _FP_ISO_TS_RE.sub("<TS>", norm)
    norm = _FP_SYSLOG_TS_RE.sub("<TS>", norm)
    norm = _FP_UUID_RE.sub("<UUID>", norm)
    norm = _FP_HEX_RE.sub("<HEX>", norm)
    norm = _FP_NUM_RE.sub("<N>", norm)
    norm = _FP_WS_RE.sub(" ", norm).strip().lower()
    return hashlib.sha1(norm.encode("utf-8", errors="replace"), usedforsecurity=False).hexdigest()[:12]


def _default_run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=10, check=False)


def _state_file_path() -> Path:
    return Path(get_runtime_dir()) / "error_sentinel_state.json"


def load_sentinel_state(state_path: Optional[Path] = None) -> dict[str, Any]:
    path = state_path or _state_file_path()
    try:
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data.setdefault("logs", {})
                return data
    except Exception:
        pass
    return {"logs": {}}


def save_sentinel_state(state: dict[str, Any], state_path: Optional[Path] = None) -> None:
    path = state_path or _state_file_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(path)


def read_log_incremental(
    log_path: Path,
    state: Optional[dict[str, Any]] = None,
    *,
    max_bytes: int = MAX_LOG_READ_BYTES,
    tail_only: bool = False,
) -> tuple[list[str], str, Optional[str]]:
    """Lee un log de forma incremental (por inode+offset) o solo su cola en modo read-only.

    Devuelve (lines, status, error_name), donde status es 'ok', 'missing' o 'unreadable'.
    """
    try:
        st = log_path.stat()
    except FileNotFoundError:
        return [], "missing", None
    except (PermissionError, OSError) as exc:
        return [], "unreadable", type(exc).__name__

    size = int(st.st_size)
    inode = int(st.st_ino)
    logs_state = state.setdefault("logs", {}) if state is not None else {}
    key = str(log_path)
    prev = logs_state.get(key) if isinstance(logs_state.get(key), dict) else None

    if tail_only or prev is None:
        start_offset = max(0, size - max_bytes)
    else:
        prev_inode = prev.get("inode")
        prev_offset = int(prev.get("offset") or 0)
        if prev_inode != inode or size < prev_offset:
            # Rotación o truncado
            start_offset = max(0, size - max_bytes)
        elif size - prev_offset > max_bytes:
            start_offset = size - max_bytes
        else:
            start_offset = prev_offset

    try:
        with log_path.open("rb") as fh:
            fh.seek(start_offset)
            raw = fh.read(max_bytes)
            new_offset = fh.tell()
    except FileNotFoundError:
        return [], "missing", None
    except (PermissionError, OSError) as exc:
        return [], "unreadable", type(exc).__name__

    if state is not None and not tail_only:
        logs_state[key] = {"inode": inode, "offset": new_offset}

    text = raw.decode("utf-8", errors="replace")
    return text.splitlines(), "ok", None


def _unreadable_finding(log_path: Path, reason: str, component_prefix: str = "log") -> dict[str, Any]:
    return {
        "event_type": "log_unreadable",
        "severity": "info",
        "component": f"{component_prefix}:{log_path}",
        "title": f"Log no legible ({log_path}): {reason}",
        "details": {"log_path": str(log_path), "reason": reason},
    }


def _is_recent_file(path: Path, max_age_sec: int = 86400) -> bool:
    try:
        return (time.time() - path.stat().st_mtime) <= max_age_sec
    except OSError:
        return False


def _resolve_default_app_logs() -> list[Path]:
    paths: list[Path] = []
    pm2_home_candidate = Path.home() / ".pm2" / "logs" / "portal-trabajo-error.log"
    for candidate in (pm2_home_candidate, DEFAULT_PM2_ERROR_LOG):
        if candidate not in paths and candidate.exists() and _is_recent_file(candidate):
            paths.append(candidate)

    if DEFAULT_PORTAL_LOG_DIR.is_dir():
        for p in sorted(DEFAULT_PORTAL_LOG_DIR.glob("*.log")):
            if p not in paths:
                paths.append(p)
    return paths


def _parse_log_line_timestamp(line: str) -> Optional[datetime]:
    """Extrae timestamp ISO-8601 o syslog básico del inicio de una línea de log si existe (R3-M08-027)."""
    m_iso = re.match(r"^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})", line)
    if m_iso:
        try:
            return datetime.fromisoformat(m_iso.group(1).replace(" ", "T")).replace(tzinfo=MADRID_TZ)
        except Exception:
            return None
    return None


def check_app_logs(
    log_paths: Optional[list[Path]] = None,
    state: Optional[dict[str, Any]] = None,
    *,
    max_bytes: int = MAX_LOG_READ_BYTES,
    tail_only: bool = False,
    min_spike_count: int = 5,
    since_seconds: Optional[float] = None,
    now: Optional[datetime] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """1. Detecta picos de error o tracebacks/unhandled en logs PM2 y /var/log/portal_empleo/*.log."""
    paths = log_paths if log_paths is not None else _resolve_default_app_logs()
    findings: list[dict[str, Any]] = []
    groups: dict[str, dict[str, Any]] = {}
    scanned: list[str] = []
    missing: list[str] = []
    unreadable: list[str] = []
    cutoff_dt: Optional[datetime] = None
    if since_seconds is not None and since_seconds > 0:
        ref_now = now or datetime.now(MADRID_TZ)
        cutoff_dt = ref_now - timedelta(seconds=float(since_seconds))

    for path in paths:
        lines, status, err_name = read_log_incremental(
            path, state, max_bytes=max_bytes, tail_only=tail_only
        )
        if status == "missing":
            missing.append(str(path))
            continue
        if status == "unreadable":
            unreadable.append(str(path))
            findings.append(_unreadable_finding(path, err_name or "PermissionError", "log"))
            continue

        scanned.append(str(path))
        idx_line = 0
        n_lines = len(lines)
        while idx_line < n_lines:
            raw_line = lines[idx_line]
            idx_line += 1
            if not raw_line or _APP_IGNORED_RE.search(raw_line) or not _APP_ERROR_RE.search(raw_line):
                continue
            if cutoff_dt is not None:
                line_dt = _parse_log_line_timestamp(raw_line)
                if line_dt is not None and line_dt < cutoff_dt:
                    continue
            combined_line = raw_line
            if "Traceback (most recent call last):" in raw_line:
                tb_frames: list[str] = [raw_line]
                saw_indented_frame = False
                while idx_line < n_lines:
                    nxt = lines[idx_line]
                    if nxt.startswith(("  ", "\t")):
                        saw_indented_frame = True
                        tb_frames.append(nxt.strip())
                        idx_line += 1
                    elif saw_indented_frame and re.match(r"^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception|Interrupt|Exit)\b", nxt.strip()):
                        tb_frames.append(nxt.strip())
                        idx_line += 1
                        break
                    else:
                        break
                if len(tb_frames) > 1:
                    combined_line = f"{tb_frames[0]} -> {tb_frames[-1]}"
            fp = fingerprint_line(combined_line)
            bucket = groups.get(fp)
            if bucket is None:
                bucket = {
                    "fingerprint": fp,
                    "count": 0,
                    "immediate": False,
                    "sources": set(),
                    "samples": [],
                }
                groups[fp] = bucket
            bucket["count"] += 1
            bucket["sources"].add(path.name)
            if _APP_IMMEDIATE_RE.search(combined_line):
                bucket["immediate"] = True
            if len(bucket["samples"]) < MAX_SAMPLES_PER_FINGERPRINT:
                safe_sample = redact_log_text(combined_line)[:MAX_SAMPLE_CHARS]
                if safe_sample not in bucket["samples"]:
                    bucket["samples"].append(safe_sample)

    ranked = sorted(groups.values(), key=lambda b: b["count"], reverse=True)
    for bucket in ranked:
        cnt = int(bucket["count"])
        is_immediate = bool(bucket["immediate"])
        if not is_immediate and cnt < min_spike_count:
            continue
        sev = "error" if (is_immediate or cnt >= 20) else "warn"
        fp = bucket["fingerprint"]
        srcs = sorted(bucket["sources"])
        findings.append(
            {
                "event_type": "app_error_spike",
                "severity": sev,
                "component": f"app_log:{fp}",
                "title": f"Errores en {', '.join(srcs)} (×{cnt}, huella {fp})",
                "details": {
                    "fingerprint": fp,
                    "count": cnt,
                    "immediate": is_immediate,
                    "sources": srcs,
                    "samples": bucket["samples"],
                },
            }
        )

    meta = {
        "scanned": scanned,
        "missing": missing,
        "unreadable": unreadable,
        "total_error_lines": sum(b["count"] for b in ranked),
        "unique_fingerprints": len(ranked),
        "top_fingerprints": [
            {
                "fingerprint": b["fingerprint"],
                "count": b["count"],
                "sources": sorted(b["sources"]),
                "sample": b["samples"][0] if b["samples"] else "",
            }
            for b in ranked[:10]
        ],
    }
    return findings, meta


def check_nginx_error_log(
    log_path: Path = DEFAULT_NGINX_ERROR_LOG,
    state: Optional[dict[str, Any]] = None,
    *,
    max_bytes: int = MAX_LOG_READ_BYTES,
    tail_only: bool = False,
    min_count: int = 3,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """2. Detecta timeouts o fallos de upstream en /var/log/nginx/error.log."""
    lines, status, err_name = read_log_incremental(
        log_path, state, max_bytes=max_bytes, tail_only=tail_only
    )
    if status == "missing":
        return [], {"status": "missing", "matched": 0}
    if status == "unreadable":
        return [_unreadable_finding(log_path, err_name or "PermissionError", "log")], {
            "status": "unreadable",
            "reason": err_name,
        }

    samples: list[str] = []
    matched = 0
    for line in lines:
        if _NGINX_UPSTREAM_RE.search(line):
            matched += 1
            if len(samples) < MAX_SAMPLES_PER_FINGERPRINT:
                samples.append(redact_log_text(line)[:MAX_SAMPLE_CHARS])

    findings: list[dict[str, Any]] = []
    if matched >= min_count:
        findings.append(
            {
                "event_type": "nginx_upstream_errors",
                "severity": "error",
                "component": "nginx:upstream",
                "title": f"Nginx registró {matched} errores de upstream en {log_path.name}",
                "details": {"count": matched, "samples": samples},
            }
        )

    return findings, {"status": "ok", "matched": matched, "samples": samples}


def check_nginx_5xx_rate(
    log_path: Path = DEFAULT_NGINX_ACCESS_LOG,
    state: Optional[dict[str, Any]] = None,
    *,
    max_bytes: int = MAX_LOG_READ_BYTES,
    tail_only: bool = False,
    min_5xx: int = 10,
    min_rate: float = 0.02,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """3. Detecta tasa elevada de respuestas HTTP 5xx (>2% y >=10) en Nginx access.log."""
    lines, status, err_name = read_log_incremental(
        log_path, state, max_bytes=max_bytes, tail_only=tail_only
    )
    if status == "missing":
        return [], {"status": "missing", "total": 0, "count_5xx": 0, "rate_5xx": 0.0}
    if status == "unreadable":
        return [_unreadable_finding(log_path, err_name or "PermissionError", "log")], {
            "status": "unreadable",
            "reason": err_name,
        }

    total = 0
    count_5xx = 0
    samples_5xx: list[str] = []
    for line in lines:
        m = _NGINX_STATUS_RE.search(line)
        if not m:
            continue
        total += 1
        code = int(m.group(1))
        if 500 <= code <= 599:
            count_5xx += 1
            if len(samples_5xx) < MAX_SAMPLES_PER_FINGERPRINT:
                samples_5xx.append(redact_log_text(line)[:MAX_SAMPLE_CHARS])

    rate = (count_5xx / total) if total > 0 else 0.0
    findings: list[dict[str, Any]] = []
    if total >= 20 and count_5xx >= min_5xx and rate > min_rate:
        pct = round(rate * 100, 2)
        findings.append(
            {
                "event_type": "http_5xx_rate_high",
                "severity": "error" if rate >= 0.05 else "warn",
                "component": "nginx:5xx_rate",
                "title": f"Tasa HTTP 5xx alta en Nginx: {pct}% ({count_5xx}/{total})",
                "details": {
                    "total_requests": total,
                    "count_5xx": count_5xx,
                    "rate_pct": pct,
                    "samples": samples_5xx,
                },
            }
        )

    return findings, {
        "status": "ok",
        "total": total,
        "count_5xx": count_5xx,
        "rate_pct": round(rate * 100, 2),
    }


def check_journal_errors(
    units: tuple[str, ...] = DEFAULT_JOURNAL_UNITS,
    *,
    since: str = "15 min ago",
    state: Optional[dict[str, Any]] = None,
    runner: Callable[[list[str]], subprocess.CompletedProcess[str]] = _default_run_cmd,
    which_fn: Callable[[str], Optional[str]] = shutil.which,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """4. Revisa errores de prioridad err..emerg en journald con cursor persistente (M08-036)."""
    if which_fn("journalctl") is None:
        return [], {"status": "unavailable"}

    base_cmd = ["journalctl"]
    for u in units:
        base_cmd.extend(["-u", u])
    prev_cursor = str((state or {}).get("journal_cursor") or "").strip() if state is not None else ""
    if prev_cursor:
        cmd = [*base_cmd, "-p", "err", "--after-cursor", prev_cursor, "-n", "1000", "--no-pager", "-o", "json"]
    else:
        cmd = [*base_cmd, "-p", "err", "--since", since, "-n", "1000", "--no-pager", "-o", "json"]

    proc = runner(cmd)
    if proc.returncode != 0 and prev_cursor:
        cmd = [*base_cmd, "-p", "err", "--since", since, "-n", "1000", "--no-pager", "-o", "json"]
        proc = runner(cmd)
    if proc.returncode != 0:
        err_text = (proc.stderr or "").lower()
        if "permission" in err_text or "adm" in err_text or "systemd-journal" in err_text or "hint:" in err_text:
            return [
                {
                    "event_type": "log_unreadable",
                    "severity": "info",
                    "component": "journal:permission",
                    "title": "journalctl sin permisos de lectura (añadir grupo systemd-journal)",
                    "details": {"reason": "journal_permission_denied"},
                }
            ], {"status": "unreadable"}
        return [], {"status": "error", "rc": proc.returncode}

    by_unit: dict[str, dict[str, Any]] = {}
    total_entries = 0
    last_cursor: Optional[str] = None
    for raw_line in (proc.stdout or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except Exception:
            continue
        if not isinstance(obj, dict):
            continue
        if obj.get("__CURSOR"):
            last_cursor = str(obj["__CURSOR"])
        msg = str(obj.get("MESSAGE") or "").strip()
        if not msg:
            continue
        unit = str(obj.get("_SYSTEMD_UNIT") or obj.get("SYSLOG_IDENTIFIER") or "system").removesuffix(".service")
        total_entries += 1
        bucket = by_unit.setdefault(unit, {"count": 0, "samples": [], "fps": defaultdict(int)})
        bucket["count"] += 1
        bucket["fps"][fingerprint_line(msg)] += 1
        if len(bucket["samples"]) < MAX_SAMPLES_PER_FINGERPRINT:
            safe = redact_log_text(msg)[:MAX_SAMPLE_CHARS]
            if safe not in bucket["samples"]:
                bucket["samples"].append(safe)

    if state is not None and last_cursor:
        state["journal_cursor"] = last_cursor

    findings: list[dict[str, Any]] = []
    for unit, info in sorted(by_unit.items()):
        findings.append(
            {
                "event_type": "journal_errors",
                "severity": "error",
                "component": f"journal:{unit}",
                "title": f"Errores en journald para {unit} (×{info['count']})",
                "details": {
                    "unit": unit,
                    "count": info["count"],
                    "samples": info["samples"],
                },
            }
        )

    return findings, {
        "status": "ok",
        "total_entries": total_entries,
        "units_with_errors": sorted(by_unit.keys()),
    }


def check_oom_kills(
    *,
    since: str = "30 min ago",
    runner: Callable[[list[str]], subprocess.CompletedProcess[str]] = _default_run_cmd,
    which_fn: Callable[[str], Optional[str]] = shutil.which,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """5. Detecta eventos OOM killer del kernel en journald."""
    if which_fn("journalctl") is None:
        return [], {"status": "unavailable", "oom_count": 0}

    cmd = [
        "journalctl",
        "-k",
        "--grep",
        r"oom-kill|Out of memory|Killed process",
        "--since",
        since,
        "--no-pager",
        "-o",
        "cat",
    ]
    proc = runner(cmd)
    lines = [
        redact_log_text(ln.strip())[:MAX_SAMPLE_CHARS]
        for ln in (proc.stdout or "").splitlines()
        if ln.strip() and not ln.strip().startswith("-- ")
    ]
    if proc.returncode != 0 and not lines:
        err_text = (proc.stderr or "").lower()
        if "permission" in err_text or "systemd-journal" in err_text or "adm" in err_text:
            return [], {"status": "unreadable", "oom_count": 0}
        # journalctl -k --grep devuelve rc=1 cuando simplemente no hay entradas coincidentes
        return [], {"status": "ok", "oom_count": 0}

    findings: list[dict[str, Any]] = []
    if lines:
        findings.append(
            {
                "event_type": "oom_kill_detected",
                "severity": "critical_p0",
                "component": "kernel:oom",
                "title": f"OOM Killer detectado en el kernel (×{len(lines)})",
                "details": {"count": len(lines), "samples": lines[:MAX_SAMPLES_PER_FINGERPRINT]},
            }
        )
    return findings, {"status": "ok", "oom_count": len(lines), "samples": lines[:3]}


def _parse_meminfo(meminfo_path: Path) -> dict[str, int]:
    values_kb: dict[str, int] = {}
    for line in meminfo_path.read_text(encoding="utf-8", errors="replace").splitlines():
        if ":" not in line:
            continue
        key, rest = line.split(":", 1)
        parts = rest.strip().split()
        if parts and parts[0].isdigit():
            values_kb[key.strip()] = int(parts[0])
    return values_kb


def check_system_resources(
    *,
    meminfo_path: Path = Path("/proc/meminfo"),
    loadavg_path: Path = Path("/proc/loadavg"),
    disk_path: str | Path = "/",
    cpu_count: Optional[int] = None,
    statvfs_fn: Optional[Callable[[str | Path], Any]] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """6. Vigila RAM disponible, uso de swap, carga media (load5) e inodos del sistema de ficheros."""
    findings: list[dict[str, Any]] = []
    meta: dict[str, Any] = {}

    if meminfo_path.is_file():
        mem = _parse_meminfo(meminfo_path)
        mem_total = mem.get("MemTotal", 0)
        mem_avail = mem.get("MemAvailable", mem.get("MemFree", 0))
        swap_total = mem.get("SwapTotal", 0)
        swap_free = mem.get("SwapFree", swap_total)

        if mem_total > 0:
            avail_pct = round((mem_avail / mem_total) * 100.0, 2)
            meta["mem_available_pct"] = avail_pct
            meta["mem_available_mb"] = round(mem_avail / 1024.0, 1)
            if avail_pct < 10.0:
                sev = "critical_p0" if avail_pct < 5.0 else "warn"
                findings.append(
                    {
                        "event_type": "memory_pressure",
                        "severity": sev,
                        "component": "sys:memory",
                        "title": f"Memoria RAM libre baja: {avail_pct}% disponible ({meta['mem_available_mb']} MB)",
                        "details": {"mem_available_pct": avail_pct, "mem_available_mb": meta["mem_available_mb"]},
                    }
                )

        if swap_total > 0:
            swap_used_pct = round(((swap_total - swap_free) / swap_total) * 100.0, 2)
            meta["swap_used_pct"] = swap_used_pct
            if swap_used_pct > 50.0:
                findings.append(
                    {
                        "event_type": "swap_pressure",
                        "severity": "warn",
                        "component": "sys:swap",
                        "title": f"Uso elevado de swap: {swap_used_pct}%",
                        "details": {"swap_used_pct": swap_used_pct},
                    }
                )

    if loadavg_path.is_file():
        parts = loadavg_path.read_text(encoding="utf-8", errors="replace").strip().split()
        if len(parts) >= 3:
            load1 = float(parts[0])
            load5 = float(parts[1])
            load15 = float(parts[2])
            cpus = int(cpu_count or os.cpu_count() or 4)
            threshold = max(4.0, cpus * 1.5)
            meta["loadavg"] = {"1m": load1, "5m": load5, "15m": load15, "cpus": cpus, "threshold": threshold}
            if load5 > threshold:
                findings.append(
                    {
                        "event_type": "load_high",
                        "severity": "warn",
                        "component": "sys:load",
                        "title": f"Carga CPU alta (load5={load5:.2f}, umbral={threshold:.1f})",
                        "details": meta["loadavg"],
                    }
                )

    vfs_caller = statvfs_fn or os.statvfs
    try:
        stv = vfs_caller(str(disk_path))
        total_inodes = int(getattr(stv, "f_files", 0) or 0)
        free_inodes = int(getattr(stv, "f_ffree", 0) or 0)
        if total_inodes > 0:
            inodes_used_pct = round(((total_inodes - free_inodes) / total_inodes) * 100.0, 2)
            meta["inodes_used_pct"] = inodes_used_pct
            if inodes_used_pct > 90.0:
                findings.append(
                    {
                        "event_type": "inode_pressure",
                        "severity": "error",
                        "component": "sys:inodes",
                        "title": f"Inodos casi agotados en {disk_path}: {inodes_used_pct}%",
                        "details": {"inodes_used_pct": inodes_used_pct, "path": str(disk_path)},
                    }
                )
    except Exception:
        pass

    return findings, meta


def check_mysql_health(
    conn: Any,
    *,
    prev_aborted: Optional[int] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """7. Comprueba saturación de conexiones MySQL (>80%) y picos de Aborted_connects."""
    if conn is None:
        return [], {"status": "unavailable"}

    status_map: dict[str, int] = {}
    max_connections = 0
    with conn.cursor() as cur:
        cur.execute(
            "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected', 'Threads_running', 'Max_used_connections', 'Aborted_connects')"
        )
        for name, val in cur.fetchall() or []:
            try:
                status_map[str(name)] = int(val)
            except Exception:
                pass
        cur.execute("SHOW GLOBAL VARIABLES WHERE Variable_name = 'max_connections'")
        row = cur.fetchone()
        if row and len(row) >= 2:
            try:
                max_connections = int(row[1])
            except Exception:
                max_connections = 0

    threads_conn = status_map.get("Threads_connected", 0)
    aborted = status_map.get("Aborted_connects", 0)
    conn_pct = round((threads_conn / max_connections) * 100.0, 2) if max_connections > 0 else 0.0

    findings: list[dict[str, Any]] = []
    if max_connections > 0 and conn_pct > 80.0:
        findings.append(
            {
                "event_type": "mysql_connections_high",
                "severity": "error" if conn_pct >= 90.0 else "warn",
                "component": "mysql:connections",
                "title": f"Conexiones MySQL al {conn_pct}% ({threads_conn}/{max_connections})",
                "details": {
                    "threads_connected": threads_conn,
                    "max_connections": max_connections,
                    "usage_pct": conn_pct,
                },
            }
        )

    aborted_delta = None
    if prev_aborted is not None and aborted >= prev_aborted:
        aborted_delta = aborted - prev_aborted
        if aborted_delta > 20:
            findings.append(
                {
                    "event_type": "mysql_aborted_spike",
                    "severity": "warn",
                    "component": "mysql:aborted",
                    "title": f"Pico de conexiones abortadas en MySQL (+{aborted_delta})",
                    "details": {"aborted_delta": aborted_delta, "aborted_total": aborted},
                }
            )

    meta = {
        "threads_connected": threads_conn,
        "threads_running": status_map.get("Threads_running", 0),
        "max_used_connections": status_map.get("Max_used_connections", 0),
        "max_connections": max_connections,
        "usage_pct": conn_pct,
        "aborted_connects": aborted,
        "aborted_delta": aborted_delta,
    }
    return findings, meta


def check_route_smoke(
    *,
    base_url: Optional[str] = None,
    routes: tuple[str, ...] = DEFAULT_SMOKE_ROUTES,
    get_fn: Optional[Callable[..., Any]] = None,
    timeout_sec: float = 10.0,
    slow_ms: float = 3000.0,
    expected_statuses: Optional[dict[str, set[int]]] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """8. Comprueba respuestas 2xx/3xx (fallando en >=400) y latencia (<3s) reutilizando requests.Session."""
    root = (base_url or os.getenv("LOCAL_BASE_URL", "http://127.0.0.1:3000")).rstrip("/")
    session = None if get_fn is not None else requests.Session()
    getter = get_fn or session.get
    results: dict[str, dict[str, Any]] = {}
    failed_routes: list[tuple[str, str]] = []
    slow_routes: list[tuple[str, float]] = []

    try:
        for route in routes:
            url = f"{root}{route}"
            started = time.monotonic()
            try:
                resp = getter(url, timeout=timeout_sec, allow_redirects=True)
                elapsed_ms = round((time.monotonic() - started) * 1000.0, 1)
                code = int(getattr(resp, "status_code", 0))
                results[route] = {"status": code, "ms": elapsed_ms}
                allowed = (expected_statuses or {}).get(route)
                if allowed is not None:
                    is_bad = code not in allowed
                else:
                    is_bad = code >= 400 or code == 0
                if is_bad:
                    failed_routes.append((route, f"http_{code}"))
                elif elapsed_ms > slow_ms:
                    slow_routes.append((route, elapsed_ms))
            except Exception as exc:
                elapsed_ms = round((time.monotonic() - started) * 1000.0, 1)
                err = redact_log_text(type(exc).__name__)
                results[route] = {"status": "error", "error": err, "ms": elapsed_ms}
                failed_routes.append((route, err))
    finally:
        if session is not None:
            try:
                session.close()
            except Exception:
                pass

    findings: list[dict[str, Any]] = []
    if failed_routes and len(failed_routes) == len(routes):
        findings.append(
            {
                "event_type": "route_smoke_failed",
                "severity": "critical_p0",
                "component": "routes:all_down",
                "title": f"Todas las rutas críticas ({len(routes)}) fallan en {root}",
                "details": {"failed": [{"route": r, "reason": why} for r, why in failed_routes]},
            }
        )
    else:
        for route, why in failed_routes:
            findings.append(
                {
                    "event_type": "route_smoke_failed",
                    "severity": "error",
                    "component": f"route:{route}",
                    "title": f"Error en ruta {route} ({why})",
                    "details": {"route": route, "reason": why},
                }
            )

    for route, ms in slow_routes:
        findings.append(
            {
                "event_type": "route_slow",
                "severity": "warn",
                "component": f"route_slow:{route}",
                "title": f"Ruta lenta {route} ({ms:.0f} ms > {slow_ms:.0f} ms)",
                "details": {"route": route, "ms": ms, "threshold_ms": slow_ms},
            }
        )

    return findings, {"base_url": root, "routes": results, "failed_count": len(failed_routes), "slow_count": len(slow_routes)}


class ErrorSentinelAgent(BaseAgentRunner):
    """Vigía de errores de runtime, logs, kernel OOM, recursos, MySQL y smoke de rutas."""

    agent_key = "error_sentinel"
    lock_ttl_seconds = 300
    default_max_runs_per_day = 80

    def _collect_pending_events(self, conn: Any) -> set[tuple[str, str]]:
        pending: set[tuple[str, str]] = set()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT event_type, details_json
                    FROM agent_events
                    WHERE agent_key = %s
                      AND requires_human_review = 1
                      AND review_status = 'pending'
                    """,
                    (self.agent_key,),
                )
                rows = cur.fetchall() or []
            for ev_type, raw_det in rows:
                comp = None
                if raw_det:
                    try:
                        det = json.loads(raw_det) if isinstance(raw_det, str) else dict(raw_det)
                        comp = det.get("component") or det.get("target") or det.get("source")
                    except Exception:
                        comp = None
                if comp:
                    pending.add((str(ev_type), str(comp)))
        except Exception:
            pass
        return pending

    def execute(self, context: AgentContext) -> AgentRunResult:
        state_path = Path(str(context.config.get("state_path"))) if context.config.get("state_path") else None
        state = load_sentinel_state(state_path)
        prev_aborted = state.get("mysql_aborted_connects")
        prev_aborted_int = int(prev_aborted) if isinstance(prev_aborted, int) else None

        all_findings: list[dict[str, Any]] = []
        check_metrics: dict[str, Any] = {}
        succeeded_checks: set[str] = set()
        failed_checks = 0

        check_calls: list[tuple[str, Callable[[], tuple[list[dict[str, Any]], dict[str, Any]]]]] = [
            ("app_logs", lambda: check_app_logs(state=state)),
            ("nginx_error", lambda: check_nginx_error_log(state=state)),
            ("nginx_5xx", lambda: check_nginx_5xx_rate(state=state)),
            ("journal", lambda: check_journal_errors(since="35 min ago", state=state)),
            ("oom", lambda: check_oom_kills(since="35 min ago")),
            ("resources", lambda: check_system_resources()),
            ("mysql", lambda: check_mysql_health(context.conn, prev_aborted=prev_aborted_int)),
            ("route_smoke", lambda: check_route_smoke()),
        ]
        checks_total = len(check_calls)

        for name, fn in check_calls:
            try:
                found, meta = fn()
                all_findings.extend(found)
                check_metrics[name] = meta
                succeeded_checks.add(name)
            except Exception as exc:
                failed_checks += 1
                safe_err = redact_log_text(str(exc))[:140]
                check_metrics[name] = {"error": safe_err}
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "sentinel_check_error",
                    f"Error en comprobación {name}: {safe_err}",
                    details={"component": f"check:{name}"},
                    run_id=context.run_id,
                    requires_human_review=True,
                    telegram_delivery="queued_window",
                )

        if "mysql" in succeeded_checks and isinstance(check_metrics.get("mysql"), dict):
            cur_aborted = check_metrics["mysql"].get("aborted_connects")
            if isinstance(cur_aborted, int):
                state["mysql_aborted_connects"] = cur_aborted

        try:
            save_sentinel_state(state, state_path)
        except Exception:
            pass

        active_pairs: set[tuple[str, str]] = set()
        for f in all_findings:
            ev_type = str(f["event_type"])
            comp = str(f["component"])
            sev = str(f["severity"])
            active_pairs.add((ev_type, comp))
            det = dict(f.get("details") or {})
            det["component"] = comp
            record_agent_event(
                context.conn,
                self.agent_key,
                sev,
                ev_type,
                redact_log_text(str(f["title"]))[:240],
                details=det,
                run_id=context.run_id,
                requires_human_review=True,
                telegram_delivery="immediate" if sev == "critical_p0" else "queued_window",
            )

        # Auto-resolución de eventos ya sanados (excepto OOM que requiere revisión humana explícita)
        # R3-M08-018: app_error_spike requiere N=4 corridas limpias consecutivas para evitar flapping
        spike_clean_raw = state.get("app_error_spike_clean_runs")
        spike_clean_map: dict[str, int] = dict(spike_clean_raw) if isinstance(spike_clean_raw, dict) else {}

        allowed_resolve_types: set[str] = set()
        for chk_name in succeeded_checks:
            allowed_resolve_types.update(MANAGED_EVENT_TYPES.get(chk_name, ()))
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=("sentinel_check_error",),
                target_name=f"check:{chk_name}",
            )

        pending_pairs = self._collect_pending_events(context.conn)
        for ev_type, comp in pending_pairs:
            if ev_type in NON_AUTO_RESOLVE_EVENT_TYPES:
                continue
            if ev_type not in allowed_resolve_types:
                continue
            if (ev_type, comp) in active_pairs:
                if ev_type == "app_error_spike":
                    spike_clean_map.pop(comp, None)
                continue
            if ev_type == "app_error_spike":
                clean_cnt = int(spike_clean_map.get(comp, 0)) + 1
                if clean_cnt < APP_ERROR_SPIKE_CLEAN_RUNS_TO_RESOLVE:
                    spike_clean_map[comp] = clean_cnt
                    continue
                spike_clean_map.pop(comp, None)
            resolve_pending_agent_events(
                context.conn,
                agent_key=self.agent_key,
                event_types=(ev_type,),
                target_name=comp,
            )

        state["app_error_spike_clean_runs"] = spike_clean_map
        try:
            save_sentinel_state(state, state_path)
        except Exception:
            pass

        has_severe = any(f["severity"] in ("error", "critical_p0") for f in all_findings) or failed_checks > 0
        return AgentRunResult(
            status="partial" if has_severe else "success",
            items_processed=checks_total,
            items_succeeded=checks_total - failed_checks,
            items_failed=failed_checks,
            metrics={
                "findings_count": len(all_findings),
                "checks": check_metrics,
            },
        )
