/**
 * Supported ad platforms.
 */
export type Platform = "meta" | "google" | "mock";

/**
 * Payload for uploading a creative asset to a platform.
 */
export interface AdCreativePayload {
  /** Local or remote URL of the creative asset */
  assetUrl: string;
  /** Display name for the creative */
  name: string;
  /** Ad copy / primary text */
  copyText: string;
  /** Call-to-action text */
  ctaText: string;
  /** Optional headline (Meta) */
  headline?: string;
  /** Optional description */
  description?: string;
  /** Landing page URL */
  landingPageUrl: string;
}

/**
 * Campaign-level configuration.
 */
export interface CampaignConfig {
  /** Campaign ID on the platform */
  campaignId: string;
  /** Ad account ID */
  adAccountId: string;
  /** Daily budget in cents */
  dailyBudgetCents: number;
  /** Optimization goal */
  optimizationGoal: "CONVERSIONS" | "LINK_CLICKS" | "IMPRESSIONS" | "REACH";
  /** Bid strategy */
  bidStrategy?: "LOWEST_COST" | "TARGET_COST" | "BID_CAP";
}

/**
 * Audience targeting configuration.
 */
export interface AudienceConfig {
  /** Age range */
  ageMin?: number;
  ageMax?: number;
  /** Gender targeting */
  genders?: ("male" | "female" | "all")[];
  /** Geographic targeting (country codes) */
  countries?: string[];
  /** Interest-based targeting IDs */
  interests?: string[];
  /** Custom audience IDs */
  customAudiences?: string[];
  /** Lookalike audience IDs */
  lookalikeAudiences?: string[];
}

/**
 * Credentials for connecting to a platform.
 */
export interface PlatformCredentials {
  /** Platform type */
  platform: Platform;
  /** Access token */
  accessToken?: string;
  /** API key (Google) */
  apiKey?: string;
  /** Developer token (Google) */
  developerToken?: string;
  /** Ad account ID */
  adAccountId?: string;
  /** Whether to run in dry-run mode (no real API calls) */
  dryRun?: boolean;
}

/**
 * Result of pushing a variant to a platform.
 */
export interface PushResult {
  success: boolean;
  platformAdId?: string;
  platformAdSetId?: string;
  platformCreativeId?: string;
  error?: string;
  dryRun: boolean;
}

/**
 * Metrics pulled from a platform for a specific ad.
 */
export interface MetricsResult {
  platformAdId: string;
  platform: Platform;
  impressions: number;
  clicks: number;
  spend: number;
  ctr: number;
  cpm: number;
  conversions: number;
  conversionRate: number;
  costPerConversion: number;
  /** Platform-specific extra fields */
  extra?: Record<string, unknown>;
  /** Timestamp of the metrics snapshot */
  fetchedAt: string;
}

/**
 * Result of pausing or scaling an ad.
 */
export interface PauseResult {
  success: boolean;
  platformAdId: string;
  newStatus: "PAUSED" | "ACTIVE" | "SCALED";
  error?: string;
}

/**
 * The interface every platform adapter must implement.
 */
export interface AdPlatformAdapter {
  readonly platform: Platform;

  /** Upload a creative asset and return a platform creative ID */
  uploadCreative(
    payload: AdCreativePayload,
    campaign: CampaignConfig
  ): Promise<PushResult>;

  /** Create an ad set / ad group for a variant */
  createAdSet(
    name: string,
    campaign: CampaignConfig,
    audience: AudienceConfig
  ): Promise<PushResult>;

  /** Push a fully assembled variant ad to the platform */
  pushVariant(
    payload: AdCreativePayload,
    campaign: CampaignConfig,
    audience: AudienceConfig
  ): Promise<PushResult>;

  /** Pull performance metrics for a specific ad */
  pullMetrics(platformAdId: string): Promise<MetricsResult>;

  /** Pause a running ad */
  pauseAd(platformAdId: string): Promise<PauseResult>;

  /** Scale an ad's budget (multiplier, e.g. 1.5 = +50%) */
  scaleAdBudget(
    platformAdId: string,
    campaign: CampaignConfig,
    multiplier: number
  ): Promise<PauseResult>;
}
