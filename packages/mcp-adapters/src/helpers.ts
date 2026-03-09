import type { MetricsResult, Platform } from "./types.js";

/**
 * Extract a specific field from an MCP tool result block.
 * MCP tool results come as arrays of content blocks; this digs into them.
 */
export function extractMcpResult(
  data: unknown,
  field: string
): string | undefined {
  // Handle array of content blocks (MCP format)
  if (Array.isArray(data)) {
    for (const block of data) {
      if (
        typeof block === "object" &&
        block !== null &&
        "type" in block &&
        (block as Record<string, unknown>).type === "text"
      ) {
        const text = (block as Record<string, unknown>).text;
        if (typeof text === "string") {
          try {
            const parsed = JSON.parse(text);
            if (typeof parsed === "object" && parsed !== null && field in parsed) {
              return String(parsed[field]);
            }
          } catch {
            // Not JSON, try to find field in plain text
            const regex = new RegExp(`"?${field}"?\\s*[:=]\\s*"?([^",}\\n]+)"?`);
            const match = text.match(regex);
            if (match) return match[1].trim();
          }
        }
      }
    }
  }

  // Handle plain object
  if (typeof data === "object" && data !== null && field in data) {
    return String((data as Record<string, unknown>)[field]);
  }

  return undefined;
}

/**
 * Generate synthetic / mock metrics for a variant.
 * Uses the variantId as a seed so the same variant always produces similar numbers.
 */
export function mockMetrics(
  variantId: string,
  platformAdId: string,
  platform: Platform
): MetricsResult {
  // Simple deterministic hash from variantId
  let hash = 0;
  for (let i = 0; i < variantId.length; i++) {
    const char = variantId.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit int
  }
  const seed = Math.abs(hash);

  // Seeded pseudo-random using the hash
  const rand = (min: number, max: number, offset = 0): number => {
    const x = Math.sin(seed + offset) * 10000;
    const normalized = x - Math.floor(x); // 0..1
    return min + normalized * (max - min);
  };

  const impressions = Math.floor(rand(500, 15000, 1));
  const ctr = rand(0.01, 0.04, 2); // 1% - 4%
  const clicks = Math.floor(impressions * ctr);
  const cpm = rand(0.5, 2.0, 3); // $0.50 - $2.00
  const spend = (impressions / 1000) * cpm;
  const conversionRate = rand(0.01, 0.08, 4); // 1% - 8% of clicks
  const conversions = Math.floor(clicks * conversionRate);
  const costPerConversion = conversions > 0 ? spend / conversions : 0;

  return {
    platformAdId,
    platform,
    impressions,
    clicks,
    spend: Math.round(spend * 100) / 100,
    ctr: Math.round(ctr * 10000) / 10000,
    cpm: Math.round(cpm * 100) / 100,
    conversions,
    conversionRate: Math.round(conversionRate * 10000) / 10000,
    costPerConversion: Math.round(costPerConversion * 100) / 100,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Promise-based delay.
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
