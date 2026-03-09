"""Utility helpers for statistical analysis."""

from __future__ import annotations


def calculate_lift(control_rate: float, variant_rate: float) -> float:
    """Calculate percentage lift of variant over control.

    Returns the relative improvement as a percentage.
    If the control rate is zero, returns 0.0 to avoid division-by-zero.
    """
    if control_rate == 0.0:
        return 0.0
    return ((variant_rate - control_rate) / control_rate) * 100.0


def aggregate_metrics(metrics: list[dict]) -> dict:
    """Aggregate a list of metric dicts into totals and computed rates.

    Each dict is expected to have: impressions, clicks, spend, conversions.
    Returns a single dict with summed values and derived rates (ctr, conv_rate, cpc).
    """
    total_impressions: int = 0
    total_clicks: int = 0
    total_spend: float = 0.0
    total_conversions: int = 0

    for m in metrics:
        total_impressions += int(m.get("impressions", 0))
        total_clicks += int(m.get("clicks", 0))
        total_spend += float(m.get("spend", 0.0))
        total_conversions += int(m.get("conversions", 0))

    ctr = (total_clicks / total_impressions * 100.0) if total_impressions > 0 else 0.0
    conv_rate = (total_conversions / total_clicks * 100.0) if total_clicks > 0 else 0.0
    cpc = (total_spend / total_clicks) if total_clicks > 0 else 0.0
    cpm = (total_spend / total_impressions * 1000.0) if total_impressions > 0 else 0.0

    return {
        "impressions": total_impressions,
        "clicks": total_clicks,
        "spend": total_spend,
        "conversions": total_conversions,
        "ctr": round(ctr, 4),
        "conv_rate": round(conv_rate, 4),
        "cpc": round(cpc, 4),
        "cpm": round(cpm, 4),
    }


def format_confidence(p_value: float) -> str:
    """Format a p-value as a human-readable confidence string.

    Example: p_value=0.027 -> '97.3% confidence'
    """
    confidence = (1.0 - p_value) * 100.0
    return f"{confidence:.1f}% confidence"
