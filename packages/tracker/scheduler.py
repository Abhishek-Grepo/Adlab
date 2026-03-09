"""In-process metric polling scheduler using asyncio."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from .poller import poll_metrics

logger = logging.getLogger(__name__)


class MetricScheduler:
    """Simple asyncio-based scheduler that polls metrics on a fixed interval.

    No external dependencies (Redis, Celery, etc.) — keeps things lightweight
    for the MVP.  Each campaign gets its own asyncio task that loops with a
    sleep between cycles.
    """

    def __init__(self, interval_hours: int = 6) -> None:
        self.interval: int = interval_hours
        self.running_campaigns: dict[str, bool] = {}
        self._tasks: dict[str, asyncio.Task[Any]] = {}

    async def start_polling(self, campaign_id: str) -> None:
        """Start polling metrics for a campaign on the configured interval.

        If the campaign is already being polled, this is a no-op.
        """
        if campaign_id in self.running_campaigns and self.running_campaigns[campaign_id]:
            logger.info("Polling already active for campaign %s", campaign_id)
            return

        self.running_campaigns[campaign_id] = True
        task = asyncio.create_task(self._poll_loop(campaign_id))
        self._tasks[campaign_id] = task
        logger.info(
            "Started polling for campaign %s every %d hour(s)",
            campaign_id,
            self.interval,
        )

    async def stop_polling(self, campaign_id: str) -> None:
        """Stop polling for a campaign."""
        self.running_campaigns[campaign_id] = False

        task = self._tasks.pop(campaign_id, None)
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

        logger.info("Stopped polling for campaign %s", campaign_id)

    async def poll_once(self, campaign_id: str) -> list[dict]:
        """Run a single poll cycle and return the new metrics."""
        logger.info("Running single poll for campaign %s", campaign_id)
        return await poll_metrics(campaign_id, dry_run=True)

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    async def _poll_loop(self, campaign_id: str) -> None:
        """Background loop: poll, sleep, repeat."""
        while self.running_campaigns.get(campaign_id, False):
            try:
                results = await poll_metrics(campaign_id, dry_run=True)
                logger.info(
                    "Polled %d metrics for campaign %s",
                    len(results),
                    campaign_id,
                )
            except Exception:
                logger.exception(
                    "Error polling metrics for campaign %s", campaign_id
                )

            await asyncio.sleep(self.interval * 3600)
