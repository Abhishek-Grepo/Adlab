"""Creative upload and retrieval endpoints."""

import os
import tempfile
from typing import Optional

from fastapi import APIRouter, HTTPException, UploadFile, File

from ..database import get_db
from ..config import settings

router = APIRouter(tags=["creatives"])


@router.post("/campaigns/{campaign_id}/creatives/upload")
async def upload_creatives(campaign_id: str, file: UploadFile = File(...)) -> dict:
    """Accept a ZIP file, ingest assets, and create Creative records."""

    # Verify campaign exists
    response = get_db().table("Campaign").select("*").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if not file.filename or not file.filename.endswith(".zip"):
        raise HTTPException(status_code=400, detail="Only ZIP files are accepted")

    # Save uploaded file to a temp location
    with tempfile.NamedTemporaryFile(delete=False, suffix=".zip") as tmp:
        contents = await file.read()
        tmp.write(contents)
        tmp_path = tmp.name

    try:
        # Late import to avoid circular deps at module level
        from packages.ingestion import ingest_zip

        creative_dicts = ingest_zip(
            zip_path=tmp_path,
            campaign_id=campaign_id,
            storage_base=settings.STORAGE_BASE,
        )

        created = []
        for cd in creative_dicts:
            resp = get_db().table("Creative").insert(cd).execute()
            created.append(resp.data[0])

        return {"count": len(created), "creatives": created}
    finally:
        os.unlink(tmp_path)


@router.get("/campaigns/{campaign_id}/creatives")
async def list_creatives(campaign_id: str) -> list[dict]:
    """List all creatives for a campaign."""
    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    creatives_resp = get_db().table("Creative").select("*").eq("campaignId", campaign_id).order("createdAt", desc=True).execute()
    return creatives_resp.data


@router.get("/creatives/{creative_id}")
async def get_creative(creative_id: str) -> dict:
    """Get a single creative with its variants."""
    response = get_db().table("Creative").select("*, Variant(*)").eq("id", creative_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Creative not found")

    creative = response.data
    # Rename the joined key for backward compatibility
    creative["variants"] = creative.pop("Variant", [])
    return creative
