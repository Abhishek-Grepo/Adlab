import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, DIMENSION_PROMPTS } from "./prompts.js";
import type {
  CreativeInput,
  GenerationConfig,
  GeneratedVariant,
  ClaudeVariantResponse,
  VariantDimension,
} from "./types.js";

const DEFAULT_MODEL = "claude-sonnet-4-20250514";

/**
 * Generate ad creative variants using Claude.
 *
 * For each requested dimension, calls Claude with a crafted prompt and parses
 * the structured JSON response into GeneratedVariant objects. Always includes
 * the original creative as a "CONTROL" variant.
 */
export async function generateVariants(
  creative: CreativeInput,
  config: GenerationConfig
): Promise<GeneratedVariant[]> {
  const client = new Anthropic();
  const model = config.model ?? DEFAULT_MODEL;
  const variants: GeneratedVariant[] = [];

  // Always include the control (original) variant
  variants.push({
    dimension: "CONTROL",
    generatedCopy: creative.copyText,
    generatedCta: creative.ctaText,
    claudePrompt: "(original creative — no prompt sent)",
    claudeModel: model,
    isControl: true,
  });

  // Generate variants for each requested dimension
  for (const dimension of config.dimensions) {
    const promptBuilder = DIMENSION_PROMPTS[dimension];
    const userPrompt = promptBuilder(creative, config.maxVariants);

    try {
      const message = await client.messages.create({
        model,
        max_tokens: 2048,
        messages: [{ role: "user", content: userPrompt }],
        system: SYSTEM_PROMPT,
      });

      // Extract text content from the response
      const textBlock = message.content.find((b) => b.type === "text");
      if (!textBlock || textBlock.type !== "text") {
        console.warn(
          `No text response from Claude for dimension ${dimension}`
        );
        continue;
      }

      const parsed = parseClaudeResponse(textBlock.text, dimension);

      for (const v of parsed) {
        variants.push({
          dimension,
          generatedCopy: v.copy,
          generatedCta: v.cta,
          generatedVisualBrief: v.visualBrief,
          audienceAngle: v.audienceAngle,
          toneDescription: v.toneDescription,
          claudePrompt: userPrompt,
          claudeModel: model,
        });
      }
    } catch (err) {
      console.error(`Error generating ${dimension} variants:`, err);
      throw err;
    }
  }

  return variants;
}

/**
 * Parse Claude's JSON response into variant objects.
 * Handles cases where Claude wraps JSON in markdown code fences.
 */
function parseClaudeResponse(
  raw: string,
  _dimension: VariantDimension
): ClaudeVariantResponse["variants"] {
  // Strip markdown code fences if present
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
  }

  try {
    const data = JSON.parse(cleaned) as ClaudeVariantResponse;
    if (!Array.isArray(data.variants)) {
      console.warn("Claude response missing variants array, wrapping:", cleaned);
      return [data as unknown as ClaudeVariantResponse["variants"][number]];
    }
    return data.variants;
  } catch (err) {
    console.error("Failed to parse Claude JSON response:", cleaned);
    throw new Error(`Failed to parse Claude response as JSON: ${err}`);
  }
}
