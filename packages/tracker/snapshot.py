"""Snapshot creation — stores point-in-time metric snapshots for sparklines."""

from __future__ import annotations

from datetime import datetime, timezone

from packages.api.database import get_db


async def create_snapshots(
    campaign_id: str,
    metrics: list[dict],
) -> None:
    """Create MetricSnapshot records from a list of freshly-pulled metrics.

    Each dict in *metrics* should contain at minimum:
        variant_id, impressions, clicks, spend, ctr

    This is typically called after poll_metrics() returns its results, but
    can also be used independently to back-fill snapshot data.
    """
    now = datetime.now(timezone.utc)

    for m in metrics:
        variant_id = m.get("variant_id") or m.get("variantId")
        if not variant_id:
            continue

        get_db().table("MetricSnapshot").insert({
            "variantId": variant_id,
            "snapshotAt": now.isoformat(),
            "impressions": int(m.get("impressions", 0)),
            "clicks": int(m.get("clicks", 0)),
            "spend": float(m.get("spend", 0.0)),
            "ctr": float(m.get("ctr", 0.0)),
        }).execute()
