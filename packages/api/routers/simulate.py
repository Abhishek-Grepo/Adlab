"""Simulation endpoints — generate mock metrics, run stats, and create reports."""

import random
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from scipy.stats import chi2_contingency

from ..database import get_db

router = APIRouter(tags=["simulate"])

MAX_VARIANTS = 50


@router.post("/campaigns/{campaign_id}/simulate/metrics")
async def simulate_metrics(campaign_id: str) -> dict:
    """Generate realistic mock metrics for campaign variants.

    - Control variants get baseline CTR ~2-3%
    - Test variants get CTR that varies ±50% from baseline
    - Limits to 50 variants (random sample) to avoid timeout
    - Batch inserts metrics + snapshots
    - Sets variant status to ACTIVE
    """
    db = get_db()

    # Verify campaign exists
    campaign_resp = db.table("Campaign").select("id").eq("id", campaign_id).single().execute()
    if campaign_resp.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Fetch all variants for this campaign
    variants_resp = (
        db.table("Variant")
        .select("id, isControl, status")
        .eq("campaignId", campaign_id)
        .execute()
    )
    variants = variants_resp.data
    if not variants:
        raise HTTPException(status_code=400, detail="No variants found for this campaign")

    # Sample if more than MAX_VARIANTS
    if len(variants) > MAX_VARIANTS:
        variants = random.sample(variants, MAX_VARIANTS)

    # Build metric rows and snapshot rows
    metric_rows: list[dict] = []
    snapshot_rows: list[dict] = []
    variant_ids: list[str] = []
    now = datetime.now(timezone.utc)

    for v in variants:
        vid = v["id"]
        variant_ids.append(vid)
        is_control = v["isControl"]

        # Determine CTR
        if is_control:
            ctr = random.uniform(0.02, 0.03)  # 2-3%
        else:
            baseline = 0.025
            ctr = baseline * random.uniform(0.5, 1.5)  # ±50%

        impressions = random.randint(1000, 5000)
        clicks = max(1, int(impressions * ctr))
        actual_ctr = clicks / impressions
        spend = round(random.uniform(5.0, 50.0), 2)
        conversions = max(0, int(clicks * random.uniform(0.01, 0.10)))
        cpm = round((spend / impressions) * 1000, 2)
        cpc = round(spend / clicks, 2) if clicks > 0 else None
        reach = random.randint(int(impressions * 0.6), impressions)
        frequency = round(impressions / reach, 2) if reach > 0 else 1.0

        metric_rows.append({
            "variantId": vid,
            "platform": "MOCK",
            "impressions": impressions,
            "clicks": clicks,
            "spend": spend,
            "conversions": conversions,
            "reach": reach,
            "frequency": frequency,
            "ctr": round(actual_ctr, 6),
            "cpm": cpm,
            "cpc": cpc,
            "convRate": round(conversions / clicks, 4) if clicks > 0 else 0.0,
        })

        # 3-5 snapshots per variant for sparkline data
        num_snapshots = random.randint(3, 5)
        cumulative_impressions = 0
        cumulative_clicks = 0
        cumulative_spend = 0.0

        for s in range(num_snapshots):
            frac = (s + 1) / num_snapshots
            snap_impressions = int(impressions * frac)
            snap_clicks = int(clicks * frac)
            snap_spend = round(spend * frac, 2)
            snap_ctr = round(snap_clicks / snap_impressions, 6) if snap_impressions > 0 else 0.0
            snap_time = (now - timedelta(hours=num_snapshots - s)).isoformat()

            snapshot_rows.append({
                "variantId": vid,
                "snapshotAt": snap_time,
                "impressions": snap_impressions,
                "clicks": snap_clicks,
                "spend": snap_spend,
                "ctr": snap_ctr,
            })

    # Batch insert metrics
    db.table("Metric").insert(metric_rows).execute()

    # Batch insert snapshots
    db.table("MetricSnapshot").insert(snapshot_rows).execute()

    # Update variant statuses to ACTIVE
    for vid in variant_ids:
        db.table("Variant").update({"status": "ACTIVE"}).eq("id", vid).execute()

    return {
        "message": f"Generated metrics for {len(variant_ids)} variants",
        "variantCount": len(variant_ids),
        "metricCount": len(metric_rows),
        "snapshotCount": len(snapshot_rows),
    }


@router.post("/campaigns/{campaign_id}/simulate/stats")
async def simulate_stats(campaign_id: str) -> dict:
    """Run chi-squared statistical test on variant metrics.

    - Builds a clicks vs non-clicks contingency matrix
    - Runs scipy chi2_contingency
    - Finds the winner (highest CTR with p < 0.05)
    - Upserts into StatTest table
    - Updates variant statuses to WINNER / LOSER
    """
    db = get_db()

    # Verify campaign
    campaign_resp = db.table("Campaign").select("id, name").eq("id", campaign_id).single().execute()
    if campaign_resp.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Get all variants with metrics (ACTIVE, WINNER, or LOSER)
    variants_resp = (
        db.table("Variant")
        .select("id, label, isControl")
        .eq("campaignId", campaign_id)
        .in_("status", ["ACTIVE", "WINNER", "LOSER"])
        .execute()
    )
    variants = variants_resp.data
    if len(variants) < 2:
        raise HTTPException(status_code=400, detail="Need at least 2 variants with metrics to run stats. Simulate metrics first.")

    # Get latest metric for each variant
    variant_metrics: list[dict] = []
    for v in variants:
        metric_resp = (
            db.table("Metric")
            .select("*")
            .eq("variantId", v["id"])
            .order("pulledAt", desc=True)
            .limit(1)
            .execute()
        )
        if metric_resp.data:
            m = metric_resp.data[0]
            variant_metrics.append({
                "variantId": v["id"],
                "label": v["label"],
                "isControl": v["isControl"],
                "impressions": m["impressions"],
                "clicks": m["clicks"],
                "ctr": m["ctr"],
            })

    if len(variant_metrics) < 2:
        raise HTTPException(status_code=400, detail="Need metrics for at least 2 variants")

    # Build contingency table: rows = variants, cols = [clicks, non-clicks]
    observed = []
    for vm in variant_metrics:
        clicks = vm["clicks"]
        non_clicks = vm["impressions"] - clicks
        observed.append([clicks, max(non_clicks, 0)])

    # Run chi-squared test
    chi2_raw, p_raw, dof_raw, expected = chi2_contingency(observed)
    # Convert numpy types to native Python for JSON serialization
    chi2 = float(chi2_raw)
    p_value = float(p_raw)
    dof = int(dof_raw)

    # Find winner: highest CTR
    sorted_by_ctr = sorted(variant_metrics, key=lambda x: x["ctr"], reverse=True)
    winner = sorted_by_ctr[0]
    is_significant = bool(p_value < 0.05)

    # Calculate lift vs control
    control_metrics = [vm for vm in variant_metrics if vm["isControl"]]
    control_ctr = control_metrics[0]["ctr"] if control_metrics else sorted_by_ctr[-1]["ctr"]
    lift_percent = round(((winner["ctr"] - control_ctr) / control_ctr) * 100, 2) if control_ctr > 0 else 0.0

    # Build per-variant results
    per_variant_results = []
    for vm in variant_metrics:
        per_variant_results.append({
            "variantId": vm["variantId"],
            "label": vm["label"],
            "isControl": vm["isControl"],
            "impressions": vm["impressions"],
            "clicks": vm["clicks"],
            "ctr": round(vm["ctr"] * 100, 2),
        })

    stat_test_row = {
        "campaignId": campaign_id,
        "method": "chi_squared",
        "winnerVariantId": winner["variantId"] if is_significant else None,
        "winnerMetric": "ctr",
        "confidenceLevel": round(1 - p_value, 6) if is_significant else None,
        "pValue": round(p_value, 6),
        "liftPercent": lift_percent if is_significant else None,
        "results": {
            "chi2": round(chi2, 4),
            "dof": dof,
            "significant": is_significant,
            "variants": per_variant_results,
        },
        "summary": (
            f"Winner: {winner['label']} (CTR {winner['ctr']*100:.2f}%) with p={p_value:.4f}, lift {lift_percent}% over control."
            if is_significant
            else f"No statistically significant winner (p={p_value:.4f}). Highest CTR: {winner['label']} ({winner['ctr']*100:.2f}%)."
        ),
    }

    # Upsert: delete existing then insert (StatTest has unique campaignId)
    db.table("StatTest").delete().eq("campaignId", campaign_id).execute()
    stat_resp = db.table("StatTest").insert(stat_test_row).execute()

    # Update variant statuses
    if is_significant:
        # Winner
        db.table("Variant").update({"status": "WINNER"}).eq("id", winner["variantId"]).execute()
        # Losers
        loser_ids = [vm["variantId"] for vm in variant_metrics if vm["variantId"] != winner["variantId"]]
        for lid in loser_ids:
            db.table("Variant").update({"status": "LOSER"}).eq("id", lid).execute()

    return {
        "message": "Statistical test complete",
        "significant": is_significant,
        "pValue": round(p_value, 6),
        "winner": winner["label"] if is_significant else None,
        "liftPercent": lift_percent if is_significant else None,
        "statTest": stat_resp.data[0] if stat_resp.data else stat_test_row,
    }


@router.post("/campaigns/{campaign_id}/simulate/report")
async def simulate_report(campaign_id: str) -> dict:
    """Generate a plain text report narrative from stat test results.

    - Reads StatTest and variant metrics
    - Builds a structured narrative summary
    - Upserts into Report table
    """
    db = get_db()

    # Verify campaign
    campaign_resp = db.table("Campaign").select("*").eq("id", campaign_id).single().execute()
    if campaign_resp.data is None:
        raise HTTPException(status_code=404, detail="Campaign not found")
    campaign = campaign_resp.data

    # Get stat test results
    stat_resp = db.table("StatTest").select("*").eq("campaignId", campaign_id).single().execute()
    if stat_resp.data is None:
        raise HTTPException(status_code=400, detail="No stat test found — run stats first")
    stat = stat_resp.data

    # Get variant metrics for the narrative
    variants_resp = (
        db.table("Variant")
        .select("id, label, isControl, status")
        .eq("campaignId", campaign_id)
        .in_("status", ["ACTIVE", "WINNER", "LOSER"])
        .execute()
    )
    variants = variants_resp.data

    # Build variant detail lines
    variant_lines = []
    for v in variants:
        metric_resp = (
            db.table("Metric")
            .select("impressions, clicks, spend, ctr, conversions")
            .eq("variantId", v["id"])
            .order("pulledAt", desc=True)
            .limit(1)
            .execute()
        )
        m = metric_resp.data[0] if metric_resp.data else None
        if m:
            tag = "CONTROL" if v["isControl"] else v["status"]
            variant_lines.append(
                f"  - {v['label']} [{tag}]: "
                f"{m['impressions']} impressions, {m['clicks']} clicks, "
                f"CTR {m['ctr']*100:.2f}%, spend ${m['spend']:.2f}, "
                f"{m['conversions']} conversions"
            )

    results = stat.get("results", {})
    significant = results.get("significant", False)

    winner_label = None
    if stat.get("winnerVariantId"):
        winner_variant = [v for v in variants if v["id"] == stat["winnerVariantId"]]
        winner_label = winner_variant[0]["label"] if winner_variant else "Unknown"

    # Build narrative
    sections = [
        f"A/B TEST REPORT — {campaign['name']}",
        f"{'=' * 50}",
        "",
        f"Campaign: {campaign['name']}",
        f"Platform: {campaign.get('platform', 'MOCK')}",
        f"Budget: {campaign.get('currency', 'INR')} {campaign.get('budget', 0):,.2f}",
        f"Variants tested: {len(variants)}",
        "",
        "VARIANT PERFORMANCE:",
        *variant_lines,
        "",
        "STATISTICAL ANALYSIS:",
        f"  Method: Chi-squared test",
        f"  Chi2 statistic: {results.get('chi2', 'N/A')}",
        f"  Degrees of freedom: {results.get('dof', 'N/A')}",
        f"  p-value: {stat.get('pValue', 'N/A')}",
        f"  Statistically significant: {'Yes' if significant else 'No'}",
        "",
    ]

    if significant and winner_label:
        sections.extend([
            "CONCLUSION:",
            f"  Winner: {winner_label}",
            f"  Lift over control: {stat.get('liftPercent', 0):.1f}%",
            f"  Confidence: {stat.get('confidenceLevel', 0)*100:.2f}%",
            "",
            "RECOMMENDATION:",
            f"  Scale the winning variant \"{winner_label}\" to full budget.",
            f"  The {stat.get('liftPercent', 0):.1f}% lift is statistically significant,",
            f"  indicating a real performance difference (not random noise).",
        ])
    else:
        sections.extend([
            "CONCLUSION:",
            f"  No statistically significant winner was found (p={stat.get('pValue', 'N/A')}).",
            f"  The observed differences may be due to random variation.",
            "",
            "RECOMMENDATION:",
            f"  Consider running the test longer to accumulate more data,",
            f"  or try bolder creative variations to produce a clearer signal.",
        ])

    narrative = "\n".join(sections)

    # Upsert report: delete existing then insert (Report has unique campaignId)
    db.table("Report").delete().eq("campaignId", campaign_id).execute()
    report_row = {
        "campaignId": campaign_id,
        "narrative": narrative,
        "winnerLabel": winner_label,
    }
    report_resp = db.table("Report").insert(report_row).execute()

    return {
        "message": "Report generated",
        "report": report_resp.data[0] if report_resp.data else report_row,
    }
