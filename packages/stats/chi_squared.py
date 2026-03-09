"""Chi-squared test for A/B testing of ad creative CTR."""

from __future__ import annotations

import numpy as np
from scipy.stats import chi2_contingency

from .utils import calculate_lift


def chi_squared_test(
    control_clicks: int,
    control_impressions: int,
    variant_clicks: int,
    variant_impressions: int,
) -> dict:
    """Run a chi-squared test comparing variant CTR against control CTR.

    Uses a 2x2 contingency table:
        [[control_clicks, control_non_clicks],
         [variant_clicks, variant_non_clicks]]

    Returns:
        dict with keys: chi2, p_value, significant, confidence, lift_percent
    """
    control_non_clicks = control_impressions - control_clicks
    variant_non_clicks = variant_impressions - variant_clicks

    table = np.array([
        [control_clicks, control_non_clicks],
        [variant_clicks, variant_non_clicks],
    ])

    # Guard against degenerate tables (all zeros in a row/column)
    if control_impressions == 0 or variant_impressions == 0:
        return {
            "chi2": 0.0,
            "p_value": 1.0,
            "significant": False,
            "confidence": 0.0,
            "lift_percent": 0.0,
        }

    chi2_stat, p_value, _dof, _expected = chi2_contingency(table, correction=True)

    control_rate = control_clicks / control_impressions if control_impressions else 0.0
    variant_rate = variant_clicks / variant_impressions if variant_impressions else 0.0
    lift = calculate_lift(control_rate, variant_rate)

    significant = p_value < 0.05

    return {
        "chi2": round(float(chi2_stat), 6),
        "p_value": round(float(p_value), 6),
        "significant": significant,
        "confidence": round((1.0 - float(p_value)) * 100.0, 2),
        "lift_percent": round(lift, 4),
    }
