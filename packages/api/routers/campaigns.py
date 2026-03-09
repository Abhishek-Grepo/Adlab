"""Campaign CRUD and launch endpoints."""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..database import get_db
from ..config import settings

router = APIRouter(prefix="/campaigns", tags=["campaigns"])


# ---------------------------------------------------------------------------
# Request / Response schemas
# ---------------------------------------------------------------------------

class CampaignCreate(BaseModel):
    name: str
    description: Optional[str] = None
    budget: float
    currency: str = "INR"
    platform: str = "META"
    dryRun: bool = True
    testWindowHrs: int = 72
    minImpressions: int = 1000


class CampaignUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    budget: Optional[float] = None
    currency: Optional[str] = None
    platform: Optional[str] = None
    dryRun: Optional[bool] = None
    testWindowHrs: Optional[int] = None
    minImpressions: Optional[int] = None


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("")
async def create_campaign(body: CampaignCreate) -> dict:
    """Create a new campaign, auto-assigning the default workspace."""

    # Ensure a default workspace exists (upsert)
    get_db().table("Workspace").upsert({
        "id": settings.DEFAULT_WORKSPACE_ID,
        "name": "Default Workspace",
    }).execute()

    campaign = get_db().table("Campaign").insert({
        "workspaceId": settings.DEFAULT_WORKSPACE_ID,
        "name": body.name,
        "description": body.description,
        "budget": body.budget,
        "currency": body.currency,
        "platform": body.platform,
        "dryRun": body.dryRun,
        "testWindowHrs": body.testWindowHrs,
        "minImpressions": body.minImpressions,
    }).execute()

    return campaign.data[0]


@router.get("")
async def list_campaigns() -> list[dict]:
    """List all campaigns ordered by creation date (newest first)."""
    response = get_db().table("Campaign").select("*").order("createdAt", desc=True).execute()
    campaigns = response.data

    # Attach counts of creatives and variants for each campaign
    for c in campaigns:
        creatives_count = get_db().table("Creative").select("id", count="exact").eq("campaignId", c["id"]).execute()
        variants_count = get_db().table("Variant").select("id", count="exact").eq("campaignId", c["id"]).execute()
        c["_count"] = {
            "creatives": creatives_count.count or 0,
            "variants": variants_count.count or 0,
        }

    return campaigns


@router.get("/{campaign_id}")
async def get_campaign(campaign_id: str) -> dict:
    """Get a single campaign with its creatives and variant count."""
    response = get_db().table("Campaign").select("*").eq("id", campaign_id).single().execute()
    campaign = response.data
    if campaign is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Fetch related creatives (lightweight — only fields the UI needs)
    creatives_resp = (
        get_db()
        .table("Creative")
        .select("id, campaignId, fileName, assetType, mimeType, storagePath, copyText, ctaText, createdAt")
        .eq("campaignId", campaign_id)
        .order("createdAt", desc=True)
        .limit(50)
        .execute()
    )
    campaign["creatives"] = creatives_resp.data

    # Attach counts
    creatives_count = get_db().table("Creative").select("id", count="exact").eq("campaignId", campaign_id).execute()
    variants_count = get_db().table("Variant").select("id", count="exact").eq("campaignId", campaign_id).execute()
    campaign["_count"] = {
        "creatives": creatives_count.count or 0,
        "variants": variants_count.count or 0,
    }

    return campaign


@router.patch("/{campaign_id}")
async def update_campaign(campaign_id: str, body: CampaignUpdate) -> dict:
    """Update campaign fields (status, budget, etc.)."""
    update_data: dict = body.model_dump(exclude_unset=True)
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    try:
        response = get_db().table("Campaign").update(update_data).eq("id", campaign_id).execute()
        if not response.data:
            raise HTTPException(status_code=404, detail="Campaign not found")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=404, detail="Campaign not found")

    return response.data[0]


@router.delete("/{campaign_id}")
async def delete_campaign(campaign_id: str) -> dict:
    """Delete a campaign and all its related data + storage files."""
    db = get_db()

    response = db.table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Get creative storage paths before deleting rows
    creatives_resp = db.table("Creative").select("storagePath").eq("campaignId", campaign_id).execute()
    storage_paths = [c["storagePath"] for c in (creatives_resp.data or []) if c.get("storagePath")]

    # Get variant IDs so we can delete Metric/MetricSnapshot (they lack campaignId)
    variants_resp = db.table("Variant").select("id").eq("campaignId", campaign_id).execute()
    variant_ids = [v["id"] for v in (variants_resp.data or [])]

    # Delete child rows that reference variantId
    if variant_ids:
        for table in ["MetricSnapshot", "Metric"]:
            try:
                db.table(table).delete().in_("variantId", variant_ids).execute()
            except Exception:
                pass

    # Delete child rows that reference campaignId
    for table in ["StatTest", "Report", "Job", "Variant", "Creative"]:
        try:
            db.table(table).delete().eq("campaignId", campaign_id).execute()
        except Exception:
            pass

    # Delete the campaign itself
    db.table("Campaign").delete().eq("id", campaign_id).execute()

    # Clean up storage files
    if storage_paths:
        try:
            db.storage.from_("creatives").remove(storage_paths)
        except Exception as e:
            print(f"[delete] storage cleanup error: {e}")

    return {"status": "deleted", "id": campaign_id}


@router.post("/{campaign_id}/launch")
async def launch_campaign(campaign_id: str) -> dict:
    """Launch the full pipeline: generate variants, push, start tracking.

    For now this creates the corresponding jobs and sets the campaign to RUNNING.
    A background worker picks up the jobs.
    """
    response = get_db().table("Campaign").select("*").eq("id", campaign_id).single().execute()
    campaign = response.data
    if campaign is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if campaign["status"] not in ("DRAFT", "PAUSED"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot launch campaign with status {campaign['status']}",
        )

    # Create pipeline jobs in order
    job_types = ["generate_variants", "push_ads", "pull_metrics"]
    created_jobs = []
    for job_type in job_types:
        job_resp = get_db().table("Job").insert({
            "campaignId": campaign_id,
            "type": job_type,
            "status": "PENDING",
        }).execute()
        created_jobs.append(job_resp.data[0])

    # Update campaign status
    campaign_resp = get_db().table("Campaign").update({
        "status": "RUNNING",
        "startedAt": datetime.now(timezone.utc).isoformat(),
    }).eq("id", campaign_id).execute()

    return {
        "campaign": campaign_resp.data[0],
        "jobs": created_jobs,
    }


@router.delete("/reset-all")
async def reset_all_data() -> dict:
    """DEV ONLY — Delete ALL data from every table and wipe Supabase Storage.

    Order matters due to foreign key constraints (children first).
    """
    db = get_db()

    # 1. Delete from child tables first, then parents
    tables_in_order = [
        "MetricSnapshot",
        "Metric",
        "StatTest",
        "Report",
        "Job",
        "Variant",
        "Creative",
        "Campaign",
        "ApiKey",
        "Workspace",
    ]

    deleted_counts: dict[str, int] = {}
    for table in tables_in_order:
        try:
            resp = db.table(table).delete().neq("id", "").execute()
            deleted_counts[table] = len(resp.data) if resp.data else 0
        except Exception as e:
            deleted_counts[table] = -1
            print(f"[reset] failed to clear {table}: {e}")

    # 2. Wipe Supabase Storage bucket "creatives"
    storage_deleted = 0
    try:
        bucket = db.storage.from_("creatives")
        # List all files (Supabase lists top-level; we need to recurse folders)
        for folder in ["scraped", "uploads", "creatives"]:
            try:
                files = bucket.list(folder)
                if files:
                    # Could be nested folders — list each subfolder too
                    for item in files:
                        name = item.get("name", "") if isinstance(item, dict) else getattr(item, "name", "")
                        if not name:
                            continue
                        path = f"{folder}/{name}"
                        # Check if it's a folder by listing its contents
                        try:
                            sub_files = bucket.list(path)
                            if sub_files:
                                sub_paths = []
                                for sf in sub_files:
                                    sf_name = sf.get("name", "") if isinstance(sf, dict) else getattr(sf, "name", "")
                                    if sf_name:
                                        sub_paths.append(f"{path}/{sf_name}")
                                if sub_paths:
                                    bucket.remove(sub_paths)
                                    storage_deleted += len(sub_paths)
                        except Exception:
                            pass
                        # Try removing the item itself
                        try:
                            bucket.remove([path])
                            storage_deleted += 1
                        except Exception:
                            pass
            except Exception:
                pass
    except Exception as e:
        print(f"[reset] storage cleanup error: {e}")

    # 3. Re-seed default workspace
    db.table("Workspace").upsert({
        "id": settings.DEFAULT_WORKSPACE_ID,
        "name": "AdLab Default",
    }).execute()

    return {
        "status": "reset_complete",
        "tables_cleared": deleted_counts,
        "storage_files_deleted": storage_deleted,
    }
