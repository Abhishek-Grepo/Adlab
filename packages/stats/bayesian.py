"""Bayesian A/B testing using Beta-Binomial conjugate model."""

from __future__ import annotations

import numpy as np

from .utils import calculate_lift


def bayesian_ab_test(
    control_clicks: int,
    control_impressions: int,
    variant_clicks: int,
    variant_impressions: int,
    n_simulations: int = 100_000,
) -> dict:
    """Run a Bayesian A/B test comparing variant CTR against control CTR.

    Uses Beta distributions as conjugate priors for the binomial likelihood:
        Control ~ Beta(control_clicks + 1, control_non_clicks + 1)
        Variant ~ Beta(variant_clicks + 1, variant_non_clicks + 1)

    Draws *n_simulations* Monte Carlo samples and computes the posterior
    probability that the variant is better than the control.

    Returns:
        dict with keys: prob_variant_better, expected_lift, credible_interval,
                         significant
    """
    rng = np.random.default_rng(seed=42)

    control_alpha = control_clicks + 1
    control_beta = (control_impressions - control_clicks) + 1
    variant_alpha = variant_clicks + 1
    variant_beta = (variant_impressions - variant_clicks) + 1

    control_samples = rng.beta(control_alpha, control_beta, size=n_simulations)
    variant_samples = rng.beta(variant_alpha, variant_beta, size=n_simulations)

    prob_variant_better = float(np.mean(variant_samples > control_samples))

    # Expected lift: mean of (variant - control) / control across samples
    with np.errstate(divide="ignore", invalid="ignore"):
        lift_samples = np.where(
            control_samples > 0,
            (variant_samples - control_samples) / control_samples * 100.0,
            0.0,
        )
    expected_lift = float(np.mean(lift_samples))

    # 95% credible interval on the lift
    ci_lower = float(np.percentile(lift_samples, 2.5))
    ci_upper = float(np.percentile(lift_samples, 97.5))

    significant = prob_variant_better > 0.95

    return {
        "prob_variant_better": round(prob_variant_better, 6),
        "expected_lift": round(expected_lift, 4),
        "credible_interval": [round(ci_lower, 4), round(ci_upper, 4)],
        "significant": significant,
    }
