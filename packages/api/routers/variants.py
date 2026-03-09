"""Variant listing, detail, and generation endpoints."""

import json
import logging
import time
from typing import Optional

import anthropic
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from ..database import get_db
from ..config import settings

logger = logging.getLogger(__name__)

router = APIRouter(tags=["variants"])

CLAUDE_MODEL = "claude-sonnet-4-20250514"
MAX_CREATIVES_PER_BATCH = 10  # Limit to avoid timeout


class VariantGenerateRequest(BaseModel):
    dimension: str = "COPY"
    count: int = 3


@router.get("/campaigns/{campaign_id}/variants")
async def list_variants(campaign_id: str) -> list[dict]:
    """List all variants for a campaign, including latest metrics."""
    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    variants_resp = get_db().table("Variant").select("*").eq("campaignId", campaign_id).order("createdAt").execute()
    return variants_resp.data


@router.get("/variants/{variant_id}")
async def get_variant(variant_id: str) -> dict:
    """Get a single variant with its full metric history."""
    response = get_db().table("Variant").select("*").eq("id", variant_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Variant not found")

    variant = response.data

    metrics_resp = get_db().table("Metric").select("*").eq("variantId", variant_id).order("pulledAt").execute()
    variant["metrics"] = metrics_resp.data

    snapshots_resp = get_db().table("MetricSnapshot").select("*").eq("variantId", variant_id).order("snapshotAt").execute()
    variant["snapshots"] = snapshots_resp.data

    return variant


@router.delete("/variants/{variant_id}")
async def delete_variant(variant_id: str) -> dict:
    """Delete a single variant and its associated metrics/snapshots."""
    response = get_db().table("Variant").select("id").eq("id", variant_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Variant not found")

    get_db().table("MetricSnapshot").delete().eq("variantId", variant_id).execute()
    get_db().table("Metric").delete().eq("variantId", variant_id).execute()
    get_db().table("Variant").delete().eq("id", variant_id).execute()
    return {"deleted": variant_id}


@router.delete("/campaigns/{campaign_id}/variants")
async def delete_all_variants(campaign_id: str) -> dict:
    """Delete all variants (and their metrics) for a campaign."""
    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    variants_resp = get_db().table("Variant").select("id").eq("campaignId", campaign_id).execute()
    variant_ids = [v["id"] for v in variants_resp.data]

    if variant_ids:
        for vid in variant_ids:
            get_db().table("MetricSnapshot").delete().eq("variantId", vid).execute()
            get_db().table("Metric").delete().eq("variantId", vid).execute()
        get_db().table("Variant").delete().eq("campaignId", campaign_id).execute()

    # Also clean up stat tests and reports since variants are gone
    get_db().table("StatTest").delete().eq("campaignId", campaign_id).execute()
    get_db().table("Report").delete().eq("campaignId", campaign_id).execute()

    return {"deleted_count": len(variant_ids)}


def _call_claude(campaign: dict, creative: dict, dimension: str, count: int) -> list[dict]:
    """Call Claude API to generate ad copy variants for a single creative."""

    system_prompt = (
        "You are an expert ad copywriter and creative strategist. "
        "Generate compelling ad copy variants for A/B testing. "
        "Each variant should be meaningfully different while staying on-brand. "
        "Return ONLY a valid JSON array, no markdown, no explanation."
    )

    original_copy = creative.get("copyText") or "No original copy available"
    original_cta = creative.get("ctaText") or "Shop Now"
    visual_desc = creative.get("visualDescription") or ""
    transcript = creative.get("transcript") or ""

    # Build rich context sections
    context_sections = f"""Campaign: {campaign['name']}
Description: {campaign.get('description') or 'N/A'}
Platform: {campaign['platform']}
Asset: {creative['fileName']} ({creative['assetType']})
Original ad copy: {original_copy}
Original CTA: {original_cta}"""

    if visual_desc:
        context_sections += f"\n\nVisual Analysis of the creative:\n{visual_desc}"

    if transcript:
        context_sections += f"\n\nAudio Transcript from the video:\n{transcript}"

    user_prompt = f"""Generate {count} ad copy variants for A/B testing.

{context_sections}

Dimension to vary: {dimension}

{"Use the visual analysis and transcript above to deeply understand the creative content. " if (visual_desc or transcript) else ""}Write copy that complements what is shown/said in the creative.

Return a JSON array of {count} objects, each with these fields:
- "label": Short descriptive label for this variant (e.g. "Urgency Hook", "Social Proof")
- "generatedCopy": The full ad body copy (2-4 sentences)
- "generatedCta": Call-to-action button text (2-5 words)
- "audienceAngle": Who this variant targets (1 sentence)
- "toneDescription": The tone/style used (1-3 words like "Playful", "Professional", "Urgent")

Make each variant distinct in approach. Consider different emotional hooks, value propositions, and audience angles."""

    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)

    message = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=2048,
        system=system_prompt,
        messages=[{"role": "user", "content": user_prompt}],
    )

    # Extract text content
    raw = message.content[0].text.strip()

    # Strip markdown code fences if present
    if raw.startswith("```"):
        lines = raw.split("\n")
        # Remove first line (```json) and last line (```)
        lines = [l for l in lines[1:] if not l.strip().startswith("```")]
        raw = "\n".join(lines)

    variants = json.loads(raw)

    if not isinstance(variants, list):
        raise ValueError(f"Expected JSON array, got {type(variants)}")

    return variants[:count]


def _generate_placeholder_variants(creative: dict, dimension: str, count: int) -> list[dict]:
    """Generate placeholder variants when no API key is configured."""
    placeholders = []
    angles = ["Urgency Hook", "Social Proof", "Value Focus", "Emotional Appeal", "FOMO"]
    tones = ["Urgent", "Friendly", "Professional", "Playful", "Bold"]

    for i in range(count):
        placeholders.append({
            "label": f"{angles[i % len(angles)]} — {creative['fileName']}",
            "generatedCopy": f"[Placeholder] Variant {i+1} copy for {creative['fileName']}. Add ANTHROPIC_API_KEY to generate real ad copy.",
            "generatedCta": "Shop Now",
            "audienceAngle": f"Variant {i+1} audience angle",
            "toneDescription": tones[i % len(tones)],
        })
    return placeholders


def _sse_event(event: str, data: dict) -> str:
    """Format a Server-Sent Event."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.post("/campaigns/{campaign_id}/variants/generate")
async def generate_variants(
    campaign_id: str,
    body: VariantGenerateRequest,
):
    """Generate ad copy variants using Claude API with real-time SSE progress."""
    # Validate campaign exists before streaming
    response = get_db().table("Campaign").select("*").eq("id", campaign_id).single().execute()
    campaign = response.data
    if campaign is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    creatives_resp = get_db().table("Creative").select("*").eq("campaignId", campaign_id).limit(MAX_CREATIVES_PER_BATCH).execute()
    creatives = creatives_resp.data
    if not creatives:
        raise HTTPException(status_code=400, detail="No creatives found — upload assets first")

    has_api_key = bool(settings.ANTHROPIC_API_KEY)

    def stream():
        budget_share = round(1.0 / (body.count + 1), 4)
        total = len(creatives)

        yield _sse_event("start", {
            "total_creatives": total,
            "dimension": body.dimension,
            "count": body.count,
            "using_claude": has_api_key,
        })

        all_controls: list[dict] = []
        all_test_variants: list[dict] = []

        for idx, creative in enumerate(creatives):
            creative_name = creative["fileName"]

            # Check for existing control
            yield _sse_event("progress", {
                "step": "checking_control",
                "creative_index": idx + 1,
                "total_creatives": total,
                "creative_name": creative_name,
                "message": f"Checking control for {creative_name}...",
            })

            existing_resp = (
                get_db().table("Variant").select("id")
                .eq("campaignId", campaign_id)
                .eq("creativeId", creative["id"])
                .eq("isControl", True)
                .limit(1).execute()
            )

            if not existing_resp.data:
                all_controls.append({
                    "campaignId": campaign_id,
                    "creativeId": creative["id"],
                    "label": f"Control — {creative_name}",
                    "dimension": body.dimension,
                    "isControl": True,
                    "generatedCopy": creative.get("copyText"),
                    "generatedCta": creative.get("ctaText"),
                    "budgetShare": budget_share,
                })
                yield _sse_event("progress", {
                    "step": "control_created",
                    "creative_index": idx + 1,
                    "total_creatives": total,
                    "creative_name": creative_name,
                    "message": f"Control variant queued for {creative_name}",
                })

            # Generate variants
            yield _sse_event("progress", {
                "step": "calling_claude",
                "creative_index": idx + 1,
                "total_creatives": total,
                "creative_name": creative_name,
                "message": f"{'Calling Claude API' if has_api_key else 'Generating placeholders'} for {creative_name} ({idx+1}/{total})...",
            })

            if has_api_key:
                try:
                    t0 = time.time()
                    claude_variants = _call_claude(campaign, creative, body.dimension, body.count)
                    elapsed = round(time.time() - t0, 1)
                    yield _sse_event("progress", {
                        "step": "claude_done",
                        "creative_index": idx + 1,
                        "total_creatives": total,
                        "creative_name": creative_name,
                        "message": f"Claude generated {len(claude_variants)} variants for {creative_name} in {elapsed}s",
                        "variants_generated": len(claude_variants),
                    })
                except Exception as e:
                    logger.error(f"Claude API error for creative {creative['id']}: {e}")
                    claude_variants = _generate_placeholder_variants(creative, body.dimension, body.count)
                    yield _sse_event("progress", {
                        "step": "claude_error",
                        "creative_index": idx + 1,
                        "total_creatives": total,
                        "creative_name": creative_name,
                        "message": f"Claude error for {creative_name}: {str(e)[:100]}. Using placeholders.",
                        "error": True,
                    })
            else:
                claude_variants = _generate_placeholder_variants(creative, body.dimension, body.count)

            for i, cv in enumerate(claude_variants):
                all_test_variants.append({
                    "campaignId": campaign_id,
                    "creativeId": creative["id"],
                    "label": cv.get("label", f"Variant {i+1}") + f" — {creative_name}",
                    "dimension": body.dimension,
                    "isControl": False,
                    "generatedCopy": cv.get("generatedCopy"),
                    "generatedCta": cv.get("generatedCta"),
                    "audienceAngle": cv.get("audienceAngle"),
                    "toneDescription": cv.get("toneDescription"),
                    "claudeModel": CLAUDE_MODEL if has_api_key else None,
                    "budgetShare": budget_share,
                })

        # Batch insert
        created = []
        if all_controls:
            yield _sse_event("progress", {
                "step": "inserting_controls",
                "message": f"Saving {len(all_controls)} control variants to database...",
            })
            resp = get_db().table("Variant").insert(all_controls).execute()
            created.extend(resp.data)

        if all_test_variants:
            yield _sse_event("progress", {
                "step": "inserting_variants",
                "message": f"Saving {len(all_test_variants)} test variants to database...",
            })
            resp = get_db().table("Variant").insert(all_test_variants).execute()
            created.extend(resp.data)

        # Create job record
        job_resp = get_db().table("Job").insert({
            "campaignId": campaign_id,
            "type": "generate_variants",
            "status": "SUCCESS" if has_api_key else "PENDING",
            "payload": json.dumps({
                "dimension": body.dimension,
                "count": body.count,
                "creatives_processed": len(creatives),
                "variants_created": len(created),
                "used_claude": has_api_key,
            }),
        }).execute()

        yield _sse_event("done", {
            "message": f"Done! Created {len(created)} variants across {total} creatives.",
            "controls_created": len(all_controls),
            "test_variants_created": len(all_test_variants),
            "total_created": len(created),
            "used_claude": has_api_key,
        })

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
