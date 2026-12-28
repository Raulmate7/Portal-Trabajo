#!/usr/bin/env python3
"""Auditoría ligera de paridad SEO (sitemap <-> status <-> noindex <-> canonical <-> hreflang).

R3-M06-026: Solo lectura, coste 0,00 EUR (sin LLMs) y cero PII.
Escribe el informe JSON en ${PORTAL_RUNTIME_DIR}/seo_parity_report.json.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import random
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from defusedxml import ElementTree as ET
from pathlib import Path
from typing import Any

DEFAULT_BASE_URL = "http://127.0.0.1:3000"
DEFAULT_HOST_HEADER = "portalempleoit.com"
DEFAULT_CANONICAL_ORIGIN = "https://portalempleoit.com"
BLOCKED_FEED_DOMAINS = ("remotive.com", "workingnomads.com", "himalayas.app")


def get_runtime_report_path() -> Path:
    runtime_dir = os.environ.get("PORTAL_RUNTIME_DIR", "/var/lib/portal_empleo/runtime")
    return Path(runtime_dir) / "seo_parity_report.json"


def _normalize_path(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    path = parsed.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return f"{path}{'?' + parsed.query if parsed.query else ''}"


def _extract_meta_robots(html: str) -> str:
    m = re.search(
        r'<meta\b[^>]*\bname=["\']robots["\'][^>]*\bcontent=["\']([^"\']*)["\']',
        html,
        re.IGNORECASE,
    )
    if not m:
        m = re.search(
            r'<meta\b[^>]*\bcontent=["\']([^"\']*)["\'][^>]*\bname=["\']robots["\']',
            html,
            re.IGNORECASE,
        )
    return m.group(1).strip().lower() if m else ""


def _extract_canonical(html: str) -> str:
    m = re.search(
        r'<link\b[^>]*\brel=["\']canonical["\'][^>]*\bhref=["\']([^"\']+)["\']',
        html,
        re.IGNORECASE,
    )
    if not m:
        m = re.search(
            r'<link\b[^>]*\bhref=["\']([^"\']+)["\'][^>]*\brel=["\']canonical["\']',
            html,
            re.IGNORECASE,
        )
    return m.group(1).strip() if m else ""


def _extract_hreflangs(html: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for tag in re.findall(r'<link\b[^>]*\brel=["\']alternate["\'][^>]*>', html, re.IGNORECASE):
        hl = re.search(r'\bhreflang=["\']([^"\']+)["\']', tag, re.IGNORECASE)
        hr = re.search(r'\bhref=["\']([^"\']+)["\']', tag, re.IGNORECASE)
        if hl and hr:
            out[hl.group(1).lower()] = hr.group(1).strip()
    return out


def parse_sitemap_xml(xml_text: str) -> dict[str, Any]:
    root = ET.fromstring(xml_text)
    tag_name = root.tag.split("}")[-1].lower()
    if tag_name == "sitemapindex":
        locs = [
            el.text.strip()
            for el in root.iter()
            if el.tag.split("}")[-1].lower() == "loc" and el.text and el.text.strip()
        ]
        return {"kind": "index", "sitemaps": locs, "urls": []}

    urls: list[dict[str, Any]] = []
    for url_el in root:
        if url_el.tag.split("}")[-1].lower() != "url":
            continue
        loc = ""
        alternates: dict[str, str] = {}
        for child in url_el:
            cname = child.tag.split("}")[-1].lower()
            if cname == "loc" and child.text:
                loc = child.text.strip()
            elif cname == "link":
                rel = (child.attrib.get("rel") or "").lower()
                hl = (child.attrib.get("hreflang") or "").lower()
                href = (child.attrib.get("href") or "").strip()
                if rel == "alternate" and hl and href:
                    alternates[hl] = href
        if loc:
            urls.append({"loc": loc, "alternates": alternates})
    return {"kind": "urlset", "sitemaps": [], "urls": urls}


def check_feed_tos_compliance(feed_xml: str) -> list[str]:
    low = feed_xml.lower()
    return [dom for dom in BLOCKED_FEED_DOMAINS if dom in low]


def fetch_local(
    base_url: str,
    host_header: str,
    path_and_query: str,
    timeout: float = 8.0,
) -> tuple[int, dict[str, str], str]:
    target = f"{base_url.rstrip('/')}{path_and_query}"
    parsed_target = urllib.parse.urlparse(target)
    if parsed_target.scheme not in ("http", "https") or not parsed_target.netloc:
        raise ValueError(f"Unsupported URL scheme for parity audit: {parsed_target.scheme!r}")
    req = urllib.request.Request(
        target,
        headers={
            "Host": host_header,
            "User-Agent": "PortalSEOParityChecker/1.0 (+internal-audit)",
        },
        method="GET",
    )
    try:
        # Esquema validado explícitamente (solo http/https) y uso interno localhost.
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # nosec B310
            status = int(resp.status)
            headers = {k.lower(): v for k, v in resp.headers.items()}
            body = resp.read(2 * 1024 * 1024).decode("utf-8", errors="replace")
            return status, headers, body
    except urllib.error.HTTPError as exc:
        headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        body = exc.read(512 * 1024).decode("utf-8", errors="replace") if exc.fp else ""
        return int(exc.code), headers, body


def validate_url_entry(
    url: str,
    status: int,
    headers: dict[str, str],
    html: str,
    canonical_origin: str,
) -> list[str]:
    issues: list[str] = []
    if status != 200:
        issues.append(f"http_{status}")
        return issues

    x_robots = (headers.get("x-robots-tag") or "").lower()
    if "noindex" in x_robots:
        issues.append("x_robots_noindex")

    meta_robots = _extract_meta_robots(html)
    if "noindex" in meta_robots:
        issues.append("meta_robots_noindex")

    canonical = _extract_canonical(html)
    expected_path = _normalize_path(url)
    if not canonical:
        issues.append("missing_canonical")
    else:
        canon_norm = _normalize_path(canonical)
        if canon_norm != expected_path:
            issues.append(f"canonical_mismatch:{canon_norm}")
        if canonical.startswith("/") and not canonical.startswith("//"):
            issues.append("relative_canonical")
        elif canonical_origin and not canonical.startswith(canonical_origin):
            issues.append(f"unexpected_canonical_origin:{canonical}")

    hreflangs = _extract_hreflangs(html)
    if hreflangs and "x-default" not in hreflangs:
        issues.append("hreflang_missing_x_default")
    return issues


def run_audit(
    base_url: str = DEFAULT_BASE_URL,
    host_header: str = DEFAULT_HOST_HEADER,
    canonical_origin: str = DEFAULT_CANONICAL_ORIGIN,
    sample_large: int = 15,
    timeout: float = 8.0,
) -> dict[str, Any]:
    checked_at = dt.datetime.now(dt.timezone.utc).isoformat()
    report: dict[str, Any] = {
        "checked_at": checked_at,
        "base_url": base_url,
        "sitemaps": {},
        "feed_tos_violations": [],
        "total_checked": 0,
        "total_failed": 0,
        "failures": [],
    }

    idx_status, _idx_headers, idx_body = fetch_local(base_url, host_header, "/sitemap.xml", timeout)
    if idx_status != 200:
        report["failures"].append({"url": "/sitemap.xml", "issues": [f"http_{idx_status}"]})
        report["total_failed"] = 1
        return report

    parsed_index = parse_sitemap_xml(idx_body)
    full_check_names = {"cities.xml", "editorial.xml", "international.xml", "salaries.xml"}

    for sm_url in parsed_index["sitemaps"]:
        sm_path = _normalize_path(sm_url)
        if sm_path.endswith("sitemap-images.xml") or sm_path.endswith("sitemap-news.xml"):
            st, _, _ = fetch_local(base_url, host_header, sm_path, timeout)
            report["sitemaps"][sm_path] = {"status": st, "checked": 0}
            if st != 200:
                report["failures"].append({"url": sm_path, "issues": [f"http_{st}"]})
            continue

        sm_status, _, sm_body = fetch_local(base_url, host_header, sm_path, timeout)
        if sm_status != 200:
            report["sitemaps"][sm_path] = {"status": sm_status, "checked": 0}
            report["failures"].append({"url": sm_path, "issues": [f"http_{sm_status}"]})
            continue

        parsed_sm = parse_sitemap_xml(sm_body)
        urls = [u["loc"] for u in parsed_sm["urls"]]
        sm_name = sm_path.split("/")[-1].split("?")[0]
        if sm_name in full_check_names:
            targets = urls
        else:
            targets = random.sample(urls, min(sample_large, len(urls))) if urls else []

        sm_fail = 0
        for u in targets:
            p = _normalize_path(u)
            st, hdrs, body = fetch_local(base_url, host_header, p, timeout)
            issues = validate_url_entry(u, st, hdrs, body, canonical_origin)
            report["total_checked"] += 1
            if issues:
                sm_fail += 1
                report["failures"].append({"url": u, "issues": issues})
        report["sitemaps"][sm_path] = {"status": sm_status, "total_urls": len(urls), "checked": len(targets), "failed": sm_fail}

    # Verificar ToS en /feed.xml (sin Remotive, WorkingNomads ni Himalayas)
    feed_status, _, feed_body = fetch_local(base_url, host_header, "/feed.xml", timeout)
    if feed_status == 200:
        violations = check_feed_tos_compliance(feed_body)
        report["feed_tos_violations"] = violations
        if violations:
            report["failures"].append({"url": "/feed.xml", "issues": [f"tos_leak:{d}" for d in violations]})
    else:
        report["failures"].append({"url": "/feed.xml", "issues": [f"http_{feed_status}"]})

    report["total_failed"] = len(report["failures"])
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Auditoría de paridad SEO local (solo lectura).")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--host-header", default=DEFAULT_HOST_HEADER)
    parser.add_argument("--canonical-origin", default=DEFAULT_CANONICAL_ORIGIN)
    parser.add_argument("--sample-large", type=int, default=15)
    parser.add_argument("--timeout", type=float, default=8.0)
    parser.add_argument("--output", default=str(get_runtime_report_path()))
    args = parser.parse_args()

    report = run_audit(
        base_url=args.base_url,
        host_header=args.host_header,
        canonical_origin=args.canonical_origin,
        sample_large=args.sample_large,
        timeout=args.timeout,
    )

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(
        f"SEO parity audit: checked={report['total_checked']} "
        f"failed={report['total_failed']} report={out_path}"
    )
    return 0 if report["total_failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
