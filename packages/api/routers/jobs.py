"""Job listing and manual trigger endpoints."""

from typing import Literal

from fastapi import APIRouter, HTTPException

from ..database import get_db

router = APIRouter(tags=["jobs"])

ALLOWED_JOB_TYPES = {"pull_metrics", "run_stats", "generate_report"}


@router.get("/campaigns/{campaign_id}/jobs")
async def list_jobs(campaign_id: str) -> list[dict]:
    """List all jobs for a campaign, newest first."""
    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    jobs_resp = get_db().table("Job").select("*").eq("campaignId", campaign_id).order("scheduledAt", desc=True).execute()
    return jobs_resp.data


@router.post("/campaigns/{campaign_id}/jobs/{job_type}")
async def trigger_job(campaign_id: str, job_type: str) -> dict:
    """Manually trigger a job (pull_metrics, run_stats, generate_report)."""
    if job_type not in ALLOWED_JOB_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid job type '{job_type}'. Allowed: {', '.join(sorted(ALLOWED_JOB_TYPES))}",
        )

    response = get_db().table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if response.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    job_resp = get_db().table("Job").insert({
        "campaignId": campaign_id,
        "type": job_type,
        "status": "PENDING",
    }).execute()

    return job_resp.data[0]
