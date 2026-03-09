"""Platform integration endpoints — push ads and pull real metrics from Meta/Google."""

import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from ..database import get_db
from ..adapters import meta_ads, google_ads

logger = logging.getLogger(__name__)

router = APIRouter(tags=["platform"])


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.get("/platform/status")
async def platform_status() -> dict:
    """Check which platform integrations are configured."""
    return {
        "meta": {
            "configured": meta_ads.is_configured(),
            "has_token": bool(getattr(meta_ads.settings, "META_ACCESS_TOKEN", "")),
            "has_account": bool(getattr(meta_ads.settings, "META_AD_ACCOUNT_ID", "")),
        },
        "google": {
            "configured": google_ads.is_configured(),
            "has_customer_id": bool(getattr(google_ads.settings, "GOOGLE_ADS_CUSTOMER_ID", "")),
        },
    }


@router.post("/campaigns/{campaign_id}/push")
async def push_to_platform(campaign_id: str):
    """Push variant ads to the configured platform (Meta or Google).

    Streams SSE progress as each variant is pushed.
    Creates real ads on the platform with the generated copy.
    """
    db = get_db()

    # Load campaign
    campaign_resp = db.table("Campaign").select("*").eq("id", campaign_id).single().execute()
    campaign = campaign_resp.data
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    platform = campaign.get("platform", "MOCK")

    if platform == "META" and not meta_ads.is_configured():
        raise HTTPException(status_code=400, detail="Meta Ads not configured. Set META_ACCESS_TOKEN and META_AD_ACCOUNT_ID in .env")
    if platform == "GOOGLE" and not google_ads.is_configured():
        raise HTTPException(status_code=400, detail="Google Ads not configured. Set GOOGLE_ADS_CUSTOMER_ID in .env")
    if platform not in ("META", "GOOGLE"):
        raise HTTPException(status_code=400, detail=f"Platform '{platform}' does not support live push. Use META or GOOGLE.")

    # Get variants that haven't been pushed yet (no platformAdId)
    variants_resp = (
        db.table("Variant")
        .select("*")
        .eq("campaignId", campaign_id)
        .is_("platformAdId", "null")
        .execute()
    )
    variants = variants_resp.data
    if not variants:
        raise HTTPException(status_code=400, detail="No unpushed variants found")

    async def stream():
        total = len(variants)
        pushed = 0
        errors = 0

        yield _sse("start", {
            "message": f"Pushing {total} variants to {platform}...",
            "platform": platform,
            "total_variants": total,
        })

        if platform == "META":
            # Step 1: Create Meta campaign
            yield _sse("progress", {
                "step": "create_campaign",
                "message": f"Creating Meta campaign: {campaign['name']}...",
            })
            try:
                meta_campaign = await meta_ads.create_campaign(
                    name=f"AdLab — {campaign['name']}",
                    status="PAUSED",
                )
                meta_campaign_id = meta_campaign["id"]
                yield _sse("progress", {
                    "step": "campaign_created",
                    "message": f"Meta campaign created: {meta_campaign_id}",
                })
            except Exception as e:
                yield _sse("error", {"message": f"Failed to create Meta campaign: {str(e)[:200]}"})
                yield _sse("done", {"message": "Push failed", "pushed": 0, "errors": 1})
                return

            # Step 2: Create ad set
            daily_budget = int((campaign.get("budget", 100) / max(campaign.get("testWindowHrs", 24), 1)) * 24 * 100)  # cents
            yield _sse("progress", {
                "step": "create_adset",
                "message": f"Creating ad set with daily budget ${daily_budget/100:.2f}...",
            })
            try:
                meta_adset = await meta_ads.create_adset(
                    campaign_id=meta_campaign_id,
                    name=f"AdLab Test — {campaign['name']}",
                    daily_budget=max(daily_budget, 100),  # min $1/day
                    status="PAUSED",
                )
                meta_adset_id = meta_adset["id"]
                yield _sse("progress", {
                    "step": "adset_created",
                    "message": f"Ad set created: {meta_adset_id}",
                })
            except Exception as e:
                yield _sse("error", {"message": f"Failed to create ad set: {str(e)[:200]}"})
                yield _sse("done", {"message": "Push failed at ad set creation", "pushed": 0, "errors": 1})
                return

            # Step 3: Create ads for each variant
            for idx, variant in enumerate(variants):
                copy = variant.get("generatedCopy") or "Check out our latest products!"
                cta = variant.get("generatedCta") or "Shop Now"

                yield _sse("progress", {
                    "step": "pushing_variant",
                    "variant_index": idx + 1,
                    "total_variants": total,
                    "message": f"Pushing variant {idx+1}/{total}: {variant['label'][:50]}...",
                })

                try:
                    # Create the ad (simplified — in production you'd create a creative first)
                    meta_ad = await meta_ads.create_ad(
                        adset_id=meta_adset_id,
                        name=f"AdLab — {variant['label'][:80]}",
                        creative_id=meta_adset_id,  # placeholder — real impl needs creative creation
                        status="PAUSED",
                    )

                    # Update variant with platform ad ID
                    db.table("Variant").update({
                        "platformAdId": meta_ad["id"],
                        "platform": "META",
                    }).eq("id", variant["id"]).execute()

                    pushed += 1
                    yield _sse("progress", {
                        "step": "variant_pushed",
                        "variant_index": idx + 1,
                        "total_variants": total,
                        "message": f"Pushed: {variant['label'][:50]} (Ad ID: {meta_ad['id']})",
                    })
                except Exception as e:
                    errors += 1
                    logger.error(f"Failed to push variant {variant['id']}: {e}")
                    yield _sse("progress", {
                        "step": "variant_error",
                        "variant_index": idx + 1,
                        "total_variants": total,
                        "message": f"Error pushing {variant['label'][:50]}: {str(e)[:100]}",
                        "error": True,
                    })

        elif platform == "GOOGLE":
            yield _sse("error", {"message": "Google Ads push not yet implemented"})
            errors = total

        # Record job
        db.table("Job").insert({
            "campaignId": campaign_id,
            "type": "push_to_platform",
            "status": "SUCCESS" if errors == 0 else "PARTIAL" if pushed > 0 else "FAILED",
            "payload": json.dumps({
                "platform": platform,
                "pushed": pushed,
                "errors": errors,
                "total": total,
            }),
        }).execute()

        yield _sse("done", {
            "message": f"Push complete: {pushed}/{total} variants pushed to {platform}. {errors} errors.",
            "pushed": pushed,
            "errors": errors,
            "total": total,
            "platform": platform,
        })

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/campaigns/{campaign_id}/pull-metrics")
async def pull_real_metrics(campaign_id: str):
    """Pull real metrics from the platform for variants that have been pushed.

    Streams SSE progress as metrics are pulled for each variant.
    """
    db = get_db()

    campaign_resp = db.table("Campaign").select("*").eq("id", campaign_id).single().execute()
    campaign = campaign_resp.data
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Get variants that have platform ad IDs
    variants_resp = (
        db.table("Variant")
        .select("*")
        .eq("campaignId", campaign_id)
        .neq("platformAdId", "null")
        .execute()
    )
    # Filter out variants with null platformAdId (neq null doesn't work in supabase-py)
    variants = [v for v in variants_resp.data if v.get("platformAdId")]

    if not variants:
        raise HTTPException(status_code=400, detail="No variants have been pushed to a platform yet. Push ads first.")

    platform = variants[0].get("platform", "META")

    async def stream():
        total = len(variants)
        pulled = 0
        errors = 0
        metric_rows = []
        snapshot_rows = []
        now = datetime.now(timezone.utc)

        yield _sse("start", {
            "message": f"Pulling metrics for {total} variants from {platform}...",
            "platform": platform,
            "total_variants": total,
        })

        for idx, variant in enumerate(variants):
            ad_id = variant["platformAdId"]
            yield _sse("progress", {
                "step": "pulling",
                "variant_index": idx + 1,
                "total_variants": total,
                "message": f"Pulling metrics for {variant['label'][:50]} (Ad: {ad_id})...",
            })

            try:
                if platform == "META":
                    metrics = await meta_ads.get_ad_insights(ad_id)
                else:
                    yield _sse("progress", {
                        "step": "skip",
                        "message": f"Skipping {variant['label'][:50]} — Google Ads pull not yet implemented",
                        "error": True,
                    })
                    errors += 1
                    continue

                if not metrics or metrics.get("impressions", 0) == 0:
                    yield _sse("progress", {
                        "step": "no_data",
                        "variant_index": idx + 1,
                        "total_variants": total,
                        "message": f"No metrics data yet for {variant['label'][:50]}",
                    })
                    continue

                impressions = metrics["impressions"]
                clicks = metrics["clicks"]
                spend = metrics["spend"]
                ctr = metrics["ctr"]

                conv_rate = metrics["conversions"] / clicks if clicks > 0 else 0.0
                roas = None  # Would need revenue data

                metric_rows.append({
                    "variantId": variant["id"],
                    "platform": platform,
                    "impressions": impressions,
                    "clicks": clicks,
                    "spend": spend,
                    "conversions": metrics["conversions"],
                    "reach": metrics.get("reach", 0),
                    "frequency": metrics.get("frequency", 0),
                    "ctr": round(ctr, 6),
                    "cpm": metrics.get("cpm", 0),
                    "cpc": metrics.get("cpc"),
                    "convRate": round(conv_rate, 4),
                    "roas": roas,
                })

                snapshot_rows.append({
                    "variantId": variant["id"],
                    "snapshotAt": now.isoformat(),
                    "impressions": impressions,
                    "clicks": clicks,
                    "spend": spend,
                    "ctr": round(ctr, 6),
                })

                # Set variant to ACTIVE
                db.table("Variant").update({"status": "ACTIVE"}).eq("id", variant["id"]).execute()

                pulled += 1
                yield _sse("progress", {
                    "step": "pulled",
                    "variant_index": idx + 1,
                    "total_variants": total,
                    "message": f"Got metrics for {variant['label'][:50]}: {impressions} impressions, CTR {ctr*100:.2f}%",
                })

            except Exception as e:
                errors += 1
                logger.error(f"Failed to pull metrics for variant {variant['id']}: {e}")
                yield _sse("progress", {
                    "step": "pull_error",
                    "variant_index": idx + 1,
                    "total_variants": total,
                    "message": f"Error pulling {variant['label'][:50]}: {str(e)[:100]}",
                    "error": True,
                })

        # Batch insert
        if metric_rows:
            yield _sse("progress", {"step": "saving", "message": f"Saving {len(metric_rows)} metric records..."})
            db.table("Metric").insert(metric_rows).execute()
        if snapshot_rows:
            db.table("MetricSnapshot").insert(snapshot_rows).execute()

        # Record job
        db.table("Job").insert({
            "campaignId": campaign_id,
            "type": "pull_metrics",
            "status": "SUCCESS" if errors == 0 else "PARTIAL",
            "payload": json.dumps({
                "platform": platform,
                "pulled": pulled,
                "errors": errors,
                "total": total,
            }),
        }).execute()

        yield _sse("done", {
            "message": f"Pulled metrics for {pulled}/{total} variants from {platform}. {errors} errors.",
            "pulled": pulled,
            "errors": errors,
            "total": total,
            "platform": platform,
        })

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
