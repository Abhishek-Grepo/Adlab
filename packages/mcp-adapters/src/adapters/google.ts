import Anthropic from "@anthropic-ai/sdk";
import type {
  AdPlatformAdapter,
  AdCreativePayload,
  AudienceConfig,
  CampaignConfig,
  MetricsResult,
  PauseResult,
  PlatformCredentials,
  PushResult,
} from "../types.js";
import { extractMcpResult, mockMetrics, delay } from "../helpers.js";

/**
 * Google Ads adapter.
 *
 * Maps AdLab concepts to Google Ads API concepts:
 * - Ad Set -> Ad Group
 * - Creative -> Ad (responsive search ad / responsive display ad)
 * - Metrics include cost_micros, quality_score
 */
export class GoogleAdsAdapter implements AdPlatformAdapter {
  readonly platform = "google" as const;
  private credentials: PlatformCredentials;
  private dryRun: boolean;

  constructor(credentials: PlatformCredentials) {
    this.credentials = credentials;
    this.dryRun = credentials.dryRun ?? true;
  }

  /**
   * Call a Google Ads API tool via Claude MCP.
   */
  private async callMcp(
    toolName: string,
    input: Record<string, unknown>
  ): Promise<unknown> {
    const client = new Anthropic();

    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: `Call the Google Ads API tool "${toolName}" with the following parameters: ${JSON.stringify(input)}. Return only the raw API result.`,
        },
      ],
      // @ts-expect-error — mcp_servers is available in newer SDK versions
      mcp_servers: [
        {
          type: "url",
          url: "https://mcp.googleapis.com/ads",
          authorization_token: this.credentials.accessToken,
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (textBlock && textBlock.type === "text") {
      try {
        return JSON.parse(textBlock.text);
      } catch {
        return textBlock.text;
      }
    }
    return null;
  }

  async uploadCreative(
    payload: AdCreativePayload,
    campaign: CampaignConfig
  ): Promise<PushResult> {
    if (this.dryRun) {
      await delay(100);
      return {
        success: true,
        platformCreativeId: `google_asset_dry_${Date.now()}`,
        dryRun: true,
      };
    }

    try {
      const result = await this.callMcp("mutate_assets", {
        customer_id: campaign.adAccountId,
        operations: [
          {
            create: {
              name: payload.name,
              type: "IMAGE",
              image_asset: { data: payload.assetUrl },
            },
          },
        ],
      });

      const assetId = extractMcpResult(result, "resource_name");

      return {
        success: !!assetId,
        platformCreativeId: assetId,
        error: assetId ? undefined : "No asset resource_name returned from Google Ads",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Google uploadCreative failed: ${err}`,
        dryRun: false,
      };
    }
  }

  async createAdSet(
    name: string,
    campaign: CampaignConfig,
    audience: AudienceConfig
  ): Promise<PushResult> {
    if (this.dryRun) {
      await delay(100);
      return {
        success: true,
        platformAdSetId: `google_adgroup_dry_${Date.now()}`,
        dryRun: true,
      };
    }

    try {
      // In Google Ads, "ad sets" are "ad groups"
      const adGroupInput: Record<string, unknown> = {
        customer_id: campaign.adAccountId,
        operations: [
          {
            create: {
              name,
              campaign: `customers/${campaign.adAccountId}/campaigns/${campaign.campaignId}`,
              type: "DISPLAY_STANDARD",
              status: "PAUSED",
              cpc_bid_micros: campaign.dailyBudgetCents * 100, // cents to micros approx
            },
          },
        ],
      };

      // Audience targeting is applied as criteria on the ad group
      if (audience.countries?.length || audience.interests?.length) {
        // These would be applied as ad group criteria in a follow-up call
        adGroupInput._targeting_note =
          "Audience criteria will be applied as ad group criteria";
      }

      const result = await this.callMcp("mutate_ad_groups", adGroupInput);

      const adGroupId = extractMcpResult(result, "resource_name");

      return {
        success: !!adGroupId,
        platformAdSetId: adGroupId,
        error: adGroupId
          ? undefined
          : "No ad group resource_name returned from Google Ads",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Google createAdSet (ad group) failed: ${err}`,
        dryRun: false,
      };
    }
  }

  async pushVariant(
    payload: AdCreativePayload,
    campaign: CampaignConfig,
    audience: AudienceConfig
  ): Promise<PushResult> {
    if (this.dryRun) {
      await delay(200);
      const ts = Date.now();
      return {
        success: true,
        platformAdId: `google_ad_dry_${ts}`,
        platformAdSetId: `google_adgroup_dry_${ts}`,
        platformCreativeId: `google_asset_dry_${ts}`,
        dryRun: true,
      };
    }

    // Step 1: Upload asset
    const assetResult = await this.uploadCreative(payload, campaign);
    if (!assetResult.success) return assetResult;

    // Step 2: Create ad group
    const adGroupResult = await this.createAdSet(
      `AdGroup - ${payload.name}`,
      campaign,
      audience
    );
    if (!adGroupResult.success) return adGroupResult;

    // Step 3: Create the ad (responsive display ad)
    try {
      const result = await this.callMcp("mutate_ad_group_ads", {
        customer_id: campaign.adAccountId,
        operations: [
          {
            create: {
              ad_group: adGroupResult.platformAdSetId,
              ad: {
                responsive_display_ad: {
                  headlines: [{ text: payload.headline ?? payload.name }],
                  descriptions: [{ text: payload.copyText }],
                  marketing_images: [
                    { asset: assetResult.platformCreativeId },
                  ],
                  call_to_action_text: payload.ctaText,
                  final_urls: [payload.landingPageUrl],
                },
              },
              status: "PAUSED",
            },
          },
        ],
      });

      const adId = extractMcpResult(result, "resource_name");

      return {
        success: !!adId,
        platformAdId: adId,
        platformAdSetId: adGroupResult.platformAdSetId,
        platformCreativeId: assetResult.platformCreativeId,
        error: adId ? undefined : "No ad resource_name returned from Google Ads",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Google pushVariant failed: ${err}`,
        dryRun: false,
      };
    }
  }

  async pullMetrics(platformAdId: string): Promise<MetricsResult> {
    if (this.dryRun) {
      await delay(50);
      const metrics = mockMetrics(platformAdId, platformAdId, "google");
      // Add Google-specific fields
      metrics.extra = {
        cost_micros: Math.round(metrics.spend * 1_000_000),
        quality_score: Math.floor(Math.random() * 4) + 6, // 6-10
      };
      return metrics;
    }

    try {
      const result = await this.callMcp("search_google_ads", {
        customer_id: this.credentials.adAccountId,
        query: `
          SELECT
            ad_group_ad.ad.id,
            metrics.impressions,
            metrics.clicks,
            metrics.cost_micros,
            metrics.ctr,
            metrics.average_cpm,
            metrics.conversions,
            metrics.cost_per_conversion,
            ad_group.quality_info.quality_score
          FROM ad_group_ad
          WHERE ad_group_ad.ad.id = '${platformAdId}'
          AND segments.date DURING LAST_7_DAYS
        `,
      });

      const impressions = Number(extractMcpResult(result, "impressions")) || 0;
      const clicks = Number(extractMcpResult(result, "clicks")) || 0;
      const costMicros = Number(extractMcpResult(result, "cost_micros")) || 0;
      const spend = costMicros / 1_000_000;
      const ctr = Number(extractMcpResult(result, "ctr")) || 0;
      const cpm = Number(extractMcpResult(result, "average_cpm")) || 0;
      const conversions =
        Number(extractMcpResult(result, "conversions")) || 0;
      const qualityScore =
        Number(extractMcpResult(result, "quality_score")) || 0;

      return {
        platformAdId,
        platform: "google",
        impressions,
        clicks,
        spend,
        ctr,
        cpm,
        conversions,
        conversionRate: clicks > 0 ? conversions / clicks : 0,
        costPerConversion:
          conversions > 0 ? spend / conversions : 0,
        extra: { cost_micros: costMicros, quality_score: qualityScore },
        fetchedAt: new Date().toISOString(),
      };
    } catch (err) {
      console.error("Google pullMetrics failed:", err);
      return mockMetrics(platformAdId, platformAdId, "google");
    }
  }

  async pauseAd(platformAdId: string): Promise<PauseResult> {
    if (this.dryRun) {
      await delay(50);
      return { success: true, platformAdId, newStatus: "PAUSED" };
    }

    try {
      await this.callMcp("mutate_ad_group_ads", {
        customer_id: this.credentials.adAccountId,
        operations: [
          {
            update: {
              resource_name: platformAdId,
              status: "PAUSED",
            },
            update_mask: "status",
          },
        ],
      });

      return { success: true, platformAdId, newStatus: "PAUSED" };
    } catch (err) {
      return {
        success: false,
        platformAdId,
        newStatus: "PAUSED",
        error: `Google pauseAd failed: ${err}`,
      };
    }
  }

  async scaleAdBudget(
    platformAdId: string,
    campaign: CampaignConfig,
    multiplier: number
  ): Promise<PauseResult> {
    if (this.dryRun) {
      await delay(50);
      return { success: true, platformAdId, newStatus: "SCALED" };
    }

    try {
      // In Google Ads, budget is at the campaign level
      const newBudgetMicros = Math.round(
        campaign.dailyBudgetCents * 10_000 * multiplier
      ); // cents -> micros

      await this.callMcp("mutate_campaign_budgets", {
        customer_id: campaign.adAccountId,
        operations: [
          {
            update: {
              resource_name: `customers/${campaign.adAccountId}/campaignBudgets/${campaign.campaignId}`,
              amount_micros: newBudgetMicros,
            },
            update_mask: "amount_micros",
          },
        ],
      });

      return { success: true, platformAdId, newStatus: "SCALED" };
    } catch (err) {
      return {
        success: false,
        platformAdId,
        newStatus: "ACTIVE",
        error: `Google scaleAdBudget failed: ${err}`,
      };
    }
  }
}
