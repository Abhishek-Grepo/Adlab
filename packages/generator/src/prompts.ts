import type { CreativeInput, VariantDimension } from "./types.js";

/**
 * Build a context block describing the creative so Claude has full picture.
 */
function creativeContext(creative: CreativeInput): string {
  const parts: string[] = [
    `Asset type: ${creative.assetType}`,
    `File: ${creative.fileName}`,
  ];
  if (creative.copyText) {
    parts.push(`Current copy/headline: "${creative.copyText}"`);
  }
  if (creative.ctaText) {
    parts.push(`Current CTA: "${creative.ctaText}"`);
  }
  if (creative.dimensions) {
    parts.push(
      `Canvas size: ${creative.dimensions.width}x${creative.dimensions.height}px`
    );
  }
  return parts.join("\n");
}

/**
 * System prompt shared across all variant generation calls.
 */
export const SYSTEM_PROMPT = `You are an elite performance-marketing copywriter and creative strategist.
Your job is to generate high-converting ad creative variants for A/B testing.

Rules:
- Every variant must be meaningfully different from the original — not a trivial word swap.
- Maintain brand voice unless explicitly asked to shift tone.
- Keep copy concise — ads have limited space. Headlines <=10 words, body <=25 words.
- CTAs should be 2-5 words, action-oriented.
- When suggesting visual changes, be specific and actionable (exact colors, layout shifts, crop ratios).
- Return ONLY valid JSON matching the requested schema. No markdown, no commentary.`;

/**
 * Prompt templates keyed by VariantDimension.
 * Each returns a user-message string ready to send to Claude.
 */
export const DIMENSION_PROMPTS: Record<
  VariantDimension,
  (creative: CreativeInput, maxVariants: number) => string
> = {
  COPY: (creative, maxVariants) => `Generate ${maxVariants} headline & body copy variants for this ad creative.

Creative context:
${creativeContext(creative)}

For each variant, rewrite the headline and body copy to improve click-through rate.
Try different angles: benefit-led, curiosity-driven, problem-agitation, social proof, urgency.

Return JSON:
{
  "variants": [
    { "copy": "<full rewritten copy including headline and body>" }
  ]
}`,

  VISUAL_BRIEF: (creative, maxVariants) => `Generate ${maxVariants} visual design brief variants for this ad creative.

Creative context:
${creativeContext(creative)}

For each variant, suggest specific visual changes that could improve engagement:
- Layout restructuring (e.g., move CTA above fold, use Z-pattern)
- Color adjustments (specific hex values or color psychology rationale)
- Crop / framing suggestions (aspect ratios, focal point)
- Typography changes (size hierarchy, font style direction)
- Visual hierarchy improvements

Return JSON:
{
  "variants": [
    { "visualBrief": "<detailed, actionable design brief>" }
  ]
}`,

  AUDIENCE_ANGLE: (creative, maxVariants) => `Generate ${maxVariants} audience-angle variants for this ad creative.

Creative context:
${creativeContext(creative)}

Reposition the creative for different audience motivations:
- Price-led: emphasize value, savings, deals
- Aspirational: lifestyle upgrade, status, transformation
- Social proof: reviews, user counts, testimonials
- Fear of missing out: scarcity, limited time, exclusivity
- Problem-solution: pain point identification and resolution

For each variant, provide the rewritten copy AND describe the target audience angle.

Return JSON:
{
  "variants": [
    { "copy": "<rewritten copy for this angle>", "audienceAngle": "<description of the angle and target audience>" }
  ]
}`,

  CTA: (creative, maxVariants) => `Generate ${maxVariants} call-to-action variants for this ad creative.

Creative context:
${creativeContext(creative)}

Create compelling CTA alternatives. Consider:
- Action verbs: Get, Start, Claim, Unlock, Discover, Try, Join
- Urgency: Now, Today, Before it's gone
- Benefit framing: "Get My Free Guide" vs "Download"
- First person: "Start My Trial" vs "Start Your Trial"
- Specificity: "Save 40% Today" vs "Shop Now"

Each CTA must be 2-5 words and action-oriented.

Return JSON:
{
  "variants": [
    { "cta": "<new CTA text>" }
  ]
}`,

  TONE: (creative, maxVariants) => `Generate ${maxVariants} tone-shifted variants for this ad creative.

Creative context:
${creativeContext(creative)}

Rewrite the copy in distinctly different tones:
- Urgent / high-energy: countdown language, exclamation, bold claims
- Soft-sell / consultative: helpful, educational, no pressure
- Playful / witty: humor, wordplay, casual voice
- Premium / luxury: sophisticated, exclusive, refined language
- Direct / no-nonsense: short sentences, facts, clear value prop

For each variant, provide the rewritten copy AND name the tone used.

Return JSON:
{
  "variants": [
    { "copy": "<rewritten copy in this tone>", "toneDescription": "<name and description of the tone>" }
  ]
}`,
};
