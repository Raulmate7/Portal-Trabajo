from pathlib import Path
import sys

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import check_seo_parity as parity


def test_parse_sitemap_index_and_urlset():
    idx_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>https://portalempleoit.com/sitemaps/editorial.xml</loc></sitemap>
      <sitemap><loc>https://portalempleoit.com/sitemaps/international.xml</loc></sitemap>
    </sitemapindex>"""
    parsed_idx = parity.parse_sitemap_xml(idx_xml)
    assert parsed_idx["kind"] == "index"
    assert len(parsed_idx["sitemaps"]) == 2

    urlset_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
            xmlns:xhtml="http://www.w3.org/1999/xhtml">
      <url>
        <loc>https://portalempleoit.com/en/trabajos/react</loc>
        <xhtml:link rel="alternate" hreflang="es-ES" href="https://portalempleoit.com/trabajos/react" />
        <xhtml:link rel="alternate" hreflang="x-default" href="https://portalempleoit.com/trabajos/react" />
      </url>
    </urlset>"""
    parsed_urls = parity.parse_sitemap_xml(urlset_xml)
    assert parsed_urls["kind"] == "urlset"
    assert parsed_urls["urls"][0]["loc"] == "https://portalempleoit.com/en/trabajos/react"
    assert parsed_urls["urls"][0]["alternates"]["x-default"] == "https://portalempleoit.com/trabajos/react"


def test_validate_url_entry_detects_noindex_and_canonical_mismatch():
    html_ok = """
    <html><head>
      <link rel="canonical" href="https://portalempleoit.com/trabajos/react" />
      <link rel="alternate" hreflang="es-ES" href="https://portalempleoit.com/trabajos/react" />
      <link rel="alternate" hreflang="x-default" href="https://portalempleoit.com/trabajos/react" />
    </head></html>
    """
    assert parity.validate_url_entry(
        "https://portalempleoit.com/trabajos/react",
        200,
        {},
        html_ok,
        "https://portalempleoit.com",
    ) == []

    html_bad = """
    <html><head>
      <meta name="robots" content="noindex, follow" />
      <link rel="canonical" href="https://portalempleoit.com/trabajo-madrid" />
    </head></html>
    """
    issues = parity.validate_url_entry(
        "https://portalempleoit.com/trabajos/informatica-tecnologia-en-madrid",
        200,
        {"x-robots-tag": "noindex"},
        html_bad,
        "https://portalempleoit.com",
    )
    assert "x_robots_noindex" in issues
    assert "meta_robots_noindex" in issues
    assert any(i.startswith("canonical_mismatch:") for i in issues)


def test_check_feed_tos_compliance():
    assert parity.check_feed_tos_compliance("<rss><channel><item><link>https://portalempleoit.com/job/1</link></item></channel></rss>") == []
    violations = parity.check_feed_tos_compliance("<rss><channel><item>https://remotive.com/remote-jobs/1</item></channel></rss>")
    assert violations == ["remotive.com"]


def test_parse_sitemap_xml_blocks_xxe_and_fetch_local_rejects_bad_scheme():
    import pytest
    from defusedxml.common import EntitiesForbidden

    xxe = """<?xml version="1.0"?>
    <!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
    <urlset><url><loc>&xxe;</loc></url></urlset>"""
    with pytest.raises(EntitiesForbidden):
        parity.parse_sitemap_xml(xxe)

    with pytest.raises(ValueError, match="Unsupported URL scheme"):
        parity.fetch_local("file:///etc", "portalempleoit.com", "/passwd")
