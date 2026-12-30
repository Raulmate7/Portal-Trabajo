import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from logic.job_feed_provider import DisabledJobFeedProvider, get_active_backfill_provider


def test_backfill_provider_disabled_by_default(monkeypatch):
    monkeypatch.delenv("ENABLE_BACKFILL_FEEDS", raising=False)
    provider = get_active_backfill_provider()
    assert isinstance(provider, DisabledJobFeedProvider)
    assert provider.is_enabled() is False
    assert provider.fetch_backfill_jobs(query="python", location="madrid") == []
