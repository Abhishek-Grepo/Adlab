// Types
export type {
  Platform,
  AdCreativePayload,
  CampaignConfig,
  AudienceConfig,
  PlatformCredentials,
  PushResult,
  MetricsResult,
  PauseResult,
  AdPlatformAdapter,
} from "./types.js";

// Adapters
export { MetaAdsAdapter } from "./adapters/meta.js";
export { GoogleAdsAdapter } from "./adapters/google.js";
export { MockAdapter } from "./adapters/mock.js";

// Factory
export { createAdapter } from "./factory.js";

// Helpers
export { extractMcpResult, mockMetrics, delay } from "./helpers.js";
