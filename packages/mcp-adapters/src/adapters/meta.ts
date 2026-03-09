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
 * Meta (Facebook/Instagram) Ads adapter.
 *
 * In live mode, uses the Anthropic SDK with MCP servers to call the Meta
 * Marketing API. In dryRun mode, returns mock results.
 */
export class MetaAdsAdapter implements AdPlatformAdapter {
  readonly platform = "meta" as const;
  private credentials: PlatformCredentials;
  private dryRun: boolean;

  constructor(credentials: PlatformCredentials) {
    this.credentials = credentials;
    this.dryRun = credentials.dryRun ?? true;
  }

  /**
   * Call a Meta Marketing API tool via Claude MCP.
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
          content: `Call the Meta Marketing API tool "${toolName}" with the following parameters: ${JSON.stringify(input)}. Return only the raw API result.`,
        },
      ],
      // @ts-expect-error — mcp_servers is available in newer SDK versions
      mcp_servers: [
        {
          type: "url",
          url: "https://mcp.meta.com/marketing-api",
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
        platformCreativeId: `meta_creative_dry_${Date.now()}`,
        dryRun: true,
      };
    }

    try {
      const result = await this.callMcp("create_ad_creative", {
        ad_account_id: campaign.adAccountId,
        name: payload.name,
        object_story_spec: {
          link_data: {
            link: payload.landingPageUrl,
            message: payload.copyText,
            call_to_action: {
              type: "LEARN_MORE",
              value: { link: payload.landingPageUrl },
            },
            image_url: payload.assetUrl,
            name: payload.headline ?? payload.name,
            description: payload.description,
          },
        },
      });

      const creativeId = extractMcpResult(result, "id");

      return {
        success: !!creativeId,
        platformCreativeId: creativeId,
        error: creativeId ? undefined : "No creative ID returned from Meta API",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Meta uploadCreative failed: ${err}`,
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
        platformAdSetId: `meta_adset_dry_${Date.now()}`,
        dryRun: true,
      };
    }

    try {
      const targeting: Record<string, unknown> = {};
      if (audience.ageMin) targeting.age_min = audience.ageMin;
      if (audience.ageMax) targeting.age_max = audience.ageMax;
      if (audience.countries)
        targeting.geo_locations = { countries: audience.countries };
      if (audience.interests)
        targeting.flexible_spec = [
          { interests: audience.interests.map((id) => ({ id })) },
        ];
      if (audience.customAudiences)
        targeting.custom_audiences = audience.customAudiences.map((id) => ({
          id,
        }));

      const result = await this.callMcp("create_ad_set", {
        ad_account_id: campaign.adAccountId,
        campaign_id: campaign.campaignId,
        name,
        daily_budget: campaign.dailyBudgetCents,
        optimization_goal: campaign.optimizationGoal,
        billing_event: "IMPRESSIONS",
        bid_strategy: campaign.bidStrategy ?? "LOWEST_COST",
        targeting,
        status: "PAUSED",
      });

      const adSetId = extractMcpResult(result, "id");

      return {
        success: !!adSetId,
        platformAdSetId: adSetId,
        error: adSetId ? undefined : "No ad set ID returned from Meta API",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Meta createAdSet failed: ${err}`,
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
        platformAdId: `meta_ad_dry_${ts}`,
        platformAdSetId: `meta_adset_dry_${ts}`,
        platformCreativeId: `meta_creative_dry_${ts}`,
        dryRun: true,
      };
    }

    // Step 1: Upload creative
    const creativeResult = await this.uploadCreative(payload, campaign);
    if (!creativeResult.success) return creativeResult;

    // Step 2: Create ad set
    const adSetResult = await this.createAdSet(
      `AdSet - ${payload.name}`,
      campaign,
      audience
    );
    if (!adSetResult.success) return adSetResult;

    // Step 3: Create the ad itself
    try {
      const result = await this.callMcp("create_ad", {
        ad_account_id: campaign.adAccountId,
        adset_id: adSetResult.platformAdSetId,
        creative_id: creativeResult.platformCreativeId,
        name: payload.name,
        status: "PAUSED",
      });

      const adId = extractMcpResult(result, "id");

      return {
        success: !!adId,
        platformAdId: adId,
        platformAdSetId: adSetResult.platformAdSetId,
        platformCreativeId: creativeResult.platformCreativeId,
        error: adId ? undefined : "No ad ID returned from Meta API",
        dryRun: false,
      };
    } catch (err) {
      return {
        success: false,
        error: `Meta pushVariant failed: ${err}`,
        dryRun: false,
      };
    }
  }

  async pullMetrics(platformAdId: string): Promise<MetricsResult> {
    if (this.dryRun) {
      await delay(50);
      return mockMetrics(platformAdId, platformAdId, "meta");
    }

    try {
      const result = await this.callMcp("get_ad_insights", {
        ad_id: platformAdId,
        fields: [
          "impressions",
          "clicks",
          "spend",
          "ctr",
          "cpm",
          "actions",
          "cost_per_action_type",
        ],
        date_preset: "last_7d",
      });

      const impressions = Number(extractMcpResult(result, "impressions")) || 0;
      const clicks = Number(extractMcpResult(result, "clicks")) || 0;
      const spend = Number(extractMcpResult(result, "spend")) || 0;
      const ctr = Number(extractMcpResult(result, "ctr")) || 0;
      const cpm = Number(extractMcpResult(result, "cpm")) || 0;

      return {
        platformAdId,
        platform: "meta",
        impressions,
        clicks,
        spend,
        ctr,
        cpm,
        conversions: 0,
        conversionRate: 0,
        costPerConversion: 0,
        fetchedAt: new Date().toISOString(),
      };
    } catch (err) {
      console.error("Meta pullMetrics failed:", err);
      // Fall back to mock on error
      return mockMetrics(platformAdId, platformAdId, "meta");
    }
  }

  async pauseAd(platformAdId: string): Promise<PauseResult> {
    if (this.dryRun) {
      await delay(50);
      return { success: true, platformAdId, newStatus: "PAUSED" };
    }

    try {
      await this.callMcp("update_ad", {
        ad_id: platformAdId,
        status: "PAUSED",
      });

      return { success: true, platformAdId, newStatus: "PAUSED" };
    } catch (err) {
      return {
        success: false,
        platformAdId,
        newStatus: "PAUSED",
        error: `Meta pauseAd failed: ${err}`,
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
      const newBudget = Math.round(campaign.dailyBudgetCents * multiplier);

      await this.callMcp("update_ad_set", {
        ad_account_id: campaign.adAccountId,
        campaign_id: campaign.campaignId,
        daily_budget: newBudget,
      });

      return { success: true, platformAdId, newStatus: "SCALED" };
    } catch (err) {
      return {
        success: false,
        platformAdId,
        newStatus: "ACTIVE",
        error: `Meta scaleAdBudget failed: ${err}`,
      };
    }
  }
}
