import type {
  AdPlatformAdapter,
  AdCreativePayload,
  AudienceConfig,
  CampaignConfig,
  MetricsResult,
  PauseResult,
  PushResult,
} from "../types.js";
import { mockMetrics, delay } from "../helpers.js";

/**
 * Mock adapter for local development and testing.
 * Returns synthetic IDs and deterministic metrics seeded by variantId.
 */
export class MockAdapter implements AdPlatformAdapter {
  readonly platform = "mock" as const;
  private latencyMs: number;

  constructor(latencyMs = 50) {
    this.latencyMs = latencyMs;
  }

  async uploadCreative(
    payload: AdCreativePayload,
    _campaign: CampaignConfig
  ): Promise<PushResult> {
    await delay(this.latencyMs);
    return {
      success: true,
      platformCreativeId: `mock_creative_${slugify(payload.name)}_${Date.now()}`,
      dryRun: true,
    };
  }

  async createAdSet(
    name: string,
    _campaign: CampaignConfig,
    _audience: AudienceConfig
  ): Promise<PushResult> {
    await delay(this.latencyMs);
    return {
      success: true,
      platformAdSetId: `mock_adset_${slugify(name)}_${Date.now()}`,
      dryRun: true,
    };
  }

  async pushVariant(
    payload: AdCreativePayload,
    _campaign: CampaignConfig,
    _audience: AudienceConfig
  ): Promise<PushResult> {
    await delay(this.latencyMs * 2);
    const ts = Date.now();
    const slug = slugify(payload.name);
    return {
      success: true,
      platformAdId: `mock_ad_${slug}_${ts}`,
      platformAdSetId: `mock_adset_${slug}_${ts}`,
      platformCreativeId: `mock_creative_${slug}_${ts}`,
      dryRun: true,
    };
  }

  async pullMetrics(platformAdId: string): Promise<MetricsResult> {
    await delay(this.latencyMs);
    return mockMetrics(platformAdId, platformAdId, "mock");
  }

  async pauseAd(platformAdId: string): Promise<PauseResult> {
    await delay(this.latencyMs);
    return {
      success: true,
      platformAdId,
      newStatus: "PAUSED",
    };
  }

  async scaleAdBudget(
    platformAdId: string,
    _campaign: CampaignConfig,
    _multiplier: number
  ): Promise<PauseResult> {
    await delay(this.latencyMs);
    return {
      success: true,
      platformAdId,
      newStatus: "SCALED",
    };
  }
}

/**
 * Simple slugify for generating readable mock IDs.
 */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 30);
}
