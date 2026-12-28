"""Agente de Seguridad 2: Guardián de Código (OSV dependencias, PR Modo A PyPI, Bandit SAST y reglas Next.js)."""

from __future__ import annotations

import hashlib
import importlib.metadata
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from agents.base import AgentContext
from agents.db import record_agent_event
from agents.maintainer import _open_github_autofix_pr
from agents.seclegal.base_seclegal import REPO_DIR, CheckFn, SecLegalAgent
from agents.seclegal.findings import SEVERITY_RANK, Finding
from agents.seclegal.state import load_state, save_state


MADRID_TZ = ZoneInfo("Europe/Madrid")
OSV_CACHE_TTL_SEC = 7 * 86400
BANDIT_CACHE_TTL_SEC = 7 * 86400
MAX_PRS_PER_DAY = 2
PR_COOLDOWN_SEC = 7 * 86400


def parse_package_lock_deps(lock_data: dict[str, Any]) -> list[dict[str, Any]]:
    """Extrae dependencias npm (name, version, dev) de package-lock.json v2/v3."""
    packages = lock_data.get("packages") or {}
    if not isinstance(packages, dict):
        return []
    seen: set[tuple[str, str, bool]] = set()
    items: list[dict[str, Any]] = []
    for pkg_path, meta in packages.items():
        if not pkg_path or not isinstance(meta, dict):
            continue
        if "node_modules/" not in pkg_path:
            continue
        name = pkg_path.rsplit("node_modules/", 1)[-1].strip()
        version = str(meta.get("version") or "").strip()
        if not name or not version:
            continue
        is_dev = bool(meta.get("dev", False))
        key = (name, version, is_dev)
        if key not in seen:
            seen.add(key)
            items.append({"ecosystem": "npm", "name": name, "version": version, "dev": is_dev})
    return items


def map_osv_severity(vuln: dict[str, Any], is_dev: bool = False) -> str:
    """Mapea database_specific.severity de OSV a severidad interna; dev npm baja a low."""
    if is_dev:
        return "low"
    db_spec = vuln.get("database_specific") or {}
    raw = str(db_spec.get("severity") or "").strip().upper()
    mapping = {
        "CRITICAL": "critical",
        "HIGH": "high",
        "MODERATE": "medium",
        "MEDIUM": "medium",
        "LOW": "low",
    }
    if raw in mapping:
        return mapping[raw]
    for aff in vuln.get("affected") or []:
        eco = (aff.get("ecosystem_specific") or {})
        eraw = str(eco.get("severity") or "").strip().upper()
        if eraw in mapping:
            return mapping[eraw]
    return "medium"


def extract_osv_fixed_version(vuln: dict[str, Any], pkg_name: str, ecosystem: str) -> str | None:
    """Extrae la primera versión fixed compatible para el paquete y ecosistema dados."""
    for aff in vuln.get("affected") or []:
        pkg = aff.get("package") or {}
        if str(pkg.get("name") or "").lower() != pkg_name.lower():
            continue
        if str(pkg.get("ecosystem") or "").lower() != ecosystem.lower():
            continue
        for r in aff.get("ranges") or []:
            for ev in r.get("events") or []:
                if "fixed" in ev and ev["fixed"]:
                    return str(ev["fixed"]).strip()
    return None


def _major_version(ver: str) -> str | None:
    m = re.match(r"^v?(\d+)", str(ver or "").strip())
    return m.group(1) if m else None


def _same_major(v1: str, v2: str) -> bool:
    m1, m2 = _major_version(v1), _major_version(v2)
    return bool(m1 and m2 and m1 == m2)


def scan_nextjs_rules(frontend_dir: Path, public_env_allowlist: list[str] | None = None) -> list[Finding]:
    """Ejecuta reglas SAST regex acotadas sobre frontend/app, frontend/lib, frontend/components y frontend/middleware.ts."""
    allowlist = set(public_env_allowlist or [])
    targets: list[Path] = []
    for sub in ("app", "lib", "components"):
        base = frontend_dir / sub
        if base.is_dir():
            for p in base.rglob("*"):
                if p.is_file() and p.suffix in (".ts", ".tsx", ".js", ".jsx"):
                    parts = set(p.parts)
                    if not (parts & {"node_modules", ".next", "tests"}):
                        targets.append(p)
    mw = frontend_dir / "middleware.ts"
    if mw.is_file():
        targets.append(mw)

    findings: list[Finding] = []
    sql_interp_re = re.compile(r"\.query\(\s*`[^`]*\$\{")
    sql_safe_comment_re = re.compile(r"//\s*sql-safe:\s*\S")
    eval_re = re.compile(r"(?:(?<![.\w$])eval\s*\(|\b(?:window|globalThis|self)\.eval\s*\(|\bnew\s+Function\s*\()")
    pub_env_re = re.compile(r"\b(NEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE|TOKEN|PASSWORD)[A-Z0-9_]*)\b")

    for path in sorted(targets):
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        rel = str(path.relative_to(frontend_dir.parent)).replace("\\", "/")
        lines = text.splitlines()

        # (a) Rutas admin API sin verifyAdminSessionTokenAsync ni requireAdminSession (excluyendo /api/admin/auth que es el login)
        if "/app/api/admin/" in f"/{rel}" and path.name == "route.ts" and not rel.endswith("app/api/admin/auth/route.ts"):
            if "verifyAdminSessionTokenAsync" not in text and "requireAdminSession" not in text:
                findings.append(
                    Finding(
                        check_id="nextjs_admin_auth_missing",
                        target=rel,
                        severity="critical",
                        complexity="high",
                        title=f"Ruta admin API sin verifyAdminSessionTokenAsync: {rel}",
                        details={"file": rel},
                        remediation="Validar cookie admin_session con verifyAdminSessionTokenAsync antes de operar.",
                    )
                )

        for idx, line in enumerate(lines, start=1):
            # (b) dangerouslySetInnerHTML sin sanitizador, JSON-LD seguro o script CSP con nonce estático
            if "dangerouslySetInnerHTML" in line:
                window = "\n".join(lines[max(0, idx - 6) : min(len(lines), idx + 5)])
                tag_ctx = "\n".join(lines[max(0, idx - 4) : idx])
                last_open_tag = tag_ctx.rsplit("<", 1)[-1] if "<" in tag_ctx else ""
                is_static_nonce_script = (
                    last_open_tag.lstrip().startswith("script")
                    and ("nonce={nonce}" in last_open_tag or "CONSENT_MODE_INIT_SCRIPT" in window or "THEME_INITIALIZER_SCRIPT" in window)
                    and "${" not in (last_open_tag + "\n" + line)
                )
                if not is_static_nonce_script and not any(
                    tok in window for tok in ("sanitize", "DOMPurify", "JSON.stringify", "safeJsonLdString", "safeJsonLd")
                ):
                    findings.append(
                        Finding(
                            check_id="nextjs_dangerously_set_html",
                            target=f"{rel}:{idx}",
                            severity="medium",
                            complexity="medium",
                            title=f"Uso de dangerouslySetInnerHTML sin sanitización aparente en {rel}:{idx}",
                            details={"file": rel, "line": idx},
                            remediation="Sanitizar con DOMPurify.sanitize(...) o usar renderizado declarativo.",
                        )
                    )

            # (c) SQL template interpolation (omitir solo con anotación explícita `// sql-safe: <motivo>`)
            prev_line = lines[idx - 2] if idx >= 2 else ""
            if sql_interp_re.search(line) and not (
                sql_safe_comment_re.search(line) or sql_safe_comment_re.search(prev_line)
            ):
                findings.append(
                    Finding(
                        check_id="nextjs_sql_interpolation",
                        target=f"{rel}:{idx}",
                        severity="high",
                        complexity="high",
                        title=f"Interpolación directa en .query(`...${{...}}`) en {rel}:{idx}",
                        details={"file": rel, "line": idx},
                        remediation="Usar consultas parametrizadas ($1, $2) en pool.query.",
                    )
                )

            # (d) eval / new Function
            if eval_re.search(line):
                findings.append(
                    Finding(
                        check_id="nextjs_dynamic_eval",
                        target=f"{rel}:{idx}",
                        severity="high",
                        complexity="medium",
                        title=f"Llamada dinámica eval/Function detectada en {rel}:{idx}",
                        details={"file": rel, "line": idx},
                        remediation="Reemplazar ejecución dinámica por lógica estática.",
                    )
                )

            # (e) Variables NEXT_PUBLIC_* sensibles
            for m in pub_env_re.finditer(line):
                var_name = m.group(1)
                if var_name in allowlist:
                    continue
                findings.append(
                    Finding(
                        check_id="nextjs_public_secret_var",
                        target=f"{rel}:{idx}:{var_name}",
                        severity="high",
                        complexity="medium",
                        title=f"Variable pública potencialmente sensible ({var_name}) en {rel}:{idx}",
                        details={"file": rel, "line": idx, "var": var_name},
                        remediation="Mover variables secretas fuera del prefijo NEXT_PUBLIC_.",
                    )
                )

    return findings


class SecCodeguardAgent(SecLegalAgent):
    """Escáner nocturno de dependencias (OSV), PR Modo A PyPI trivial, Bandit y reglas Next.js."""

    agent_key = "sec_codeguard"
    domain = "security"
    lock_ttl_seconds = 900
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("osv_deps", self._check_osv_deps),
            ("bandit", self._check_bandit),
            ("nextjs_rules", self._check_nextjs_rules),
        ]

    def _collect_pypi_deps(self) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()
        req_path = REPO_DIR / "backend" / "requirements.txt"
        if req_path.is_file():
            for raw_line in req_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = raw_line.split("#", 1)[0].strip()
                m = re.match(r"^([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9_.*+-]+)", line)
                if m:
                    name, ver = m.group(1).strip(), m.group(2).strip()
                    if (name.lower(), ver) not in seen:
                        seen.add((name.lower(), ver))
                        items.append({"ecosystem": "PyPI", "name": name, "version": ver, "dev": False})

        for dist in importlib.metadata.distributions():
            name = str(dist.metadata.get("Name") or "").strip()
            ver = str(dist.version or "").strip()
            if name and ver and (name.lower(), ver) not in seen:
                seen.add((name.lower(), ver))
                items.append({"ecosystem": "PyPI", "name": name, "version": ver, "dev": False})
        return items

    def _check_osv_deps(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        deps: list[dict[str, Any]] = []
        lock_path = REPO_DIR / "frontend" / "package-lock.json"
        if lock_path.is_file():
            lock_data = json.loads(lock_path.read_text(encoding="utf-8"))
            deps.extend(parse_package_lock_deps(lock_data))
        deps.extend(self._collect_pypi_deps())
        if not deps:
            return [], {"osv_vuln"}

        cache = load_state("osv_vuln_cache", default={})
        now_ts = time.time()
        vuln_ids_needed: set[str] = set()
        matches_per_dep: list[tuple[dict[str, Any], list[str]]] = []

        with httpx.Client(timeout=20.0) as client:
            for i in range(0, len(deps), 500):
                chunk = deps[i : i + 500]
                queries = [
                    {"package": {"name": d["name"], "ecosystem": d["ecosystem"]}, "version": d["version"]}
                    for d in chunk
                ]
                resp = client.post("https://api.osv.dev/v1/querybatch", json={"queries": queries})
                resp.raise_for_status()
                results = resp.json().get("results") or []
                for dep, res in zip(chunk, results):
                    vids = [str(v["id"]) for v in (res.get("vulns") or []) if v.get("id")]
                    if vids:
                        matches_per_dep.append((dep, vids))
                        for vid in vids:
                            entry = cache.get(vid)
                            if not entry or (now_ts - float(entry.get("fetched_at", 0))) > OSV_CACHE_TTL_SEC:
                                vuln_ids_needed.add(vid)

            cache_dirty = False
            for vid in sorted(vuln_ids_needed):
                try:
                    v_resp = client.get(f"https://api.osv.dev/v1/vulns/{vid}")
                    if v_resp.status_code == 200:
                        cache[vid] = {"fetched_at": now_ts, "data": v_resp.json()}
                        cache_dirty = True
                except Exception:
                    continue
            if cache_dirty:
                save_state("osv_vuln_cache", cache)

        findings: list[Finding] = []
        pypi_candidates: list[dict[str, Any]] = []

        for dep, vids in matches_per_dep:
            eco_key = "npm" if dep["ecosystem"] == "npm" else "pypi"
            target = f"{eco_key}:{dep['name']}@{dep['version']}"
            best_sev = "info"
            fixed_versions: list[str] = []
            summaries: list[str] = []

            for vid in vids:
                vdata = (cache.get(vid) or {}).get("data") or {"id": vid}
                sev = map_osv_severity(vdata, is_dev=bool(dep.get("dev")))
                if SEVERITY_RANK[sev] > SEVERITY_RANK[best_sev]:
                    best_sev = sev
                fixed = extract_osv_fixed_version(vdata, dep["name"], dep["ecosystem"])
                if fixed:
                    fixed_versions.append(fixed)
                if vdata.get("summary"):
                    summaries.append(f"{vid}: {str(vdata['summary'])[:90]}")
                else:
                    summaries.append(vid)

            best_fixed = fixed_versions[0] if fixed_versions else None
            same_maj = bool(best_fixed and _same_major(dep["version"], best_fixed))
            complexity = "low" if (best_fixed and same_maj) else "medium"
            if eco_key == "npm":
                remediation = (
                    f"Actualizar {dep['name']} a >={best_fixed} y regenerar package-lock.json con npm audit fix."
                    if best_fixed
                    else f"Revisar avisos {', '.join(vids[:3])} en {dep['name']} y actualizar cuando exista parche."
                )
            else:
                remediation = (
                    f"Actualizar {dep['name']}=={best_fixed} en backend/requirements.txt."
                    if best_fixed
                    else f"Revisar avisos {', '.join(vids[:3])} para {dep['name']}."
                )

            findings.append(
                Finding(
                    check_id="osv_vuln",
                    target=target,
                    severity=best_sev,
                    complexity=complexity,
                    title=f"Dependencia vulnerable {target} ({', '.join(vids[:3])})",
                    details={
                        "ecosystem": dep["ecosystem"],
                        "package": dep["name"],
                        "version": dep["version"],
                        "dev": bool(dep.get("dev")),
                        "vuln_ids": vids[:10],
                        "fixed_version": best_fixed,
                        "same_major": same_maj,
                        "summaries": summaries[:5],
                    },
                    remediation=remediation,
                )
            )

            if (
                eco_key == "pypi"
                and best_sev in ("critical", "high")
                and best_fixed
                and same_maj
            ):
                pypi_candidates.append(
                    {
                        "name": dep["name"],
                        "old_version": dep["version"],
                        "new_version": best_fixed,
                        "vuln_ids": vids[:3],
                    }
                )

        if pypi_candidates and context.trigger_type != "autofix_dryrun":
            self._maybe_open_pypi_autofix_prs(context, pypi_candidates)

        return findings, {"osv_vuln"}

    def _maybe_open_pypi_autofix_prs(self, context: AgentContext, candidates: list[dict[str, Any]]) -> None:
        req_path = REPO_DIR / "backend" / "requirements.txt"
        if not req_path.is_file():
            return
        req_text = req_path.read_text(encoding="utf-8")

        history = load_state("autofix_pr_history", default={"by_pkg": {}, "by_day": {}})
        by_pkg: dict[str, float] = history.get("by_pkg") or {}
        by_day: dict[str, int] = history.get("by_day") or {}
        now_dt = datetime.now(MADRID_TZ)
        today_key = now_dt.strftime("%Y-%m-%d")
        now_ts = time.time()
        opened_today = int(by_day.get(today_key, 0))

        for cand in candidates:
            if opened_today >= MAX_PRS_PER_DAY:
                break
            pkg = cand["name"]
            old_v = cand["old_version"]
            new_v = cand["new_version"]
            last_pkg_ts = float(by_pkg.get(pkg.lower(), 0))
            if (now_ts - last_pkg_ts) < PR_COOLDOWN_SEC:
                continue

            pin_re = re.compile(rf"(?im)^({re.escape(pkg)})=={re.escape(old_v)}(\s*(?:#.*)?)$")
            if not pin_re.search(req_text):
                continue

            branch = f"autofix/sec-deps-{re.sub(r'[^a-z0-9_-]+', '-', pkg.lower())}-{now_dt.strftime('%Y%m%d-%H%M')}"[:60]
            vulns_label = ", ".join(cand["vuln_ids"])
            pr_title = f"[Security AutoFix] Bump {pkg} {old_v}→{new_v} ({vulns_label})"
            pr_body = (
                f"Propuesta automática de `sec_codeguard` para corregir {vulns_label} en `{pkg}` "
                f"(mismo major `{old_v}` → `{new_v}`).\n\n"
                f"Para revisar localmente:\n```bash\ngh pr checkout {branch}\n```\n"
            )

            def _mutate_requirements(tmp_repo: Path, _pkg: str = pkg, _old: str = old_v, _new: str = new_v) -> list[str]:
                target_req = tmp_repo / "backend" / "requirements.txt"
                if not target_req.is_file():
                    return []
                content = target_req.read_text(encoding="utf-8")
                local_re = re.compile(rf"(?im)^({re.escape(_pkg)})=={re.escape(_old)}(\s*(?:#.*)?)$")
                updated, count = local_re.subn(rf"\g<1>=={_new}\g<2>", content, count=1)
                if count == 0 or updated == content:
                    return []
                target_req.write_text(updated, encoding="utf-8")
                return ["backend/requirements.txt"]

            pr_url = _open_github_autofix_pr(
                branch_name=branch,
                pm_rel_path="backend/requirements.txt",
                pm_content="",
                title=pr_title,
                body=pr_body,
                mutate=_mutate_requirements,
                conn=context.conn,
                component=pkg,
            )
            if pr_url:
                opened_today += 1
                by_pkg[pkg.lower()] = now_ts
                by_day[today_key] = opened_today
                history["by_pkg"] = by_pkg
                history["by_day"] = by_day
                save_state("autofix_pr_history", history)
                record_agent_event(
                    context.conn,
                    self.agent_key,
                    "warn",
                    "security_autofix_pr_opened",
                    f"PR de seguridad abierto para {pkg} {old_v}→{new_v}",
                    details={"component": self.agent_key, "package": pkg, "pr_url": pr_url, "vulns": cand["vuln_ids"]},
                    run_id=context.run_id,
                    requires_human_review=True,
                    telegram_delivery="queued_window",
                )

    @staticmethod
    def _compute_backend_tree_hash() -> str:
        """Hash determinista de los módulos Python auditados por Bandit (M08-042)."""
        backend_dir = REPO_DIR / "backend"
        if not backend_dir.is_dir():
            return ""
        h = hashlib.sha256()
        skip = {"venv", ".venv", "tests", "node_modules", "__pycache__", ".pytest_cache"}
        py_files: list[Path] = []
        for root, dirs, filenames in os.walk(backend_dir):
            dirs[:] = sorted(d for d in dirs if d not in skip)
            for fn in sorted(filenames):
                if fn.endswith(".py"):
                    py_files.append(Path(root) / fn)
        for pf in py_files:
            try:
                rel = str(pf.relative_to(REPO_DIR)).replace("\\", "/")
                h.update(rel.encode("utf-8"))
                h.update(pf.read_bytes())
            except OSError:
                continue
        return h.hexdigest()

    def _check_bandit(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        tree_hash = self._compute_backend_tree_hash()
        now_ts = time.time()
        cache = load_state("bandit_tree_cache", default={})
        if (
            not context.config.get("force_bandit", False)
            and tree_hash
            and cache.get("tree_hash") == tree_hash
            and (now_ts - float(cache.get("ts") or 0)) < BANDIT_CACHE_TTL_SEC
            and isinstance(cache.get("findings"), list)
        ):
            cached_findings = [Finding(**f) for f in cache["findings"] if isinstance(f, dict) and f.get("check_id")]
            return cached_findings, {"bandit_sast"}

        cmd = [
            sys.executable,
            "-m",
            "bandit",
            "-r",
            "backend",
            "-x",
            "backend/venv,backend/tests,backend/node_modules",
            "-f",
            "json",
            "-q",
        ]
        proc = subprocess.run(cmd, cwd=str(REPO_DIR), capture_output=True, text=True, timeout=300, check=False)
        if "No module named bandit" in (proc.stderr or ""):
            return [
                Finding(
                    check_id="bandit_sast",
                    target="tool_missing:bandit",
                    severity="info",
                    complexity="low",
                    title="Bandit no está instalado en el entorno Python del servicio",
                    details={"tool": "bandit"},
                    remediation="Instalar `bandit>=1.8.0` en backend/venv (`pip install -r backend/requirements.txt`).",
                )
            ], set()

        raw_out = (proc.stdout or "").strip()
        if proc.returncode not in (0, 1):
            err_excerpt = redact_secrets(proc.stderr or "")[:200]
            return [
                Finding(
                    check_id="bandit_sast",
                    target="tool_error:bandit",
                    severity="warn",
                    complexity="low",
                    title=f"Bandit falló al ejecutarse (exit={proc.returncode})",
                    details={"tool": "bandit", "returncode": proc.returncode, "stderr": err_excerpt},
                    remediation="Revisar la configuración/dependencias de Bandit en backend/venv.",
                )
            ], set()
        if not raw_out:
            return [], {"bandit_sast"}
        try:
            data = json.loads(raw_out)
        except Exception as exc:
            return [
                Finding(
                    check_id="bandit_sast",
                    target="tool_error:bandit",
                    severity="warn",
                    complexity="low",
                    title="Bandit produjo salida JSON inválida",
                    details={"error": str(exc)[:180]},
                    remediation="Ejecutar bandit manualmente en local para diagnosticar su salida.",
                )
            ], set()
        findings: list[Finding] = []
        for res in data.get("results") or []:
            conf = str(res.get("issue_confidence") or "").upper()
            sev_raw = str(res.get("issue_severity") or "").upper()
            if conf != "HIGH" or sev_raw not in ("MEDIUM", "HIGH"):
                continue
            rel_file = str(res.get("filename") or "").replace("\\", "/")
            line_no = int(res.get("line_number") or 0)
            test_id = str(res.get("test_id") or "B000")
            sev = "high" if sev_raw == "HIGH" else "medium"
            findings.append(
                Finding(
                    check_id="bandit_sast",
                    target=f"{rel_file}:{line_no}:{test_id}",
                    severity=sev,
                    complexity="medium",
                    title=f"Bandit {test_id}: {str(res.get('issue_text') or '')[:140]}",
                    details={
                        "file": rel_file,
                        "line": line_no,
                        "test_id": test_id,
                        "test_name": res.get("test_name"),
                        "confidence": conf,
                    },
                    remediation=f"Revisar hallazgo Bandit {test_id} en {rel_file}:{line_no}.",
                )
            )
        if tree_hash:
            save_state(
                "bandit_tree_cache",
                {
                    "tree_hash": tree_hash,
                    "ts": now_ts,
                    "findings": [f.to_dict() if hasattr(f, "to_dict") else vars(f) for f in findings],
                },
            )
        return findings, {"bandit_sast"}

    def _check_nextjs_rules(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        frontend_dir = REPO_DIR / "frontend"
        if not frontend_dir.is_dir():
            return [], set()
        findings = scan_nextjs_rules(
            frontend_dir,
            public_env_allowlist=context.config.get("public_env_allowlist"),
        )
        return findings, {
            "nextjs_admin_auth_missing",
            "nextjs_dangerously_set_html",
            "nextjs_sql_interpolation",
            "nextjs_dynamic_eval",
            "nextjs_public_secret_var",
        }
