"""Google Ads API adapter (stub).

Placeholder for Google Ads integration.
Requires: GOOGLE_ADS_CUSTOMER_ID and credentials in env.

TODO: Implement using google-ads Python client library.
"""

import logging

from ..config import settings

logger = logging.getLogger(__name__)


def is_configured() -> bool:
    return bool(settings.GOOGLE_ADS_CUSTOMER_ID)


async def create_campaign(name: str, budget_micros: int) -> dict:
    """Stub: Create a Google Ads campaign."""
    raise NotImplementedError("Google Ads integration not yet implemented")


async def create_ad_group(campaign_id: str, name: str) -> dict:
    """Stub: Create an ad group."""
    raise NotImplementedError("Google Ads integration not yet implemented")


async def create_ad(ad_group_id: str, headlines: list[str], descriptions: list[str]) -> dict:
    """Stub: Create a responsive search ad."""
    raise NotImplementedError("Google Ads integration not yet implemented")


async def get_metrics(campaign_id: str) -> list[dict]:
    """Stub: Pull campaign metrics from Google Ads."""
    raise NotImplementedError("Google Ads integration not yet implemented")
