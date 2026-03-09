"""Metric retrieval endpoints — time-series, snapshots, and summaries."""

from fastapi import APIRouter, HTTPException

from ..database import get_db

router = APIRouter(tags=["metrics"])


@router.get("/variants/{variant_id}/metrics")
async def get_variant_metrics(variant_id: str) -> list[dict]:
    """Return the full time-series of metrics for a variant."""
    response = get_db().table("Variant").select("id").eq("id", variant_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Variant not found")

    metrics_resp = get_db().table("Metric").select("*").eq("variantId", variant_id).order("pulledAt").execute()
    return metrics_resp.data


@router.get("/variants/{variant_id}/snapshots")
async def get_variant_snapshots(variant_id: str) -> list[dict]:
    """Return hourly metric snapshots for sparkline charts."""
    response = get_db().table("Variant").select("id").eq("id", variant_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Variant not found")

    snapshots_resp = get_db().table("MetricSnapshot").select("*").eq("variantId", variant_id).order("snapshotAt").execute()
    return snapshots_resp.data


@router.get("/campaigns/{campaign_id}/metrics/summary")
async def get_campaign_metrics_summary(campaign_id: str) -> list[dict]:
    """Aggregated latest metrics per variant in a campaign."""
    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    variants_resp = get_db().table("Variant").select("*, Creative(*)").eq("campaignId", campaign_id).order("createdAt").execute()

    summary = []
    for v in variants_resp.data:
        creative = v.get("Creative")
        # Fetch latest metric
        metrics_resp = get_db().table("Metric").select("*").eq("variantId", v["id"]).order("pulledAt", desc=True).limit(1).execute()
        latest = metrics_resp.data[0] if metrics_resp.data else None

        summary.append({
            "variantId": v["id"],
            "label": v["label"],
            "isControl": v["isControl"],
            "status": v["status"],
            "dimension": v["dimension"],
            "creativeName": creative["fileName"] if creative else None,
            "impressions": latest["impressions"] if latest else 0,
            "clicks": latest["clicks"] if latest else 0,
            "spend": latest["spend"] if latest else 0.0,
            "conversions": latest["conversions"] if latest else 0,
            "ctr": latest["ctr"] if latest else 0.0,
            "cpm": latest["cpm"] if latest else 0.0,
            "cpc": latest.get("cpc") if latest else None,
            "roas": latest.get("roas") if latest else None,
        })

    return summary
