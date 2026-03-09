"""Meta (Facebook) Ads API adapter.

Uses the Meta Marketing API to:
- Create campaigns, ad sets, and ads
- Pull performance metrics (insights)

Requires: META_ACCESS_TOKEN and META_AD_ACCOUNT_ID in env.
Docs: https://developers.facebook.com/docs/marketing-apis
"""

import logging
from typing import Optional

import httpx

from ..config import settings

logger = logging.getLogger(__name__)

BASE_URL = "https://graph.facebook.com/v21.0"


def _headers() -> dict:
    return {"Authorization": f"Bearer {settings.META_ACCESS_TOKEN}"}


def _account_id() -> str:
    aid = settings.META_AD_ACCOUNT_ID
    if not aid.startswith("act_"):
        aid = f"act_{aid}"
    return aid


def is_configured() -> bool:
    return bool(settings.META_ACCESS_TOKEN and settings.META_AD_ACCOUNT_ID)


async def create_campaign(name: str, objective: str = "OUTCOME_TRAFFIC", status: str = "PAUSED") -> dict:
    """Create a Meta ad campaign."""
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{BASE_URL}/{_account_id()}/campaigns",
            headers=_headers(),
            data={
                "name": name,
                "objective": objective,
                "status": status,
                "special_ad_categories": "[]",
            },
        )
        resp.raise_for_status()
        return resp.json()


async def create_adset(
    campaign_id: str,
    name: str,
    daily_budget: int,  # in cents
    targeting: Optional[dict] = None,
    status: str = "PAUSED",
) -> dict:
    """Create an ad set under a Meta campaign."""
    target = targeting or {
        "geo_locations": {"countries": ["IN"]},
        "age_min": 18,
        "age_max": 65,
    }
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{BASE_URL}/{_account_id()}/adsets",
            headers=_headers(),
            data={
                "name": name,
                "campaign_id": campaign_id,
                "daily_budget": str(daily_budget),
                "billing_event": "IMPRESSIONS",
                "optimization_goal": "LINK_CLICKS",
                "targeting": str(target).replace("'", '"'),
                "status": status,
            },
        )
        resp.raise_for_status()
        return resp.json()


async def create_ad(
    adset_id: str,
    name: str,
    creative_id: str,
    status: str = "PAUSED",
) -> dict:
    """Create an ad under an ad set using an existing creative."""
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{BASE_URL}/{_account_id()}/ads",
            headers=_headers(),
            data={
                "name": name,
                "adset_id": adset_id,
                "creative": f'{{"creative_id": "{creative_id}"}}',
                "status": status,
            },
        )
        resp.raise_for_status()
        return resp.json()


async def create_ad_creative(
    name: str,
    page_id: str,
    message: str,
    link: str = "https://example.com",
    image_hash: Optional[str] = None,
    call_to_action_type: str = "SHOP_NOW",
) -> dict:
    """Create an ad creative with copy text."""
    object_story_spec = {
        "page_id": page_id,
        "link_data": {
            "message": message,
            "link": link,
            "call_to_action": {"type": call_to_action_type},
        },
    }
    if image_hash:
        object_story_spec["link_data"]["image_hash"] = image_hash

    import json
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{BASE_URL}/{_account_id()}/adcreatives",
            headers=_headers(),
            data={
                "name": name,
                "object_story_spec": json.dumps(object_story_spec),
            },
        )
        resp.raise_for_status()
        return resp.json()


async def get_insights(
    object_id: str,
    fields: str = "impressions,clicks,spend,ctr,cpm,cpc,actions,reach,frequency",
    date_preset: str = "last_7d",
) -> list[dict]:
    """Pull insights (metrics) for a campaign, adset, or ad."""
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            f"{BASE_URL}/{object_id}/insights",
            headers=_headers(),
            params={
                "fields": fields,
                "date_preset": date_preset,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("data", [])


async def get_ad_insights(ad_id: str) -> dict:
    """Get metrics for a single ad, returns parsed metric dict."""
    insights = await get_insights(ad_id)
    if not insights:
        return {}

    row = insights[0]
    conversions = 0
    if row.get("actions"):
        for action in row["actions"]:
            if action["action_type"] in ("offsite_conversion", "purchase", "lead"):
                conversions += int(action.get("value", 0))

    return {
        "impressions": int(row.get("impressions", 0)),
        "clicks": int(row.get("clicks", 0)),
        "spend": float(row.get("spend", 0)),
        "ctr": float(row.get("ctr", 0)) / 100,  # Meta returns as percentage
        "cpm": float(row.get("cpm", 0)),
        "cpc": float(row.get("cpc", 0)) if row.get("cpc") else None,
        "conversions": conversions,
        "reach": int(row.get("reach", 0)),
        "frequency": float(row.get("frequency", 0)),
    }
