"""Metric polling — pulls live metrics from ad platforms (or mocks)."""

from __future__ import annotations

import random
from datetime import datetime, timezone
from typing import Any

from packages.api.database import get_db


# ---------------------------------------------------------------------------
# Mock adapter — returns synthetic metrics when dry_run=True
# ---------------------------------------------------------------------------

def _mock_metrics(variant_id: str, platform_ad_id: str | None) -> dict[str, Any]:
    """Generate plausible random metrics for testing."""
    impressions = random.randint(500, 10_000)
    clicks = random.randint(int(impressions * 0.01), int(impressions * 0.08))
    conversions = random.randint(0, max(1, clicks // 5))
    spend = round(random.uniform(5.0, 200.0), 2)
    ctr = round(clicks / impressions * 100.0, 4) if impressions else 0.0
    cpm = round(spend / impressions * 1000.0, 4) if impressions else 0.0
    cpc = round(spend / clicks, 4) if clicks else 0.0

    return {
        "variantId": variant_id,
        "platformAdId": platform_ad_id,
        "impressions": impressions,
        "clicks": clicks,
        "spend": spend,
        "conversions": conversions,
        "ctr": ctr,
        "cpm": cpm,
        "cpc": cpc,
    }


# ---------------------------------------------------------------------------
# Platform adapter registry (extensible)
# ---------------------------------------------------------------------------

_PLATFORM_ADAPTERS: dict[str, Any] = {}
"""Map of platform name -> adapter instance. Populated at runtime."""


def register_adapter(platform: str, adapter: Any) -> None:
    """Register a live platform adapter (e.g. Meta, Google)."""
    _PLATFORM_ADAPTERS[platform] = adapter


# ---------------------------------------------------------------------------
# Core poller
# ---------------------------------------------------------------------------

async def poll_metrics(
    campaign_id: str,
    dry_run: bool = True,
) -> list[dict]:
    """Pull the latest metrics for every active variant in a campaign.

    When *dry_run* is True (the default), mock data is generated instead of
    hitting a live ad-platform API.

    Steps:
        1. Get all active variants for the campaign.
        2. Group variants by platform.
        3. For each platform, use the appropriate adapter (or mock).
        4. Store each result as a Metric row via Supabase.
        5. Create a MetricSnapshot for sparkline data.
        6. Return the list of new metric dicts.
    """
    variants_resp = get_db().table("Variant").select("*").eq("campaignId", campaign_id).in_("status", ["ACTIVE", "PENDING"]).execute()
    variants = variants_resp.data

    if not variants:
        return []

    # Group by platform
    by_platform: dict[str, list] = {}
    for v in variants:
        plat = v.get("platform") or "MOCK"
        by_platform.setdefault(plat, []).append(v)

    new_metrics: list[dict] = []
    now = datetime.now(timezone.utc)

    for platform, platform_variants in by_platform.items():
        adapter = None if dry_run else _PLATFORM_ADAPTERS.get(platform)

        for variant in platform_variants:
            if dry_run or adapter is None:
                raw = _mock_metrics(variant["id"], variant.get("platformAdId"))
            else:
                # Live adapter call — adapters must expose pull_metrics(ad_id)
                raw = await adapter.pull_metrics(variant.get("platformAdId"))

            # 4. Persist as Metric row
            metric_resp = get_db().table("Metric").insert({
                "variantId": variant["id"],
                "platform": platform,
                "pulledAt": now.isoformat(),
                "impressions": raw["impressions"],
                "clicks": raw["clicks"],
                "spend": raw["spend"],
                "conversions": raw["conversions"],
                "ctr": raw["ctr"],
                "cpm": raw["cpm"],
                "cpc": raw.get("cpc"),
            }).execute()

            metric_record = metric_resp.data[0]

            # 5. Create MetricSnapshot for sparkline data
            get_db().table("MetricSnapshot").insert({
                "variantId": variant["id"],
                "snapshotAt": now.isoformat(),
                "impressions": raw["impressions"],
                "clicks": raw["clicks"],
                "spend": raw["spend"],
                "ctr": raw["ctr"],
            }).execute()

            new_metrics.append({
                "metric_id": metric_record["id"],
                "variant_id": variant["id"],
                "variant_label": variant["label"],
                "platform": platform,
                **raw,
                "pulled_at": now.isoformat(),
            })

    return new_metrics
