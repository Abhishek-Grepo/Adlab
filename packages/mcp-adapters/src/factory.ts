import type { AdPlatformAdapter, Platform, PlatformCredentials } from "./types.js";
import { MetaAdsAdapter } from "./adapters/meta.js";
import { GoogleAdsAdapter } from "./adapters/google.js";
import { MockAdapter } from "./adapters/mock.js";

/**
 * Factory function to create the appropriate platform adapter.
 *
 * @param platform - Target ad platform
 * @param credentials - Platform-specific credentials (pass dryRun: true for testing)
 * @returns An AdPlatformAdapter instance
 */
export function createAdapter(
  platform: Platform,
  credentials?: PlatformCredentials
): AdPlatformAdapter {
  switch (platform) {
    case "meta":
      return new MetaAdsAdapter(
        credentials ?? { platform: "meta", dryRun: true }
      );

    case "google":
      return new GoogleAdsAdapter(
        credentials ?? { platform: "google", dryRun: true }
      );

    case "mock":
      return new MockAdapter();

    default: {
      const _exhaustive: never = platform;
      throw new Error(`Unsupported platform: ${_exhaustive}`);
    }
  }
}
