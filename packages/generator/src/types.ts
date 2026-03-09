/**
 * Variant dimensions — the axes along which we generate ad creative variations.
 */
export type VariantDimension =
  | "COPY"
  | "VISUAL_BRIEF"
  | "AUDIENCE_ANGLE"
  | "CTA"
  | "TONE";

/**
 * Input creative that we want to generate variants for.
 */
export interface CreativeInput {
  /** Internal creative ID */
  id: string;
  /** Type of ad asset: image, video, carousel, etc. */
  assetType: "image" | "video" | "carousel" | "html";
  /** Existing headline / body copy on the creative */
  copyText?: string;
  /** Existing call-to-action text */
  ctaText?: string;
  /** Original file name (used for context) */
  fileName: string;
  /** Canvas dimensions if known */
  dimensions?: { width: number; height: number };
}

/**
 * Configuration for variant generation.
 */
export interface GenerationConfig {
  /** Maximum number of variants to generate per dimension */
  maxVariants: number;
  /** Which dimensions to generate variants along */
  dimensions: VariantDimension[];
  /** Claude model to use (defaults to claude-sonnet-4-20250514) */
  model?: string;
}

/**
 * A single generated variant returned by the generator.
 */
export interface GeneratedVariant {
  /** Which dimension this variant was generated for */
  dimension: VariantDimension | "CONTROL";
  /** Rewritten copy text (for COPY, AUDIENCE_ANGLE, TONE dimensions) */
  generatedCopy?: string;
  /** Rewritten CTA text (for CTA dimension) */
  generatedCta?: string;
  /** Visual layout / design brief (for VISUAL_BRIEF dimension) */
  generatedVisualBrief?: string;
  /** Target audience angle description (for AUDIENCE_ANGLE dimension) */
  audienceAngle?: string;
  /** Tone description (for TONE dimension) */
  toneDescription?: string;
  /** The prompt that was sent to Claude */
  claudePrompt: string;
  /** The model that was used */
  claudeModel: string;
  /** Whether this is the original / control variant */
  isControl?: boolean;
}

/**
 * The structured JSON shape we ask Claude to return per variant.
 */
export interface ClaudeVariantResponse {
  variants: Array<{
    copy?: string;
    cta?: string;
    visualBrief?: string;
    audienceAngle?: string;
    toneDescription?: string;
  }>;
}
