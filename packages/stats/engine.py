"""Core A/B test engine — orchestrates statistical analysis for a campaign."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from packages.api.database import get_db

from .bayesian import bayesian_ab_test
from .chi_squared import chi_squared_test
from .utils import aggregate_metrics, format_confidence


@dataclass
class StatTestResult:
    """Result container for a full A/B test run."""

    winner_variant_id: str | None
    winner_metric: str
    confidence_level: float
    p_value: float | None
    lift_percent: float
    results: dict[str, Any] = field(default_factory=dict)
    summary: str = ""


async def run_ab_test(
    campaign_id: str,
    metric: str = "ctr",
    method: str = "chi_squared",
) -> StatTestResult:
    """Run a statistical test across all variants in a campaign.

    Steps:
        1. Fetch all variants for the campaign.
        2. For each variant, fetch the latest aggregated metrics.
        3. Identify the control variant (isControl=True).
        4. Run the chosen statistical test (chi_squared or bayesian)
           comparing each non-control variant against control.
        5. Determine the winner based on the selected metric.
        6. Persist the StatTest record in the database.
        7. Return the full StatTestResult.
    """
    # 1. Fetch variants with their metrics
    variants_resp = get_db().table("Variant").select("*, Metric(*)").eq("campaignId", campaign_id).execute()
    variants = variants_resp.data

    if not variants:
        return StatTestResult(
            winner_variant_id=None,
            winner_metric=metric,
            confidence_level=0.0,
            p_value=None,
            lift_percent=0.0,
            results={},
            summary="No variants found for this campaign.",
        )

    # 2. Aggregate metrics per variant
    variant_aggregates: dict[str, dict] = {}
    for variant in variants:
        raw_metrics = [
            {
                "impressions": m["impressions"],
                "clicks": m["clicks"],
                "spend": m["spend"],
                "conversions": m["conversions"],
            }
            for m in (variant.get("Metric") or [])
        ]
        variant_aggregates[variant["id"]] = {
            "label": variant["label"],
            "is_control": variant["isControl"],
            "aggregated": aggregate_metrics(raw_metrics),
        }

    # 3. Identify control
    control_id: str | None = None
    for vid, vdata in variant_aggregates.items():
        if vdata["is_control"]:
            control_id = vid
            break

    if control_id is None:
        return StatTestResult(
            winner_variant_id=None,
            winner_metric=metric,
            confidence_level=0.0,
            p_value=None,
            lift_percent=0.0,
            results=variant_aggregates,
            summary="No control variant found. Mark one variant as isControl=true.",
        )

    control_agg = variant_aggregates[control_id]["aggregated"]
    control_clicks = control_agg["clicks"]
    control_impressions = control_agg["impressions"]

    # 4. Run statistical tests for each non-control variant
    test_results: dict[str, dict] = {}
    best_variant_id: str | None = None
    best_lift: float = -float("inf")
    best_confidence: float = 0.0
    best_p_value: float | None = None

    for vid, vdata in variant_aggregates.items():
        if vid == control_id:
            continue

        v_agg = vdata["aggregated"]
        v_clicks = v_agg["clicks"]
        v_impressions = v_agg["impressions"]

        if method == "bayesian":
            result = bayesian_ab_test(
                control_clicks, control_impressions,
                v_clicks, v_impressions,
            )
            test_results[vid] = {
                "label": vdata["label"],
                "method": "bayesian",
                "test": result,
                "aggregated": v_agg,
            }
            if result["prob_variant_better"] > best_confidence:
                best_confidence = result["prob_variant_better"]
                best_lift = result["expected_lift"]
                best_variant_id = vid
                best_p_value = None  # Bayesian has no p-value
        else:
            result = chi_squared_test(
                control_clicks, control_impressions,
                v_clicks, v_impressions,
            )
            test_results[vid] = {
                "label": vdata["label"],
                "method": "chi_squared",
                "test": result,
                "aggregated": v_agg,
            }
            if result["lift_percent"] > best_lift and result["significant"]:
                best_lift = result["lift_percent"]
                best_confidence = result["confidence"]
                best_p_value = result["p_value"]
                best_variant_id = vid

    # 5. Build summary
    if best_variant_id:
        winner_label = variant_aggregates[best_variant_id]["label"]
        if method == "bayesian":
            summary = (
                f"Variant '{winner_label}' wins with "
                f"{best_confidence * 100:.1f}% probability of being better "
                f"(expected lift: {best_lift:+.2f}%)."
            )
        else:
            summary = (
                f"Variant '{winner_label}' wins with "
                f"{format_confidence(best_p_value or 1.0)} "
                f"(lift: {best_lift:+.2f}%)."
            )
    else:
        summary = "No statistically significant winner found yet."

    # 6. Persist to StatTest table
    full_results = {
        "control": {"id": control_id, **variant_aggregates[control_id]},
        "variants": test_results,
    }

    stat_data = {
        "campaignId": campaign_id,
        "method": method,
        "winnerVariantId": best_variant_id,
        "winnerMetric": metric,
        "confidenceLevel": best_confidence,
        "pValue": best_p_value,
        "liftPercent": best_lift if best_lift != -float("inf") else 0.0,
        "results": json.dumps(full_results),
        "summary": summary,
    }

    # Upsert: check if a StatTest already exists for this campaign
    existing = get_db().table("StatTest").select("id").eq("campaignId", campaign_id).limit(1).execute()
    if existing.data:
        get_db().table("StatTest").update(stat_data).eq("campaignId", campaign_id).execute()
    else:
        get_db().table("StatTest").insert(stat_data).execute()

    return StatTestResult(
        winner_variant_id=best_variant_id,
        winner_metric=metric,
        confidence_level=best_confidence,
        p_value=best_p_value,
        lift_percent=best_lift if best_lift != -float("inf") else 0.0,
        results=full_results,
        summary=summary,
    )
