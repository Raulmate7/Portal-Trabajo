"""Agente Legal 1: Auditor de Fuentes y Licencias (TDM/robots.txt, ToS y licencias OSS)."""

from __future__ import annotations

import hashlib
import importlib.metadata
import json
import re
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
from pydantic import BaseModel, Field

from agents.base import AgentContext
from agents.llm_router import PROFILE_FAST_STRUCTURED, wrap_untrusted_input
from agents.seclegal.base_seclegal import REPO_DIR, CheckFn, SecLegalAgent
from agents.seclegal.findings import Finding
from agents.seclegal.llm import summarize_with_free_llm
from agents.seclegal.state import load_state, save_state
from logic.privacy import DEFAULT_USER_AGENT
from logic.sources_registry import SOURCES_REGISTRY
from logic.ssrf import safe_http_get
from logic.tdm import is_scraping_allowed


MADRID_TZ = ZoneInfo("Europe/Madrid")

SCOUT_KEY_NORMALIZATION = {
    "jobfluent": "jobfluent",
    "remoteok": "remoteok",
    "workingnomads": "workingnomads",  # Referencia histórica inactiva (ingesta retirada en commit 687e031)
    "weworkremotely": "wwr",
    "remotive": "remotive",
    "himalayas": "himalayas",
    "python.org": "pythonorg",
    "stratos": "stratos",
    "tecnoempleo": "tecnoempleo",
    "ats boards": "ats_boards",
    "ats_boards": "ats_boards",
}


_DYNAMIC_TERMS_DATE_RE = re.compile(
    r"\bCurrent as of\s+[A-Za-z]+\s+\d{1,2},\s+\d{4}\b",
    re.IGNORECASE,
)


def _normalize_terms_text(raw_html: str) -> str:
    soup = BeautifulSoup(raw_html, "html.parser")
    for noise_tag in soup(["script", "style", "noscript", "nav", "header", "footer"]):
        noise_tag.decompose()
    clean_text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True)).strip()
    return _DYNAMIC_TERMS_DATE_RE.sub("Current as of [DATE]", clean_text)


class TermsChangeSummary(BaseModel):
    changed_topics: list[str] = Field(default_factory=list)
    affects_scraping: bool = False
    summary: str = ""


def classify_npm_license(license_expr: str | None) -> tuple[str, str] | None:
    """Clasifica licencias npm para un frontend distribuido al navegador."""
    raw = (license_expr or "").strip()
    upper = raw.upper()
    if not raw or upper in ("UNKNOWN", "UNLICENSED", "NONE"):
        return ("low", "Licencia ausente o no declarada en paquete npm de producción")
    if any(tok in upper for tok in ("AGPL", "SSPL", "BUSL")):
        return ("high", f"Licencia restrictiva {raw} detectada en dependencia npm de producción")
    if "GPL" in upper and "LGPL" not in upper:
        return ("medium", f"Licencia copyleft fuerte ({raw}) detectada en dependencia npm de producción")
    return None


def classify_pypi_license(license_str: str | None, classifiers: list[str] | None = None) -> tuple[str, str] | None:
    """Clasifica licencias PyPI para backend no distribuido."""
    parts = [str(license_str or "")]
    for c in classifiers or []:
        if "License ::" in str(c):
            parts.append(str(c))
    combined = " ".join(parts).upper()
    if "AGPL" in combined:
        return ("medium", "Licencia AGPL detectada en dependencia PyPI")
    if "GPL" in combined and "LGPL" not in combined:
        return ("low", "Licencia GPL detectada en dependencia PyPI")
    return None


def _detect_code_active_sources() -> set[str]:
    scout_path = REPO_DIR / "backend" / "agents" / "scout.py"
    if not scout_path.is_file():
        return set()
    text = scout_path.read_text(encoding="utf-8", errors="replace")
    found: set[str] = set()
    for raw_name, norm_key in SCOUT_KEY_NORMALIZATION.items():
        if re.search(rf'["\']{re.escape(raw_name)}["\']', text, re.IGNORECASE):
            found.add(norm_key)
    return found


_TERMS_KEYWORD_RE = re.compile(
    r"\b(?:scrap\w*|robot\w*|automat\w*|crawl\w*|tdm|text\s+and\s+data\s+mining|api|licen\w*|prohibit\w*|reproduc\w*|rss|feed|aggregat\w*|index\w*)\b",
    re.IGNORECASE,
)


def _extract_terms_relevant_windows(clean_text: str, *, max_chars: int = 4000, window: int = 260) -> str:
    """Extrae ventanas alrededor de cláusulas TDM/scraping/API en ToS largos (R3-M08-017)."""
    text = clean_text or ""
    if len(text) <= max_chars:
        return text
    spans: list[tuple[int, int]] = []
    for m in _TERMS_KEYWORD_RE.finditer(text):
        start = max(0, m.start() - window)
        end = min(len(text), m.end() + window)
        if spans and start <= spans[-1][1]:
            spans[-1] = (spans[-1][0], max(spans[-1][1], end))
        else:
            spans.append((start, end))
    if not spans:
        return text[:max_chars]
    chunks: list[str] = []
    total = 0
    for s, e in spans:
        seg = text[s:e].strip()
        if not seg:
            continue
        sep = "\n[...]\n" if chunks else ""
        if total + len(sep) + len(seg) > max_chars:
            rem = max_chars - total - len(sep)
            if rem > 80:
                chunks.append(sep + seg[:rem])
            break
        chunks.append(sep + seg)
        total += len(sep) + len(seg)
    return "".join(chunks) or text[:max_chars]


class LegalSourcesAgent(SecLegalAgent):
    """Audita diariamente robots/TDM/ToS de fuentes de empleo y semanalmente licencias OSS."""

    agent_key = "legal_sources"
    domain = "legal"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 40

    def checks(self, context: AgentContext) -> list[tuple[str, CheckFn]]:
        return [
            ("sources_compliance", self._check_sources_compliance),
            ("licenses", self._check_licenses),
        ]

    def _check_sources_compliance(self, context: AgentContext) -> tuple[list[Finding], set[str]]:
        terms_path = REPO_DIR / "docs" / "legal" / "sources_terms.json"
        if not terms_path.is_file():
            return [
                Finding(
                    check_id="sources_config_missing",
                    target="docs/legal/sources_terms.json",
                    severity="high",
                    complexity="low",
                    title="Falta el inventario docs/legal/sources_terms.json",
                    remediation="Crear docs/legal/sources_terms.json con scrape_url y terms_url por fuente.",
                )
            ], {"sources_config_missing"}

        terms_cfg: dict[str, Any] = json.loads(terms_path.read_text(encoding="utf-8"))
        findings: list[Finding] = []
        active_code_sources = _detect_code_active_sources()

        for src_key in sorted(active_code_sources):
            if src_key not in SOURCES_REGISTRY:
                findings.append(
                    Finding(
                        check_id="source_unregistered",
                        target=f"source:{src_key}",
                        severity="high",
                        complexity="medium",
                        title=f"Fuente activa '{src_key}' no documentada en SOURCES_REGISTRY",
                        details={"source_key": src_key},
                        remediation="Registrar base legal, política de snippet y enlace en logic/sources_registry.py y docs/legal/SOURCES_REGISTRY.md.",
                    )
                )

        hashes_state: dict[str, str] = load_state("sources_terms_hashes", default={})
        health_state: dict[str, int] = load_state("sources_terms_health", default={})
        if not isinstance(health_state, dict):
            health_state = {}
        hashes_dirty = False
        health_dirty = False
        llm_budget = [0]
        max_llm = int(context.config.get("max_llm_calls_per_run", 8))

        for src_key, meta in terms_cfg.items():
            if not isinstance(meta, dict):
                continue
            policy = meta.get("policy") if isinstance(meta.get("policy"), dict) else {}
            src_enabled = bool(meta.get("enabled", True)) and bool(policy.get("enabled", True))
            scrape_url = str(meta.get("scrape_url") or "").strip()
            terms_url = meta.get("terms_url")

            if scrape_url and src_enabled:
                try:
                    allowed = is_scraping_allowed(scrape_url)
                except Exception:
                    allowed = False
                if not allowed:
                    findings.append(
                        Finding(
                            check_id="source_tdm_blocked",
                            target=f"source:{src_key}",
                            severity="critical",
                            complexity="medium",
                            title=f"robots.txt / TDM ahora prohíbe o bloquea la fuente '{src_key}'",
                            details={"source_key": src_key, "scrape_url": scrape_url},
                            remediation="Pausar/deshabilitar inmediatamente el scraper afectado y revisar condiciones.",
                        )
                    )

            if terms_url and src_enabled:
                try:
                    resp = safe_http_get(
                        str(terms_url),
                        headers={"User-Agent": DEFAULT_USER_AGENT},
                        timeout=(5, 15),
                        max_bytes=2 * 1024 * 1024,
                    )
                    if resp.status_code == 200 and resp.text:
                        if health_state.get(src_key):
                            health_state[src_key] = 0
                            health_dirty = True
                        clean_text = _normalize_terms_text(resp.text)
                        new_hash = hashlib.sha256(clean_text.encode("utf-8")).hexdigest()
                        prev_hash = hashes_state.get(src_key)
                        if prev_hash is None:
                            hashes_state[src_key] = new_hash
                            hashes_dirty = True
                        elif prev_hash != new_hash:
                            hashes_state[src_key] = new_hash
                            hashes_dirty = True
                            sev = "medium"
                            details: dict[str, Any] = {
                                "source_key": src_key,
                                "terms_url": str(terms_url),
                                "prev_hash": prev_hash[:12],
                                "new_hash": new_hash[:12],
                            }
                            excerpt_for_llm = _extract_terms_relevant_windows(clean_text, max_chars=4000)
                            llm_res = summarize_with_free_llm(
                                conn=context.conn,
                                agent_key=self.agent_key,
                                profile=PROFILE_FAST_STRUCTURED,
                                prompt=(
                                    f"Analiza el extracto actualizado de términos de uso de '{src_key}' "
                                    f"para determinar si restringe agregación, scraping, RSS o uso automatizado.\n"
                                    + wrap_untrusted_input("terms_text", excerpt_for_llm, max_chars=4200)
                                ),
                                schema_model=TermsChangeSummary,
                                system_instruction="Eres un auditor legal de agregación de ofertas (Directiva TDM / LPI). Responde en JSON.",
                                budget_counter=llm_budget,
                                max_calls=max_llm,
                            )
                            if llm_res is not None:
                                details["llm_summary"] = llm_res.summary
                                details["changed_topics"] = llm_res.changed_topics
                                details["affects_scraping"] = llm_res.affects_scraping
                                if llm_res.affects_scraping:
                                    sev = "high"
                            else:
                                details["llm"] = "no_disponible"

                            findings.append(
                                Finding(
                                    check_id="source_terms_changed",
                                    target=f"terms:{src_key}",
                                    severity=sev,
                                    complexity="medium",
                                    title=f"Cambio detectado en los términos de uso de '{src_key}'",
                                    details=details,
                                    remediation="Revisar los nuevos términos legales de la fuente y actualizar SOURCES_REGISTRY.md.",
                                )
                            )
                    elif resp.status_code in (403, 404, 410):
                        fails = int(health_state.get(src_key) or 0) + 1
                        health_state[src_key] = fails
                        health_dirty = True
                        print(f"⚠️ [legal_sources] HTTP {resp.status_code} consultando ToS de {src_key} (racha={fails})")
                        if fails >= 2:
                            findings.append(
                                Finding(
                                    check_id="source_terms_unreachable",
                                    target=f"terms:{src_key}",
                                    severity="medium",
                                    complexity="low",
                                    title=f"URL de ToS inaccesible ({resp.status_code}) en '{src_key}' ({fails} fallos seguidos)",
                                    details={
                                        "source_key": src_key,
                                        "terms_url": str(terms_url),
                                        "status_code": resp.status_code,
                                        "consecutive_failures": fails,
                                    },
                                    remediation="Verificar y actualizar terms_url en docs/legal/sources_terms.json y SOURCES_REGISTRY.md.",
                                )
                            )
                    elif resp.status_code != 200:
                        print(f"⚠️ [legal_sources] HTTP {resp.status_code} consultando ToS de {src_key}")
                except Exception:
                    # Error transitorio de red al consultar ToS: no generar falso positivo de cambio
                    continue

        if hashes_dirty:
            save_state("sources_terms_hashes", hashes_state)
        if health_dirty:
            save_state("sources_terms_health", health_state)

        # Excluir source_terms_changed del autocierre automático (requiere revisión humana explícita)
        return findings, {"source_unregistered", "source_tdm_blocked", "source_terms_unreachable"}

    def _check_licenses(self, _context: AgentContext) -> tuple[list[Finding], set[str]]:
        if datetime.now(MADRID_TZ).weekday() != 6:
            return [], set()

        findings: list[Finding] = []
        lock_path = REPO_DIR / "frontend" / "package-lock.json"
        if lock_path.is_file():
            lock_data = json.loads(lock_path.read_text(encoding="utf-8"))
            packages = lock_data.get("packages") or {}
            seen_npm: set[str] = set()
            for pkg_path, meta in packages.items():
                if not pkg_path or not isinstance(meta, dict) or "node_modules/" not in pkg_path:
                    continue
                if bool(meta.get("dev", False)):
                    continue
                name = pkg_path.rsplit("node_modules/", 1)[-1].strip()
                if not name or name in seen_npm:
                    continue
                seen_npm.add(name)
                lic = meta.get("license")
                if isinstance(lic, dict):
                    lic = lic.get("type")
                classified = classify_npm_license(str(lic or ""))
                if classified:
                    sev, msg = classified
                    findings.append(
                        Finding(
                            check_id="oss_license_risk",
                            target=f"npm:{name}",
                            severity=sev,
                            complexity="medium",
                            title=f"{msg}: {name}",
                            details={"ecosystem": "npm", "package": name, "license": str(lic or "UNKNOWN")},
                            remediation="Evaluar compatibilidad legal de licencia o sustituir por alternativa MIT/Apache-2.0.",
                        )
                    )

        seen_pypi: set[str] = set()
        for dist in importlib.metadata.distributions():
            name = str(dist.metadata.get("Name") or "").strip()
            if not name or name.lower() in seen_pypi:
                continue
            seen_pypi.add(name.lower())
            lic_str = str(dist.metadata.get("License") or "")
            classifiers = dist.metadata.get_all("Classifier") or []
            classified = classify_pypi_license(lic_str, list(classifiers))
            if classified:
                sev, msg = classified
                findings.append(
                    Finding(
                        check_id="oss_license_risk",
                        target=f"pypi:{name}",
                        severity=sev,
                        complexity="medium",
                        title=f"{msg}: {name}",
                        details={"ecosystem": "PyPI", "package": name, "license": lic_str[:120]},
                        remediation="Verificar si el uso del paquete implica obligaciones copyleft en el servicio.",
                    )
                )

        return findings, {"oss_license_risk"}
