"""Mantenimiento Híbrido para watchdog_maintainer: Modo B (sandbox backend/scrapers/*) y Modo A (Post-Mortem + PR)."""

from __future__ import annotations

import ast
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional
from zoneinfo import ZoneInfo

import httpx
from pydantic import BaseModel, Field

from agents.db import record_agent_event
from agents.llm_router import (
    PROFILE_EDITORIAL_AND_FORENSICS,
    FreeLLMRouter,
    sanitize_pii_for_llm,
    wrap_untrusted_input,
)
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir
from logic.scraper_http import safe_http_get


BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
MADRID_TZ = ZoneInfo("Europe/Madrid")
MAX_AUTOFIX_PER_COMPONENT_PER_DAY = 2

SCRAPER_SOURCE_MAP: dict[str, tuple[str, str, str]] = {
    "JobFluent": ("scrapers/jobfluent.py", "get_jobfluent_jobs", "https://www.jobfluent.com/jobs-spain"),
    "RemoteOK": ("scrapers/remoteok.py", "get_remoteok_jobs", "https://remoteok.com/api"),
    "WeWorkRemotely": ("scrapers/wwr.py", "get_wwr_jobs", "https://weworkremotely.com/categories/remote-programming-jobs.rss"),
    "Remotive": ("scrapers/remotive.py", "get_remotive_jobs", "https://remotive.com/api/remote-jobs?category=software-dev"),
    "Himalayas": ("scrapers/himalayas.py", "get_himalayas_jobs", "https://himalayas.app/jobs/api?limit=50"),
    "Python.org": ("scrapers/pythonorg.py", "get_pythonorg_jobs", "https://www.python.org/jobs/feed/rss/"),
    "Stratos": ("scraper_infoempleo.py", "scrape_stratos", "https://www.stratos-ad.com/trabajo"),
}


class ScraperPatchPayload(BaseModel):
    diagnosis: str = Field(min_length=10, max_length=500)
    patched_code: str = Field(min_length=50, max_length=25000)


class ForensicDiagnosisPayload(BaseModel):
    symptom: str = Field(min_length=8, max_length=400)
    root_cause: str = Field(min_length=10, max_length=700)
    proposed_fix: str = Field(min_length=10, max_length=700)
    prevention_test: str = Field(min_length=10, max_length=400)


def prune_forensics_artifacts(max_age_days: int = 14) -> int:
    """Purga borradores y candidatos antiguos en runtime/forensics para liberar disco (M08-032)."""
    fdir = _forensics_dir()
    if not fdir.is_dir():
        return 0
    cutoff = time.time() - max(1, int(max_age_days)) * 86400
    removed = 0
    for item in fdir.iterdir():
        try:
            if item.is_file() and item.stat().st_mtime < cutoff:
                item.unlink()
                removed += 1
        except OSError:
            continue
    return removed


def _forensics_dir() -> Path:
    d = Path(get_runtime_dir("forensics"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def _is_safe_scraper_relpath(rel_path: str) -> bool:
    norm = rel_path.strip().lstrip("/").replace("\\", "/")
    if ".." in norm or not norm.endswith(".py"):
        return False
    return norm in {spec[0] for spec in SCRAPER_SOURCE_MAP.values()}


_ALLOWED_EXACT_IMPORTS = frozenset({
    "json",
    "re",
    "datetime",
    "time",
    "html",
    "math",
    "typing",
    "urllib.parse",
    "bs4",
    "defusedxml.ElementTree",
})

_ALLOWED_FROM_MODULES = frozenset({
    "json",
    "re",
    "datetime",
    "time",
    "html",
    "math",
    "typing",
    "urllib.parse",
    "bs4",
    "defusedxml.ElementTree",
    "logic.ssrf",
    "logic.scraper_http",
    "logic.tdm",
    "logic.salary_parser",
    "logic.privacy",
})

_ALLOWED_SUBMODULE_FROM: dict[str, frozenset[str]] = {
    "urllib": frozenset({"parse"}),
    "defusedxml": frozenset({"ElementTree"}),
    "logic": frozenset({"ssrf", "scraper_http", "tdm", "salary_parser", "privacy"}),
}

_FORBIDDEN_AST_NAMES = frozenset({
    "eval",
    "exec",
    "compile",
    "__import__",
    "open",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "dir",
    "breakpoint",
    "input",
    "type",
    "object",
    "memoryview",
    "staticmethod",
    "classmethod",
    "property",
    "super",
    "help",
    "exit",
    "quit",
    "license",
    "credits",
    "copyright",
    "__builtins__",
})

_FORBIDDEN_AST_ATTRS = frozenset({
    "gi_frame",
    "gi_code",
    "cr_frame",
    "cr_code",
    "ag_frame",
    "f_globals",
    "f_locals",
    "f_builtins",
    "f_back",
    "func_globals",
    "func_code",
    "system",
    "popen",
    "spawn",
    "execv",
    "execve",
    "fork",
})


def _validate_patched_python(code: str, fn_name: str, *, original_code: Optional[str] = None) -> tuple[bool, str]:
    """SEC-2026-054: Valida sintaxis AST mediante lista blanca estricta de imports, bloqueo de escapes e invariante TDM."""
    if not isinstance(code, str) or len(code) > 25000:
        return False, "Parche vacío o supera 25000 caracteres"
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return False, f"SyntaxError: {exc}"

    fn_names = {node.name for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)}
    if fn_name not in fn_names:
        return False, f"Falta la función esperada '{fn_name}'"

    called_names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name):
                called_names.add(node.func.id)
            elif isinstance(node.func, ast.Attribute):
                called_names.add(node.func.attr)
        if isinstance(node, ast.AsyncFunctionDef):
            return False, f"Definición async no permitida en scraper sandbox: {node.name}"
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in _ALLOWED_EXACT_IMPORTS:
                    return False, f"Import prohibido en scraper sandbox: {alias.name}"
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if node.level != 0 or not mod:
                return False, f"ImportFrom relativo no permitido en scraper sandbox: {mod}"
            if any(a.name == "*" for a in node.names):
                return False, f"ImportFrom con comodín '*' prohibido: {mod}"
            if mod in _ALLOWED_FROM_MODULES:
                continue
            allowed_sub = _ALLOWED_SUBMODULE_FROM.get(mod)
            if allowed_sub and all(a.name in allowed_sub for a in node.names):
                continue
            return False, f"ImportFrom prohibido en scraper sandbox: {mod}"
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__") or node.attr in _FORBIDDEN_AST_ATTRS:
                return False, f"Atributo dunder/introspección prohibido en scraper sandbox: {node.attr}"
        elif isinstance(node, ast.Name):
            if node.id.startswith("__") or node.id in _FORBIDDEN_AST_NAMES:
                return False, f"Llamada o identificador peligroso prohibido: {node.id}"

    # R3-M08-024: Exigir invariante TDM/SSRF si el código original la usaba
    if original_code:
        for guard_fn in ("is_scraping_allowed", "safe_http_get"):
            if f"{guard_fn}(" in original_code and guard_fn not in called_names:
                return False, f"El parche elimina la guarda obligatoria '{guard_fn}'"

    return True, "ok"


def _build_clean_sandbox_env(tmp_dir: str, tmp_backend: Path) -> dict[str, str]:
    """Entorno de subproceso limpio sin credenciales, tokens ni variables de servidor."""
    runtime_tmp = Path(tmp_dir) / "runtime"
    runtime_tmp.mkdir(parents=True, exist_ok=True)
    return {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "PYTHONPATH": str(tmp_backend),
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "HOME": tmp_dir,
        "TMPDIR": tmp_dir,
        "PORTAL_RUNTIME_DIR": str(runtime_tmp),
        "PYTHONDONTWRITEBYTECODE": "1",
        "SCRAPER_DRY_RUN": "1",
    }


def _build_sandbox_cmd(
    cmd: list[str],
    tmp_dir: str,
    tmp_backend: Path,
    py_bin: str,
    allow_network: bool,
) -> tuple[list[str], str]:
    """Envuelve el comando en bubblewrap (bwrap) cuando está disponible en el sistema."""
    bwrap_bin = shutil.which("bwrap")
    if not bwrap_bin:
        require_bwrap = (
            os.getenv("REQUIRE_BWRAP_SANDBOX", "").lower() == "true"
            or Path("/etc/proyecto_empleo/agents_db.env").exists()
        )
        if require_bwrap:
            raise RuntimeError("Sandbox bubblewrap (bwrap) requerido en producción pero no encontrado")
        return cmd, str(tmp_backend)

    wrapped: list[str] = [
        bwrap_bin,
        "--die-with-parent",
        "--new-session",
        "--unshare-pid",
        "--unshare-ipc",
        "--unshare-uts",
    ]
    if not allow_network:
        wrapped.append("--unshare-net")

    for sys_ro in ("/usr", "/lib", "/lib64", "/bin", "/sbin", "/etc/ssl", "/etc/ca-certificates", "/etc/alternatives"):
        if os.path.exists(sys_ro):
            wrapped.extend(["--ro-bind", sys_ro, sys_ro])
    if allow_network and os.path.exists("/etc/resolv.conf"):
        wrapped.extend(["--ro-bind", "/etc/resolv.conf", "/etc/resolv.conf"])

    venv_dir = BACKEND_DIR / "venv"
    if venv_dir.is_dir():
        wrapped.extend(["--ro-bind", str(venv_dir), str(venv_dir)])
    py_prefix = str(Path(py_bin).resolve().parent.parent)
    if os.path.isdir(py_prefix) and not py_prefix.startswith(("/usr", str(venv_dir))):
        wrapped.extend(["--ro-bind", py_prefix, py_prefix])

    wrapped.extend([
        "--proc", "/proc",
        "--dev", "/dev",
        "--tmpfs", "/tmp",
        "--bind", tmp_dir, tmp_dir,
        "--ro-bind", str(tmp_backend), str(tmp_backend),
        "--chdir", str(tmp_backend if allow_network else tmp_dir),
    ])
    wrapped.extend(cmd)
    return wrapped, str(tmp_backend)


def _consume_autofix_budget(conn: Any, component: str) -> bool:
    """Limita estrictamente a 2 intentos de diagnóstico/reparación por componente y día."""
    if conn is None:
        return True
    today = datetime.now(MADRID_TZ).date().isoformat()
    safe_comp = re.sub(r"[^a-zA-Z0-9_.-]", "_", component.lower())[:50]
    scope_key = f"autofix:{safe_comp}"[:80]
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT IGNORE INTO agent_daily_budgets (
                budget_date, scope_key, max_runs, used_runs, max_requests, used_requests
            ) VALUES (%s, %s, %s, 0, %s, 0)
            """,
            (today, scope_key, MAX_AUTOFIX_PER_COMPONENT_PER_DAY, MAX_AUTOFIX_PER_COMPONENT_PER_DAY),
        )
        cur.execute(
            "SELECT max_runs, used_runs FROM agent_daily_budgets WHERE budget_date = %s AND scope_key = %s LIMIT 1",
            (today, scope_key),
        )
        row = cur.fetchone()
        if not row:
            return True
        max_r, used_r = int(row[0] or 0), int(row[1] or 0)
        if max_r > 0 and used_r >= max_r:
            return False
        cur.execute(
            """
            UPDATE agent_daily_budgets
            SET used_runs = used_runs + 1,
                used_requests = used_requests + 1
            WHERE budget_date = %s AND scope_key = %s
            """,
            (today, scope_key),
        )
    return True


MONITORED_SCRAPER_SOURCES: tuple[str, ...] = tuple(SCRAPER_SOURCE_MAP.keys()) + ("Stratos", "Tecnoempleo")


def detect_failing_scrapers(conn: Any) -> list[tuple[str, str]]:
    """Detecta scrapers con 0 ofertas o error en las 2 últimas ejecuciones consecutivas de scout."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT metrics_json
            FROM agent_runs
            WHERE agent_key = 'scout' AND status IN ('success', 'partial', 'error')
            ORDER BY id DESC
            LIMIT 2
            """
        )
        rows = cur.fetchall()

    if len(rows) < 2:
        return []

    parsed_runs: list[dict[str, Any]] = []
    for (raw_m,) in rows:
        if not raw_m:
            return []
        try:
            parsed_runs.append(json.loads(raw_m) if isinstance(raw_m, str) else dict(raw_m))
        except Exception:
            return []

    failing: list[tuple[str, str]] = []
    for source_name in MONITORED_SCRAPER_SOURCES:
        bad_streak = True
        last_reason = "0_items_2x"
        for m in parsed_runs:
            failed_map = m.get("sources_failed") or {}
            counts_map = m.get("source_counts") or {}
            statuses_map = m.get("source_statuses") or {}
            raw_counts_map = m.get("source_raw_counts") or {}
            if source_name in failed_map:
                last_reason = str(failed_map[source_name])[:180]
            elif statuses_map.get(source_name) in ("ok_filtered_empty", "blocked_tdm"):
                bad_streak = False
                break
            elif int(raw_counts_map.get(source_name) or 0) > 0:
                bad_streak = False
                break
            elif source_name in counts_map and int(counts_map.get(source_name) or 0) == 0:
                last_reason = "0_items_returned"
            else:
                bad_streak = False
                break
        if bad_streak:
            failing.append((source_name, last_reason))
    return failing


def _capture_scraper_sample(sample_url: str) -> str:
    try:
        resp = safe_http_get(sample_url, timeout=(5, 10))
        return f"HTTP {resp.status_code}\n{resp.text[:4500]}"
    except Exception as exc:
        return f"Sample fetch failed: {redact_secrets(str(exc))[:300]}"


def run_sandbox_dryrun_and_tests(
    rel_path: str,
    fn_name: str,
    patched_code: str,
    *,
    original_code: Optional[str] = None,
) -> tuple[bool, str]:
    """Prueba el parche en directorio temporal aislado (sin BD) + pytest de contratos."""
    if not _is_safe_scraper_relpath(rel_path):
        return False, f"Ruta fuera de ámbito permitido: {rel_path}"

    valid_ast, ast_msg = _validate_patched_python(patched_code, fn_name, original_code=original_code)
    if not valid_ast:
        return False, ast_msg

    py_bin = str(BACKEND_DIR / "venv" / "bin" / "python3")
    if not os.path.exists(py_bin):
        py_bin = sys.executable

    with tempfile.TemporaryDirectory(prefix="portal_mode_b_") as tmp_dir:
        tmp_backend = Path(tmp_dir) / "backend"
        shutil.copytree(
            BACKEND_DIR,
            tmp_backend,
            ignore=shutil.ignore_patterns(
                "venv",
                ".venv",
                "__pycache__",
                ".pytest_cache",
                "*.pyc",
                "*.pyo",
                ".env",
                ".env.*",
                "*.bak",
                "*.bak.*",
                "*.log",
                "node_modules",
                "frontend",
                "docs",
                "backups",
                "logs",
                "*.sqlite3",
                "*.sql",
                ".git",
                ".next",
            ),
        )
        scripts_dir = REPO_ROOT / "scripts"
        if scripts_dir.is_dir():
            shutil.copytree(
                scripts_dir,
                Path(tmp_dir) / "scripts",
                ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".env", ".env.*", "*.bak", "*.bak.*"),
            )
        target_file = tmp_backend / rel_path
        target_file.write_text(patched_code, encoding="utf-8")

        mod_name = rel_path[:-3].replace("/", ".")
        dryrun_code = (
            "import json, sys; "
            f"import {mod_name} as m; "
            f"res = getattr(m, {fn_name!r})(); "
            "rep_fn = getattr(m, 'pop_last_remoteok_report', None); "
            "rep = rep_fn() if callable(rep_fn) else {}; "
            "valid = [j for j in (res or []) if isinstance(j, dict) and j.get('title') and j.get('url_source')] if isinstance(res, list) else []; "
            "healthy_empty = (isinstance(rep, dict) and rep.get('status') in ('ok_filtered_empty', 'blocked_tdm') and int(rep.get('raw_count') or 0) > 0) "
            "or (isinstance(res, dict) and res.get('status') in ('ok', 'ok_filtered_empty', 'blocked_tdm')); "
            "cnt = len(valid) if isinstance(res, list) else int((res or {}).get('count') or 0); "
            "print(json.dumps({'count': cnt, 'healthy_empty': bool(healthy_empty)})); "
            "sys.exit(0 if (cnt > 0 or healthy_empty) else 2)"
        )
        env = _build_clean_sandbox_env(tmp_dir, tmp_backend)

        try:
            dry_cmd, dry_cwd = _build_sandbox_cmd(
                [py_bin, "-c", dryrun_code],
                tmp_dir=tmp_dir,
                tmp_backend=tmp_backend,
                py_bin=py_bin,
                allow_network=True,
            )
            proc_dry = subprocess.run(
                dry_cmd,
                cwd=dry_cwd,
                env=env,
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
        except RuntimeError as sb_err:
            return False, str(sb_err)
        except subprocess.TimeoutExpired:
            return False, "Timeout en --dry-run aislado"

        if proc_dry.returncode != 0:
            err = (proc_dry.stderr or proc_dry.stdout or f"exit {proc_dry.returncode}")[-300:]
            return False, f"Dry-run sin ofertas válidas: {err}"

        try:
            pytest_cmd, _ = _build_sandbox_cmd(
                [
                    py_bin,
                    "-m",
                    "pytest",
                    "-o",
                    f"cache_dir={tmp_dir}/pytest_cache",
                    str(tmp_backend / "tests" / "test_phase1_infrastructure.py"),
                    str(tmp_backend / "tests" / "test_phase3_intelligence.py"),
                    str(tmp_backend / "tests" / "test_scrapers.py"),
                    "-q",
                ],
                tmp_dir=tmp_dir,
                tmp_backend=tmp_backend,
                py_bin=py_bin,
                allow_network=False,
            )
            proc_test = subprocess.run(
                pytest_cmd,
                cwd=str(Path(tmp_dir)),
                env=env,
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except RuntimeError as sb_err:
            return False, str(sb_err)
        except subprocess.TimeoutExpired:
            return False, "Timeout en pytest sandbox"

        if proc_test.returncode != 0:
            return False, f"Fallo pytest sandbox: {(proc_test.stdout + proc_test.stderr)[-300:]}"

        return True, proc_dry.stdout.strip()


def execute_mode_b_for_scraper(
    conn: Any,
    source_name: str,
    failure_reason: str,
    dry_run_only: bool = False,
) -> tuple[bool, dict[str, Any]]:
    """Ejecuta el ciclo completo de Modo B sobre un scraper de backend/scrapers/*."""
    if source_name == "Tecnoempleo":
        return False, {"reason": "scrapy_spider_use_mode_a"}
    spec = SCRAPER_SOURCE_MAP.get(source_name)
    if not spec:
        return False, {"reason": "unsupported_source"}

    rel_path, fn_name, sample_url = spec
    target_path = BACKEND_DIR / rel_path
    if not target_path.is_file():
        return False, {"reason": "missing_file", "rel_path": rel_path}

    original_code = target_path.read_text(encoding="utf-8")
    sample_payload = _capture_scraper_sample(sample_url)

    ts = datetime.now(MADRID_TZ).strftime("%Y%m%d_%H%M%S")
    forensics_file = _forensics_dir() / f"mode_b_{source_name.lower()}_{ts}.json"
    forensics_file.write_text(
        json.dumps(
            {
                "source": source_name,
                "rel_path": rel_path,
                "failure_reason": redact_secrets(failure_reason),
                "sample_preview": sanitize_pii_for_llm(sample_payload)[:2000],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    if dry_run_only:
        ok, dry_info = run_sandbox_dryrun_and_tests(rel_path, fn_name, original_code, original_code=original_code)
        return ok, {"mode": "dry_run_only", "forensics": str(forensics_file), "detail": dry_info}

    router = FreeLLMRouter(conn=conn, agent_key="watchdog_maintainer")
    prompt = (
        f"El scraper `{rel_path}` (función `{fn_name}`) falló 2 veces seguidas ({failure_reason}).\n"
        f"Reglas: (1) Devuelve el código Python completo corregido para `{rel_path}`; "
        "(2) Mantén `is_scraping_allowed` y `safe_http_get` (sin PII ni imports prohibidos); "
        "(3) Devuelve [] si TDM prohíbe raspar.\n\n"
        f"Código actual:\n{wrap_untrusted_input('scraper_code', original_code, 8000)}\n\n"
        f"Respuesta real capturada del endpoint:\n{wrap_untrusted_input('http_sample', sample_payload, 4000)}"
    )
    patch_obj, meta = router.generate_structured(
        profile=PROFILE_EDITORIAL_AND_FORENSICS,
        prompt=prompt,
        schema_model=ScraperPatchPayload,
        system_instruction="Eres un ingeniero SRE Python experto en scrapers resilientes. No agregues PII ni bypasses TDM/SSRF.",
    )
    if patch_obj is None:
        return False, {"reason": "no_llm_patch", "forensics": str(forensics_file)}

    ok, detail = run_sandbox_dryrun_and_tests(rel_path, fn_name, patch_obj.patched_code, original_code=original_code)
    if not ok:
        return False, {"reason": "sandbox_failed", "detail": detail, "forensics": str(forensics_file)}

    # SEC-2026-054: Nunca sobrescribir código en producción sin aprobación humana.
    # Guardar candidato en runtime/forensics y abrir propuesta revisable (PR autofix/* + alerta admin).
    candidate_path = _forensics_dir() / f"candidate_{Path(rel_path).name}_{ts}.py"
    candidate_path.write_text(patch_obj.patched_code, encoding="utf-8")
    patch_sha256 = hashlib.sha256(patch_obj.patched_code.encode("utf-8")).hexdigest()

    branch_name = f"autofix/mode-b-{source_name.lower()}-{datetime.now(MADRID_TZ).strftime('%Y%m%d%H%M')}"[:60]
    pr_url = _open_github_autofix_pr(
        branch_name=branch_name,
        pm_rel_path=f"backend/{rel_path}",
        pm_content=patch_obj.patched_code,
        title=f"[Mode B Candidate] {rel_path}: {patch_obj.diagnosis[:60]}",
        body=(
            f"Candidato validado en sandbox aislado para `backend/{rel_path}` (SHA-256: `{patch_sha256}`).\n\n"
            f"**Diagnóstico:** {sanitize_pii_for_llm(patch_obj.diagnosis)}\n\n"
            f"**Dry-run:** `{detail}`\n\n"
            "⚠️ Requiere revisión y merge manual antes de aplicarse en producción."
        ),
        conn=conn,
        component=source_name,
    )

    record_agent_event(
        conn,
        "watchdog_maintainer",
        "warn",
        "mode_b_proposal_ready",
        f"Modo B validó candidato para {rel_path} (requiere aprobación humana)",
        details={
            "source": source_name,
            "rel_path": rel_path,
            "candidate_path": str(candidate_path),
            "patch_sha256": patch_sha256,
            "pr_url": pr_url,
            "forensics_path": str(forensics_file),
            "provider": meta.provider,
            "model": meta.model,
            "dryrun_detail": detail,
        },
        requires_human_review=True,
        telegram_delivery="queued_window",
    )
    return True, {
        "mode": "mode_b_proposal_ready",
        "rel_path": rel_path,
        "candidate_path": str(candidate_path),
        "patch_sha256": patch_sha256,
        "pr_url": pr_url,
    }


def _log_autofix_pr_error(conn: Any, component: str, branch_name: str, reason: str) -> None:
    safe_reason = redact_secrets(reason or "")[:300]
    print(f"⚠️ [_open_github_autofix_pr] ({component} / {branch_name}): {safe_reason}", file=sys.stderr)
    if conn is not None:
        try:
            record_agent_event(
                conn,
                "watchdog_maintainer",
                "warn",
                "autofix_pr_failed",
                f"No se pudo abrir PR autofix para {component}: {safe_reason[:120]}",
                details={"component": component, "branch": branch_name, "reason": safe_reason},
                telegram_delivery="not_needed",
            )
        except Exception:
            pass


def _find_existing_open_pr(repo_slug: str, pat: str, branch_prefix: str, component: str) -> Optional[str]:
    """Busca PRs abiertas en GitHub para evitar duplicar PRs autofix del mismo componente (M08-032)."""
    if not pat or not repo_slug:
        return None
    try:
        resp = httpx.get(
            f"https://api.github.com/repos/{repo_slug}/pulls",
            params={"state": "open", "per_page": 30},
            headers={
                "Authorization": f"Bearer {pat}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        comp_slug = re.sub(r"[^a-z0-9_-]+", "-", (component or "").lower()).strip("-")
        for pr in resp.json() or []:
            head_ref = str(((pr.get("head") or {}).get("ref")) or "").lower()
            title_l = str(pr.get("title") or "").lower()
            if (branch_prefix and head_ref.startswith(branch_prefix.lower())) or (
                head_ref.startswith("autofix/") and comp_slug and (comp_slug in head_ref or comp_slug in title_l)
            ):
                html_url = str(pr.get("html_url") or "")
                if html_url:
                    return html_url
    except Exception:
        return None
    return None


def _open_github_autofix_pr(
    branch_name: str,
    pm_rel_path: str,
    pm_content: str,
    title: str,
    body: str,
    mutate: Optional[Callable[[Path], list[str]]] = None,
    *,
    conn: Any = None,
    component: str = "autofix",
) -> Optional[str]:
    """Crea una rama autofix/* en worktree temporal y abre PR usando extraheader en memoria sin credenciales en argv o disco."""
    prune_forensics_artifacts(14)
    pat = (os.getenv("GITHUB_AUTOFIX_PAT") or os.getenv("GITHUB_TOKEN") or "").strip()
    if not pat:
        _log_autofix_pr_error(conn, component, branch_name, "GITHUB_AUTOFIX_PAT/GITHUB_TOKEN no configurado")
        return None

    import base64

    repo_slug = (os.getenv("GITHUB_REPOSITORY") or "Raulmate7/Portal-Trabajo").strip()
    branch_prefix = "-".join(branch_name.split("-")[:3]) if branch_name.startswith("autofix/") else branch_name
    existing_pr = _find_existing_open_pr(repo_slug, pat, branch_prefix, component)
    if existing_pr:
        return existing_pr
    basic_token = base64.b64encode(f"x-access-token:{pat}".encode("utf-8")).decode("ascii")
    with tempfile.TemporaryDirectory(prefix="portal_mode_a_") as tmp_dir:
        tmp_repo = Path(tmp_dir) / "repo"
        git_env = {
            **os.environ,
            "GIT_TERMINAL_PROMPT": "0",
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic_token}",
        }
        clone_url = f"https://github.com/{repo_slug}.git"
        res_clone = subprocess.run(
            ["git", "clone", "--depth", "1", clone_url, str(tmp_repo)],
            env=git_env,
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        if res_clone.returncode != 0:
            _log_autofix_pr_error(conn, component, branch_name, f"git clone rc={res_clone.returncode}: {res_clone.stderr}")
            return None

        subprocess.run(["git", "checkout", "-b", branch_name], cwd=str(tmp_repo), env=git_env, check=False, capture_output=True)
        subprocess.run(["git", "config", "user.name", "Portal SRE Watchdog"], cwd=str(tmp_repo), env=git_env, check=False, capture_output=True)
        subprocess.run(["git", "config", "user.email", "sre-bot@portalempleoit.com"], cwd=str(tmp_repo), env=git_env, check=False, capture_output=True)

        if mutate is not None:
            changed_files = mutate(tmp_repo)
            if not changed_files:
                _log_autofix_pr_error(conn, component, branch_name, "mutate() no produjo ficheros modificados")
                return None
            files_to_add = [str(Path(f)) for f in changed_files]
            commit_msg = f"fix(autofix): {title[:60]}"
        else:
            pm_file = tmp_repo / pm_rel_path
            pm_file.parent.mkdir(parents=True, exist_ok=True)
            pm_file.write_text(pm_content, encoding="utf-8")
            files_to_add = [pm_rel_path]
            commit_msg = f"docs(autofix): {title[:60]}"

        subprocess.run(["git", "add", *files_to_add], cwd=str(tmp_repo), env=git_env, check=False, capture_output=True)
        res_commit = subprocess.run(
            ["git", "commit", "-m", commit_msg],
            cwd=str(tmp_repo),
            env=git_env,
            capture_output=True,
            text=True,
            check=False,
        )
        if res_commit.returncode != 0:
            _log_autofix_pr_error(conn, component, branch_name, f"git commit rc={res_commit.returncode}: {res_commit.stderr or res_commit.stdout}")
            return None

        res_push = subprocess.run(
            ["git", "push", "-u", "origin", branch_name],
            cwd=str(tmp_repo),
            env=git_env,
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        if res_push.returncode != 0:
            _log_autofix_pr_error(conn, component, branch_name, f"git push rc={res_push.returncode}: {res_push.stderr or res_push.stdout}")
            return None

    pr_title = title[:120] if title.startswith("[") else f"[AutoFix Mode A] {title[:90]}"
    try:
        pr_resp = httpx.post(
            f"https://api.github.com/repos/{repo_slug}/pulls",
            headers={
                "Authorization": f"Bearer {pat}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
            json={"title": pr_title, "head": branch_name, "base": "main", "body": body},
            timeout=20.0,
        )
        if pr_resp.status_code in (200, 201):
            return str(pr_resp.json().get("html_url") or "")
        _log_autofix_pr_error(conn, component, branch_name, f"GitHub PR API HTTP {pr_resp.status_code}: {pr_resp.text[:200]}")
    except Exception as exc:
        _log_autofix_pr_error(conn, component, branch_name, f"GitHub PR API exception: {exc}")
    return None


def execute_mode_a_postmortem(
    conn: Any,
    component: str,
    symptom: str,
    context_excerpt: str = "",
    dry_run_only: bool = False,
) -> dict[str, Any]:
    """Genera borrador de post-mortem en runtime y abre PR en GitHub cuando GITHUB_AUTOFIX_PAT existe."""
    now_madrid = datetime.now(MADRID_TZ)
    date_tag = now_madrid.strftime("%Y%m%d-%H%M")
    safe_comp = re.sub(r"[^a-zA-Z0-9_-]", "-", component.lower()).strip("-") or "sistema"
    branch_name = f"autofix/{date_tag}-{safe_comp}"[:60]

    router = FreeLLMRouter(conn=conn, agent_key="watchdog_maintainer")
    prompt = (
        f"Componente afectado: {component}\n"
        f"Síntoma: {symptom}\n"
        f"Contexto técnico:\n{wrap_untrusted_input('forensic_trace', context_excerpt, 3500)}\n\n"
        "Redacta un diagnóstico forense breve para post-mortem (causa raíz probable, fix seguro propuesto y test preventivo)."
    )
    diag, _meta = router.generate_structured(
        profile=PROFILE_EDITORIAL_AND_FORENSICS,
        prompt=prompt,
        schema_model=ForensicDiagnosisPayload,
        system_instruction="Eres un ingeniero SRE redactando un post-mortem técnico sin secretos ni PII.",
    )

    root_cause = diag.root_cause if diag else f"Incidencia persistente en `{component}`: {redact_secrets(symptom)[:300]}"
    proposed_fix = diag.proposed_fix if diag else "Revisar logs en `/var/log/portal_empleo/` y validar en rama `autofix/*`."
    prevention = diag.prevention_test if diag else "Añadir test de contrato en `backend/tests/`."

    pm_md = (
        "---\n"
        f"title: Post-Mortem {component} ({date_tag})\n"
        "tags: [postmortem, autofix, sre]\n"
        f"updated: {date_tag}\n"
        "status: borrador-autofix\n"
        "---\n\n"
        f"# Post-Mortem: Incidencia en `{component}`\n\n"
        f"- **Fecha / Hora:** {now_madrid.strftime('%Y-%m-%d %H:%M')} (Europe/Madrid)\n"
        f"- **Componente / Agente afectado:** `{component}`\n"
        "- **Severidad:** `P1`\n"
        f"- **Síntoma observable:** {sanitize_pii_for_llm(symptom)[:400]}\n"
        f"- **Causa raíz:** {sanitize_pii_for_llm(root_cause)}\n"
        f"- **Fix propuesto / aplicado:** {sanitize_pii_for_llm(proposed_fix)}\n"
        f"- **Prevención / Test recomendado:** {sanitize_pii_for_llm(prevention)}\n"
    )

    runtime_pm = _forensics_dir() / f"PM_{date_tag}_{safe_comp}.md"
    runtime_pm.write_text(pm_md, encoding="utf-8")

    pr_url = None
    if not dry_run_only:
        pm_repo_rel = f"docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/{date_tag}-{safe_comp}.md"
        pr_url = _open_github_autofix_pr(
            branch_name=branch_name,
            pm_rel_path=pm_repo_rel,
            pm_content=pm_md,
            title=f"{component}: {symptom[:60]}",
            body=f"Generado automáticamente por `watchdog_maintainer` (Modo A).\n\nPara revisar localmente:\n```bash\ngh pr checkout {branch_name}\n```\n\n{pm_md}",
            conn=conn,
            component=component,
        )

    record_agent_event(
        conn,
        "watchdog_maintainer",
        "warn",
        "mode_a_pr_opened" if pr_url else "mode_a_postmortem_ready",
        f"Modo A ({component}): {'PR abierta en GitHub' if pr_url else 'Borrador post-mortem listo para revisión'}",
        details={
            "component": component,
            "branch": branch_name,
            "pr_url": pr_url,
            "postmortem_path": str(runtime_pm),
            "dry_run_only": dry_run_only,
        },
        requires_human_review=True,
        telegram_delivery="queued_window",
    )
    return {"mode": "mode_a", "postmortem_path": str(runtime_pm), "pr_url": pr_url, "branch": branch_name}


def _has_pending_autofix_event(conn: Any, component: str) -> bool:
    """Evita reabrir o duplicar ciclos Modo B/A mientras exista una propuesta/PR pendiente en las últimas 24h."""
    if conn is None:
        return False
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT details_json
                FROM agent_events
                WHERE agent_key = 'watchdog_maintainer'
                  AND event_type IN ('mode_a_pr_opened', 'mode_a_postmortem_ready', 'mode_b_proposal_ready')
                  AND review_status = 'pending'
                  AND created_at >= NOW() - INTERVAL 24 HOUR
                ORDER BY id DESC
                LIMIT 20
                """
            )
            rows = cur.fetchall()
    except Exception:
        return False

    for (raw_det,) in rows:
        if not raw_det:
            continue
        try:
            det = json.loads(raw_det) if isinstance(raw_det, str) else dict(raw_det)
        except Exception:
            continue
        if det.get("source") == component or det.get("component") == component:
            return True
    return False


def run_maintenance_cycle(conn: Any, trigger_type: str = "schedule", source_filter: Optional[str] = None) -> dict[str, Any]:
    """Ejecuta auto-rollback, Modo B en scrapers rotos y Modo A en incidencias no-scraper."""
    dry_run_only = trigger_type == "autofix_dryrun"
    summary: dict[str, Any] = {"mode_b_fixed": [], "mode_b_rolled_back": [], "mode_a_created": []}

    failing_scrapers = detect_failing_scrapers(conn)
    if source_filter and source_filter in MONITORED_SCRAPER_SOURCES and not any(s == source_filter for s, _ in failing_scrapers):
        failing_scrapers.append((source_filter, f"simulated_check:{source_filter}"))

    for source_name, reason in failing_scrapers:
        if not dry_run_only and _has_pending_autofix_event(conn, source_name):
            continue

        if not _consume_autofix_budget(conn, source_name):
            continue

        ok, info = execute_mode_b_for_scraper(conn, source_name, reason, dry_run_only=dry_run_only)
        if ok:
            summary["mode_b_fixed"].append({"source": source_name, **info})
        else:
            summary["mode_a_created"].append(
                execute_mode_a_postmortem(
                    conn,
                    source_name,
                    f"Modo B no pudo validar parche ({info.get('reason')}): {reason}",
                    context_excerpt=json.dumps(info, ensure_ascii=False),
                    dry_run_only=dry_run_only,
                )
            )

    # Modo A para agentes no-scraper con error/paused persistente (excluyendo messenger)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT agent_key, status, consecutive_failures, COALESCE(last_error_message, '')
            FROM agent_registry
            WHERE agent_key != 'watchdog_maintainer'
              AND is_enabled = 1
              AND (status IN ('error', 'paused') OR consecutive_failures >= 2)
            """
        )
        broken_agents = cur.fetchall()

    for ag_key, st, fails, err_msg in broken_agents:
        if not dry_run_only and _has_pending_autofix_event(conn, str(ag_key)):
            continue
        if not _consume_autofix_budget(conn, str(ag_key)):
            continue
        summary["mode_a_created"].append(
            execute_mode_a_postmortem(
                conn,
                str(ag_key),
                f"Estado `{st}` con {fails} fallos consecutivos: {err_msg}",
                context_excerpt=err_msg,
                dry_run_only=dry_run_only,
            )
        )

    return summary
