import json
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from agents.legal_content import is_regulatory_noise
from agents.legal_sources import _detect_code_active_sources, classify_npm_license, classify_pypi_license
from agents.legal_privacy import delete_sql_to_count_sql
from agents.sec_codeguard import (
    extract_osv_fixed_version,
    map_osv_severity,
    parse_package_lock_deps,
    scan_nextjs_rules,
)
from logic.sources_registry import SOURCES_REGISTRY
from agents.sec_perimeter import evaluate_http_headers, parse_ss_listening
from agents.sec_threatwatch import analyze_nginx_lines, scan_text_for_secrets, truncate_ip_24
from agents.seclegal.discrimination_patterns import scan_job_discrimination
from agents.seclegal.findings import (
    Finding,
    FindingSink,
    compute_fingerprint,
    export_complex_markdown,
)
from cleanup_retention import RETENTION_TASKS


class _MockFindingsCursor:
    def __init__(self, db: "InMemoryFindingsDB") -> None:
        self.db = db
        self.lastrowid = None
        self._rows: list[tuple] = []
        self._one: tuple | None = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, sql: str, params=None) -> None:
        norm = " ".join(sql.split())
        upper = norm.upper()
        self._rows = []
        self._one = None
        self.lastrowid = None

        if upper.startswith("SELECT ID, STATUS, SEVERITY, NOTIFIED_SEVERITY FROM SECURITY_LEGAL_FINDINGS"):
            fp = params[0]
            rec = self.db.findings.get(fp)
            if rec:
                self._one = (rec["id"], rec["status"], rec["severity"], rec["notified_severity"])
            return

        if upper.startswith("INSERT INTO SECURITY_LEGAL_FINDINGS"):
            fp, agent_key, domain, check_id, target, sev, comp, status, title, details_json, rem = params
            if fp in self.db.findings:
                rec = self.db.findings[fp]
                prev_status = rec["status"]
                rec["severity"] = sev
                rec["complexity"] = comp
                rec["status"] = status
                rec["title"] = title
                rec["details_json"] = details_json
                rec["remediation"] = rem
                rec["occurrences"] += 1
                if status == "open":
                    rec["resolved_at"] = None
                    if prev_status == "resolved":
                        rec["resolution_note"] = None
                self.lastrowid = rec["id"]
            else:
                self.db.next_id += 1
                fid = self.db.next_id
                self.db.findings[fp] = {
                    "id": fid,
                    "fingerprint": fp,
                    "agent_key": agent_key,
                    "domain": domain,
                    "check_id": check_id,
                    "target": target,
                    "severity": sev,
                    "complexity": comp,
                    "status": status,
                    "title": title,
                    "details_json": details_json,
                    "remediation": rem,
                    "occurrences": 1,
                    "last_seen_at": "2026-12-06 02:00:00",
                    "resolved_at": None,
                    "resolution_note": None,
                    "notified_severity": None,
                }
                self.lastrowid = fid
            return

        if upper.startswith("UPDATE SECURITY_LEGAL_FINDINGS SET NOTIFIED_SEVERITY"):
            sev, fp = params
            if fp in self.db.findings:
                self.db.findings[fp]["notified_severity"] = sev
            return

        if upper.startswith("SELECT ID, FINGERPRINT FROM SECURITY_LEGAL_FINDINGS"):
            agent_key = params[0]
            checks = set(params[1:])
            self._rows = [
                (rec["id"], rec["fingerprint"])
                for rec in self.db.findings.values()
                if rec["agent_key"] == agent_key and rec["status"] == "open" and rec["check_id"] in checks
            ]
            return

        if upper.startswith("UPDATE SECURITY_LEGAL_FINDINGS SET STATUS = 'RESOLVED'"):
            close_ids = set(params)
            for rec in self.db.findings.values():
                if rec["id"] in close_ids:
                    rec["status"] = "resolved"
                    rec["resolved_at"] = "2026-12-06 02:05:00"
                    rec["resolution_note"] = "auto: no reproducido"
            return

        if "FROM SECURITY_LEGAL_FINDINGS WHERE STATUS = 'OPEN' AND COMPLEXITY IN ('MEDIUM', 'HIGH')" in upper:
            rows = [
                (
                    rec["id"],
                    rec["agent_key"],
                    rec["domain"],
                    rec["check_id"],
                    rec["target"],
                    rec["severity"],
                    rec["complexity"],
                    rec["title"],
                    rec["details_json"],
                    rec["remediation"],
                    rec["occurrences"],
                    rec["last_seen_at"],
                )
                for rec in self.db.findings.values()
                if rec["status"] == "open" and rec["complexity"] in ("medium", "high")
            ]
            self._rows = rows
            return

        if upper.startswith("SELECT ID, DETAILS_JSON FROM AGENT_EVENTS"):
            self._rows = []
            return

        if upper.startswith("INSERT INTO AGENT_EVENTS"):
            run_id, agent_key, severity, event_type, title, details_json, req_review, review_status, tg = params
            self.db.events.append(
                {
                    "run_id": run_id,
                    "agent_key": agent_key,
                    "severity": severity,
                    "event_type": event_type,
                    "title": title,
                    "details_json": details_json,
                    "requires_human_review": req_review,
                    "review_status": review_status,
                    "telegram_delivery": tg,
                }
            )
            return

    def fetchone(self):
        return self._one

    def fetchall(self):
        return list(self._rows)


class InMemoryFindingsDB:
    def __init__(self) -> None:
        self.next_id = 0
        self.findings: dict[str, dict] = {}
        self.events: list[dict] = []

    def cursor(self):
        return _MockFindingsCursor(self)


class TestSecurityLegalAgents(unittest.TestCase):
    def test_fingerprint_stability(self):
        f1 = Finding("http_header_missing", "/:csp", "high", "low", "Falta CSP")
        f2 = Finding("http_header_missing", "/:csp", "critical", "high", "Título cambiado")
        f3 = Finding("http_header_missing", "/admin:csp", "high", "low", "Falta CSP")
        self.assertEqual(compute_fingerprint("sec_perimeter", f1), compute_fingerprint("sec_perimeter", f2))
        self.assertNotEqual(compute_fingerprint("sec_perimeter", f1), compute_fingerprint("sec_perimeter", f3))
        self.assertEqual(len(compute_fingerprint("sec_perimeter", f1)), 64)

    def test_sink_upsert_reopen_and_accepted_risk_policy(self):
        db = InMemoryFindingsDB()
        sink = FindingSink(db, "sec_perimeter", "security", run_id=1, bootstrap=False)
        f = Finding("http_header_missing", "/:csp", "medium", "low", "Falta CSP")
        fid = sink.report(f)
        self.assertIsNotNone(fid)
        fp = compute_fingerprint("sec_perimeter", f)
        self.assertEqual(db.findings[fp]["occurrences"], 1)
        self.assertEqual(db.findings[fp]["status"], "open")

        # Simular riesgo aceptado: misma o menor severidad mantiene accepted_risk
        db.findings[fp]["status"] = "accepted_risk"
        sink2 = FindingSink(db, "sec_perimeter", "security", run_id=2, bootstrap=False)
        sink2.report(Finding("http_header_missing", "/:csp", "medium", "low", "Falta CSP"))
        self.assertEqual(db.findings[fp]["status"], "accepted_risk")
        self.assertEqual(db.findings[fp]["occurrences"], 2)

        # Subida de severidad (medium -> critical) reabre el hallazgo y emite evento P0
        sink3 = FindingSink(db, "sec_perimeter", "security", run_id=3, bootstrap=False)
        sink3.report(Finding("http_header_missing", "/:csp", "critical", "low", "Falta CSP crítica"))
        self.assertEqual(db.findings[fp]["status"], "open")
        self.assertTrue(any(e["severity"] == "critical_p0" for e in db.events))

        # Resuelto -> vuelve a aparecer -> se reabre
        db.findings[fp]["status"] = "resolved"
        sink4 = FindingSink(db, "sec_perimeter", "security", run_id=4, bootstrap=False)
        sink4.report(Finding("http_header_missing", "/:csp", "high", "low", "Falta CSP"))
        self.assertEqual(db.findings[fp]["status"], "open")

    def test_close_missing_only_for_executed_checks(self):
        db = InMemoryFindingsDB()
        sink1 = FindingSink(db, "sec_perimeter", "security", run_id=1, bootstrap=False)
        f_a = Finding("http_header_missing", "/:hsts", "high", "low", "Falta HSTS")
        f_b = Finding("tls_expiry", "host:443", "high", "low", "TLS caduca")
        sink1.report(f_a)
        sink1.report(f_b)

        # En run 2 solo se ejecuta http_header_missing (sin reportar f_a), tls_expiry falló y no se marca como ejecutado
        sink2 = FindingSink(db, "sec_perimeter", "security", run_id=2, bootstrap=False)
        closed = sink2.close_missing({"http_header_missing"})
        self.assertEqual(closed, 1)
        self.assertEqual(db.findings[compute_fingerprint("sec_perimeter", f_a)]["status"], "resolved")
        self.assertEqual(db.findings[compute_fingerprint("sec_perimeter", f_b)]["status"], "open")

    def test_bootstrap_suppresses_individual_events(self):
        db = InMemoryFindingsDB()
        sink = FindingSink(db, "sec_codeguard", "security", run_id=1, bootstrap=True)
        sink.report(Finding("osv_vuln", "npm:foo@1.0.0", "critical", "low", "CVE crítica"))
        sink.report(Finding("osv_vuln", "npm:bar@1.0.0", "high", "low", "CVE alta"))
        self.assertEqual(len(db.events), 0)
        sink.emit_summary_event()
        self.assertEqual(len(db.events), 1)
        self.assertEqual(db.events[0]["event_type"], "seclegal_bootstrap_summary")
        self.assertEqual(db.events[0]["telegram_delivery"], "queued_window")

    def test_evaluate_http_headers_and_cookies(self):
        findings = evaluate_http_headers(
            "/admin",
            {"Server": "nginx/1.24.0", "X-Powered-By": "Next.js", "Content-Security-Policy": "script-src 'unsafe-inline' 'unsafe-eval'"},
            ["admin_session=abc; Path=/"],
        )
        check_ids = {f.check_id for f in findings}
        self.assertIn("http_header_missing", check_ids)
        self.assertIn("http_csp_weak", check_ids)
        self.assertIn("http_header_leak", check_ids)
        self.assertIn("cookie_insecure", check_ids)

        clean = evaluate_http_headers(
            "/",
            {
                "Strict-Transport-Security": "max-age=63072000",
                "Content-Security-Policy": "default-src 'self'; script-src 'nonce-xyz'; frame-ancestors 'none'",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "strict-origin-when-cross-origin",
                "Permissions-Policy": "camera=()",
                "X-Frame-Options": "DENY",
                "Server": "cloudflare",
            },
            ["prefs=1; Secure; HttpOnly; SameSite=Lax"],
        )
        self.assertEqual(clean, [])

    def test_secrets_scanner_never_exposes_raw_value(self):
        aws_secret = "AKIA" + "IOSFODNN7EXAMPLE"
        gh_secret = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
        google_secret = "AIza" + "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGt2EX"
        stripe_secret = "sk_live_" + "51AbCdEfGhIjKlMnOpQrStUvWxYz"
        tg_secret = "123456789:" + "AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw9"
        pem_secret = "-----BEGIN RSA " + "PRIVATE KEY-----"
        gen_secret = 'api_key = "super_real_prod_token_987654321"'

        sample = "\n".join(
            [
                f"AWS={aws_secret}",
                f"GH={gh_secret}",
                f"G={google_secret}",
                f"S={stripe_secret}",
                f"T={tg_secret}",
                pem_secret,
                gen_secret,
            ]
        )
        findings = scan_text_for_secrets("backend/config.py", sample)
        self.assertGreaterEqual(len(findings), 7)

        raw_values = [
            aws_secret,
            gh_secret,
            google_secret,
            stripe_secret,
            tg_secret,
            "super_real_prod_token_987654321",
        ]
        for f in findings:
            serialized = json.dumps({"title": f.title, "target": f.target, "details": f.details})
            for raw in raw_values:
                self.assertNotIn(raw, serialized)

    def test_package_lock_and_osv_severity_mapping(self):
        lock = {
            "lockfileVersion": 3,
            "packages": {
                "": {"name": "frontend"},
                "node_modules/next": {"version": "15.5.29"},
                "node_modules/eslint": {"version": "9.0.0", "dev": True},
            },
        }
        deps = parse_package_lock_deps(lock)
        self.assertEqual(len(deps), 2)
        next_dep = next(d for d in deps if d["name"] == "next")
        eslint_dep = next(d for d in deps if d["name"] == "eslint")
        self.assertFalse(next_dep["dev"])
        self.assertTrue(eslint_dep["dev"])

        vuln = {
            "id": "GHSA-1234",
            "database_specific": {"severity": "CRITICAL"},
            "affected": [
                {
                    "package": {"name": "next", "ecosystem": "npm"},
                    "ranges": [{"type": "SEMVER", "events": [{"introduced": "15.0.0"}, {"fixed": "15.5.30"}]}],
                }
            ],
        }
        self.assertEqual(map_osv_severity(vuln, is_dev=False), "critical")
        self.assertEqual(map_osv_severity(vuln, is_dev=True), "low")
        self.assertEqual(extract_osv_fixed_version(vuln, "next", "npm"), "15.5.30")

    def test_license_classifiers(self):
        self.assertEqual(classify_npm_license("AGPL-3.0")[0], "high")
        self.assertEqual(classify_npm_license("GPL-3.0-only")[0], "medium")
        self.assertIsNone(classify_npm_license("LGPL-3.0"))
        self.assertIsNone(classify_npm_license("MIT"))
        self.assertEqual(classify_npm_license("")[0], "low")
        self.assertEqual(classify_pypi_license("AGPLv3")[0], "medium")
        self.assertEqual(classify_pypi_license("", ["License :: OSI Approved :: GNU General Public License v3 (GPLv3)"])[0], "low")
        self.assertIsNone(classify_pypi_license("Apache-2.0"))

    def test_discrimination_patterns(self):
        self.assertTrue(scan_job_discrimination("Dev Python", "Buscamos persona menor de 30 años para el equipo"))
        self.assertTrue(scan_job_discrimination("Frontend", "Solo hombres con buena presencia"))
        self.assertTrue(scan_job_discrimination("Backend", "Nacionalidad española imprescindible"))

        # "jóvenes" aparece como low (candidato a descarte por contexto), mientras una oferta estándar da []
        low_hits = scan_job_discrimination("Programa jóvenes talentos IT", "Aprende cloud con mentores")
        self.assertTrue(all(m["default_severity"] == "low" for m in low_hits))
        self.assertEqual(scan_job_discrimination("Senior Go Engineer", "Remoto en España, experiencia en Kubernetes y Go"), [])

    def test_retention_delete_to_count_over_real_tasks(self):
        converted = [delete_sql_to_count_sql(sql) for _lbl, sql in RETENTION_TASKS]
        non_none = [c for c in converted if c is not None]
        self.assertGreaterEqual(len(non_none), 8)
        for q in non_none:
            self.assertTrue(q.startswith("SELECT COUNT(*) FROM "))
        # Sentencias no-DELETE (ej. INSERT/UPDATE) deben omitirse
        self.assertIsNone(delete_sql_to_count_sql("INSERT INTO email_tracking_daily (day) VALUES (CURDATE())"))

    def test_ss_parsing(self):
        sample_ss = (
            "LISTEN 0 4096 127.0.0.1:3306 0.0.0.0:*\n"
            "LISTEN 0 511 100.121.196.18:3000 0.0.0.0:*\n"
            "LISTEN 0 4096 127.0.0.1:22 0.0.0.0:*\n"
            "LISTEN 0 4096 100.121.196.18:22 0.0.0.0:*\n"
            "LISTEN 0 4096 [fd7a:115c:a1e0::8c01:c4f1]%tailscale0:22 [::]:*\n"
            "LISTEN 0 511 0.0.0.0:6379 0.0.0.0:*\n"
            "LISTEN 0 511 [::]:8080 [::]:*\n"
        )
        findings = parse_ss_listening(sample_ss)
        targets = {f.target: f for f in findings}
        self.assertNotIn("127.0.0.1:3306", targets)
        self.assertNotIn("100.121.196.18:3000", targets)
        self.assertNotIn("127.0.0.1:22", targets)
        self.assertNotIn("100.121.196.18:22", targets)
        self.assertNotIn("fd7a:115c:a1e0::8c01:c4f1:22", targets)
        self.assertEqual(targets["0.0.0.0:6379"].severity, "critical")
        self.assertEqual(targets[":::8080"].severity, "high")

    def test_ip_truncation_and_nginx_signals(self):
        self.assertEqual(truncate_ip_24("198.51.100.42"), "198.51.100.0/24")
        now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=timezone.utc)
        ts = now.strftime("%d/%b/%Y:%H:%M:%S +0000")
        lines = [f'198.51.100.42 - - [{ts}] "GET /api/jobs HTTP/1.1" 502 100' for _ in range(35)]
        lines.extend([f'198.51.100.42 - - [{ts}] "GET /api/jobs HTTP/1.1" 200 100' for _ in range(190)])
        lines.extend([f'203.0.113.99 - - [{ts}] "GET /.env HTTP/1.1" 404 100' for _ in range(305)])
        findings = analyze_nginx_lines(lines, now_utc=now)
        cids = {f.check_id for f in findings}
        self.assertIn("nginx_5xx_spike", cids)
        self.assertIn("nginx_4xx_flood", cids)
        self.assertIn("nginx_recon_probes", cids)
        flood = next(f for f in findings if f.check_id == "nginx_4xx_flood")
        self.assertIn("203.0.113.0/24", flood.target)
        self.assertNotIn("203.0.113.99", flood.target)

        # Autochequeos de PortalSecPerimeter/1.0 y ruido menor (<20) bloqueado 404 no generan falso positivo
        self_check_lines = [
            f'79.117.225.216 - - [{ts}] "GET /.env HTTP/1.1" 404 45 "-" "PortalSecPerimeter/1.0"' for _ in range(15)
        ] + [
            f'137.184.24.74 - - [{ts}] "GET /wp-admin/css/ HTTP/1.1" 404 45 "-" "Mozilla/5.0"' for _ in range(6)
        ]
        self.assertEqual(analyze_nginx_lines(self_check_lines, now_utc=now), [])

        # Una sonda sin bloquear (HTTP 200) sí alerta inmediatamente como high
        unblocked_lines = [
            f'198.51.100.77 - - [{ts}] "GET /.env HTTP/1.1" 200 512 "-" "curl/8.0"'
        ]
        unblocked = analyze_nginx_lines(unblocked_lines, now_utc=now)
        self.assertEqual(len(unblocked), 1)
        self.assertEqual(unblocked[0].check_id, "nginx_recon_probes")
        self.assertEqual(unblocked[0].severity, "high")

    def test_export_complex_markdown_no_pii(self):
        db = InMemoryFindingsDB()
        sink = FindingSink(db, "sec_codeguard", "security", run_id=1, bootstrap=True)
        sink.report(
            Finding(
                "nextjs_sql_interpolation",
                "frontend/app/api/foo/route.ts:12",
                "high",
                "high",
                "Interpolación SQL",
                details={"file": "frontend/app/api/foo/route.ts", "line": 12, "token": "Bearer secretToken123456"},
                remediation="Usar $1",
            )
        )
        sink.report(
            Finding(
                "http_header_missing",
                "/:x-powered-by",
                "low",
                "low",
                "Complejidad baja excluida",
            )
        )
        md = export_complex_markdown(db)
        self.assertIn("Interpolación SQL", md)
        self.assertIn("Prompt sugerido para tu IA", md)
        self.assertNotIn("secretToken123456", md)
        self.assertNotIn("Complejidad baja excluida", md)

    def test_sources_registry_parity_and_stratos_documented(self):
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[2]
        terms_cfg = json.loads((repo_root / "docs" / "legal" / "sources_terms.json").read_text(encoding="utf-8"))
        md_text = (repo_root / "docs" / "legal" / "SOURCES_REGISTRY.md").read_text(encoding="utf-8")

        active_sources = _detect_code_active_sources()
        self.assertIn("stratos", active_sources)
        for src in active_sources:
            self.assertIn(src, SOURCES_REGISTRY, f"Falta {src} en SOURCES_REGISTRY")
            self.assertIn(src, terms_cfg, f"Falta {src} en docs/legal/sources_terms.json")
            self.assertIn(f"`{src}`", md_text, f"Falta `{src}` en docs/legal/SOURCES_REGISTRY.md")

    def test_privacy_page_covers_all_required_third_parties(self):
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[2]
        tp_cfg = json.loads((repo_root / "docs" / "legal" / "third_parties.json").read_text(encoding="utf-8"))
        priv_text = (repo_root / "frontend" / "app" / "(es)" / "privacy" / "page.tsx").read_text(encoding="utf-8").lower()
        for domain, meta in tp_cfg.items():
            if not isinstance(meta, dict) or not meta.get("in_privacy_policy"):
                continue
            keywords = [str(k).lower() for k in (meta.get("privacy_keywords") or [domain])]
            self.assertTrue(
                any(kw in priv_text for kw in keywords),
                f"Proveedor {domain} ({keywords}) ausente en frontend/app/privacy/page.tsx",
            )

    def test_regulatory_noise_filters_individual_boe_appointments(self):
        self.assertTrue(
            is_regulatory_noise(
                {
                    "source": "BOE",
                    "title": "Resolución de 26 de noviembre de 2026, de la Secretaría de Estado de Función Pública, por la que, en estimación de recurso, se nombra funcionaria de carrera",
                    "summary": "Ministerio para la Transformación Digital y de la Función Pública",
                }
            )
        )
        self.assertFalse(
            is_regulatory_noise(
                {
                    "source": "BOE",
                    "title": "Real Decreto sobre transparencia algorítmica y cumplimiento RGPD en intermediación laboral",
                    "summary": "Agencia Española de Protección de Datos",
                }
            )
        )

    def test_nextjs_rules_precision_for_eval_and_static_nonce_scripts(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmpdir:
            fe = Path(tmpdir) / "frontend"
            (fe / "lib").mkdir(parents=True)
            (fe / "app").mkdir(parents=True)
            (fe / "lib" / "sample.ts").write_text(
                "export const q = '¿Por qué usar model.eval() y torch.no_grad()?';\n"
                "export function danger(x: string) { return eval(x); }\n"
                "export function dangerWin(x: string) { return window.eval(x); }\n",
                encoding="utf-8",
            )
            (fe / "app" / "layout.tsx").write_text(
                '<script nonce={nonce} id="init" dangerouslySetInnerHTML={{ __html: STATIC_SCRIPT }} />\n'
                '<div dangerouslySetInnerHTML={{ __html: rawHtml }} />\n',
                encoding="utf-8",
            )
            findings = scan_nextjs_rules(fe)
            eval_targets = [f.target for f in findings if f.check_id == "nextjs_dynamic_eval"]
            self.assertEqual(eval_targets, ["frontend/lib/sample.ts:2", "frontend/lib/sample.ts:3"])
            html_targets = [f.target for f in findings if f.check_id == "nextjs_dangerously_set_html"]
            self.assertEqual(html_targets, ["frontend/app/layout.tsx:2"])

            (fe / "lib" / "sql_sample.ts").write_text(
                "pool.query(`SELECT * FROM users WHERE id = ${userId}`);\n"
                "// sql-safe:\n"
                "pool.query(`SELECT * FROM users WHERE id = ${raw}`);\n"
                "// sql-safe: ph solo contiene placeholders $1..$n generados\n"
                "pool.query(`UPDATE t SET x = 1 WHERE id IN (${ph})`, ids);\n"
                "pool.query(`SELECT COUNT(*) FROM jobs WHERE ${baseWhere}`, params); // sql-safe: constantes internas\n",
                encoding="utf-8",
            )
            sql_findings = scan_nextjs_rules(fe)
            sql_targets = [f.target for f in sql_findings if f.check_id == "nextjs_sql_interpolation"]
            self.assertEqual(
                sql_targets,
                ["frontend/lib/sql_sample.ts:1", "frontend/lib/sql_sample.ts:3"],
            )

    def test_threatwatch_git_diff_ignores_test_files_and_keeps_prod_file_target(self):
        from agents.sec_threatwatch import SecThreatwatchAgent

        agent = SecThreatwatchAgent()
        stripe_fake = "sk_live_" + "51AbCdEfGhIjKlMnOpQrStUvWxYz"
        diff_text = (
            "+++ b/backend/tests/test_security_high.py\n"
            f"+key = '{stripe_fake}'\n"
            "+++ b/backend/config_leak.py\n"
            f"+PROD_KEY = '{stripe_fake}'\n"
        )
        findings = agent._scan_git_diff_added_lines(diff_text)
        self.assertEqual(len(findings), 1)
        self.assertIn("git_log_48h:backend/config_leak.py:", findings[0].target)
        self.assertEqual(findings[0].severity, "critical")

    def test_monitor_search_console_entrevistas_schema_contract(self):
        import monitor_search_console as msc

        by_url = {c["url"].replace(msc.BASE_URL, ""): set(c["required_types"]) for c in msc.SCHEMA_CHECKS}
        self.assertEqual(by_url["/entrevistas"], {"CollectionPage", "BreadcrumbList"})
        self.assertEqual(by_url["/entrevistas/react"], {"FAQPage"})

    def test_third_party_discovery_ignores_outbound_social_and_aepd_links(self):
        import tempfile
        from pathlib import Path
        from agents.legal_privacy import _extract_third_party_domains_from_frontend

        with tempfile.TemporaryDirectory() as tmpdir:
            fe = Path(tmpdir) / "frontend"
            (fe / "app").mkdir(parents=True)
            (fe / "components").mkdir(parents=True)
            (fe / "app" / "page.tsx").write_text(
                '<a href="https://t.me/PortalDeTrabajo">Telegram</a>\n'
                '<a href="https://wa.me/?text=hola">WhatsApp</a>\n'
                '<a href="https://www.aepd.es">AEPD</a>\n'
                '<a href="https://www.linkedin.com/sharing/share-offsite/?url=x">LinkedIn</a>\n',
                encoding="utf-8",
            )
            (fe / "components" / "Tracker.tsx").write_text(
                'fetch("https://tracking.example-tracker.com/collect");\n',
                encoding="utf-8",
            )
            domains = _extract_third_party_domains_from_frontend(fe)
            self.assertEqual(domains, {"tracking.example-tracker.com"})

    def test_himalayas_clause_113_compliance_contracts(self):
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[2]
        policy = SOURCES_REGISTRY["himalayas"]
        self.assertFalse(policy.get("allow_jobposting_schema", True))
        self.assertFalse(policy.get("allow_third_party_feeds", True))
        self.assertFalse(policy.get("allow_indexing_api", True))

        idx_src = (repo_root / "backend" / "index_new_jobs.py").read_text(encoding="utf-8")
        self.assertIn("[Fuente: Himalayas]", idx_src)
        self.assertIn("himalayas.app", idx_src)

    def test_legal_sources_ignores_dynamic_current_as_of_date(self):
        import hashlib
        from agents.legal_sources import _normalize_terms_text

        html_day1 = "<html><body><main>Current as of December 9, 2026 Terms and Conditions. Clause 113.</main></body></html>"
        html_day2 = "<html><body><main>Current as of December 11, 2026 Terms and Conditions. Clause 113.</main></body></html>"
        html_changed = "<html><body><main>Current as of December 11, 2026 Terms and Conditions. Clause 113 updated.</main></body></html>"

        t1 = _normalize_terms_text(html_day1)
        t2 = _normalize_terms_text(html_day2)
        t3 = _normalize_terms_text(html_changed)

        self.assertEqual(hashlib.sha256(t1.encode()).hexdigest(), hashlib.sha256(t2.encode()).hexdigest())
        self.assertNotEqual(hashlib.sha256(t2.encode()).hexdigest(), hashlib.sha256(t3.encode()).hexdigest())

    def test_sec_perimeter_retries_transient_502_and_avoids_false_header_findings(self):
        from unittest.mock import patch
        import httpx
        from agents.base import AgentContext
        from agents.sec_perimeter import SecPerimeterAgent

        clean_headers = {
            "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
            "Content-Security-Policy": "default-src 'self'; script-src 'nonce-abc'; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=()",
            "X-Frame-Options": "DENY",
        }
        agent = SecPerimeterAgent()
        ctx = AgentContext(
            conn=None,
            run_id=1,
            agent_key="sec_perimeter",
            trigger_type="manual_admin",
            config={"public_site_url": "https://portalempleoit.com"},
        )

        # 502 transitorio en /admin seguido de 200 OK debe reintentar y no abrir falsos hallazgos en rutas críticas
        responses = [
            httpx.Response(200, headers=clean_headers),
            httpx.Response(502, headers={}),
            httpx.Response(200, headers=clean_headers),
            httpx.Response(200, headers=clean_headers),
            httpx.Response(200, headers=clean_headers),
            httpx.Response(200, headers=clean_headers),
            httpx.Response(200, headers=clean_headers),
        ]
        with patch("httpx.Client.get", side_effect=responses), patch("agents.sec_perimeter.time.sleep"):
            findings, checked = agent._check_http_headers(ctx)
        self.assertEqual(findings, [])
        self.assertIn("http_header_missing", checked)

        # 502 persistente debe abortar el check con RuntimeError en lugar de reportar cabeceras ausentes
        persistent_502 = [httpx.Response(502, headers={}) for _ in range(4)]
        with patch("httpx.Client.get", side_effect=persistent_502), patch("agents.sec_perimeter.time.sleep"):
            with self.assertRaises(RuntimeError):
                agent._check_http_headers(ctx)

    def test_close_missing_cleans_not_needed_telegram_events(self):
        from unittest.mock import patch

        class EventAwareCursor(_MockFindingsCursor):
            def execute(self, sql: str, params=None) -> None:
                norm = " ".join(sql.split()).upper()
                if norm.startswith("SELECT ID, REVIEW_STATUS FROM AGENT_EVENTS"):
                    self._rows = [(294, "not_needed"), (295, "pending")]
                    return
                if norm.startswith("UPDATE AGENT_EVENTS SET REVIEW_STATUS"):
                    self.db.updated_event_params.append(params)
                    return
                super().execute(sql, params)

        class EventAwareDB(InMemoryFindingsDB):
            def __init__(self) -> None:
                super().__init__()
                self.updated_event_params: list = []

            def cursor(self):
                return EventAwareCursor(self)

        db = EventAwareDB()
        sink1 = FindingSink(db, "sec_codeguard", "security", run_id=1, bootstrap=False)
        sink1.report(Finding("nextjs_sql_interpolation", "a.ts:10", "high", "low", "SQLi"))
        sink2 = FindingSink(db, "sec_codeguard", "security", run_id=2, bootstrap=False)
        with patch("agents.seclegal.findings.cleanup_resolved_telegram_messages", return_value=2) as mock_clean:
            closed = sink2.close_missing({"nextjs_sql_interpolation"})

        self.assertEqual(closed, 1)
        self.assertEqual(db.updated_event_params, [(295,)])
        mock_clean.assert_called_once_with(db, [294, 295])

    def test_lssi_monetization_compliance_alerts_when_monetized_without_legal_identity(self):
        from unittest.mock import patch
        from agents.base import AgentContext
        from agents.legal_privacy import LegalPrivacyAgent

        agent = LegalPrivacyAgent()
        ctx = AgentContext(conn=None, run_id=1, agent_key="legal_privacy", trigger_type="schedule", config={})

        # 1) Pre-monetización sin env de pagos/anuncios ni NIF -> 0 hallazgos
        with patch.object(LegalPrivacyAgent, "_load_merged_legal_env", return_value={}):
            findings_pre, checked = agent._check_lssi_monetization_compliance(ctx)
        self.assertEqual(findings_pre, [])
        self.assertIn("lssi_art10_missing", checked)

        # 2) Monetización activa (AdSense) sin NIF/domicilio -> alerta high lssi_art10_missing
        with patch.object(
            LegalPrivacyAgent,
            "_load_merged_legal_env",
            return_value={"NEXT_PUBLIC_ADSENSE_CLIENT_ID": "ca-pub-1234567890123456"},
        ):
            findings_miss, _ = agent._check_lssi_monetization_compliance(ctx)
        self.assertEqual(len(findings_miss), 1)
        self.assertEqual(findings_miss[0].check_id, "lssi_art10_missing")
        self.assertEqual(findings_miss[0].severity, "high")

        # 3) Monetización activa + NIF y domicilio reales -> 0 hallazgos
        with patch.object(
            LegalPrivacyAgent,
            "_load_merged_legal_env",
            return_value={
                "NEXT_PUBLIC_ADSENSE_CLIENT_ID": "ca-pub-1234567890123456",
                "NEXT_PUBLIC_LEGAL_NIF": "99999999X",
                "NEXT_PUBLIC_LEGAL_ADDRESS": "Calle Ejemplo 99, Localidad, España",
            },
        ):
            findings_ok, _ = agent._check_lssi_monetization_compliance(ctx)
        self.assertEqual(findings_ok, [])


if __name__ == "__main__":
    unittest.main()
