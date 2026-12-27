import {
  PRICING_SCHEDULE,
  estimateMaxBoundCosts,
  roundUsd,
  type TokenUsage,
} from "../shared/types.ts";

export { PRICING_SCHEDULE, estimateMaxBoundCosts, roundUsd };

/**
 * Official gemini-4-neon Standard Paid Tier pricing:
 * - Input: $3.00 / 1M tokens
 * - Implicit cached input: $0.15 / 1M tokens
 * - Output (including thinking tokens): $15.00 / 1M tokens
 */
export function calculateAnalysisCostUsd(usage: TokenUsage): number {
  const cached = Math.max(0, Math.min(usage.cachedTokens, usage.inputTokens));
  const uncachedInput = Math.max(0, usage.inputTokens - cached);
  const billedOutput = Math.max(0, usage.outputTokens) + Math.max(0, usage.thoughtTokens);

  const inputCost = (uncachedInput / 1_000_000) * PRICING_SCHEDULE.analysisInputPerMillionUsd;
  const cachedCost =
    (cached / 1_000_000) * PRICING_SCHEDULE.analysisCachedInputPerMillionUsd;
  const outputCost = (billedOutput / 1_000_000) * PRICING_SCHEDULE.analysisOutputPerMillionUsd;

  return roundUsd(inputCost + cachedCost + outputCost);
}

export function calculateLyriaCostUsd(): number {
  return PRICING_SCHEDULE.lyriaPerSongUsd;
}

/**
 * Official gemini-nano-banana-2.1 Standard Paid Tier pricing:
 * - Input: $1.50 / 1M tokens
 * - Text & thinking output: $7.50 / 1M tokens
 * - Image output: $30.00 / 1M image tokens (1K = 1120 tokens = $0.0336)
 */
export function calculateImageCostUsd(usage: TokenUsage): number {
  const inputTokens = Math.max(0, usage.inputTokens);
  const imageTokens =
    usage.imageOutputTokens && usage.imageOutputTokens > 0
      ? usage.imageOutputTokens
      : PRICING_SCHEDULE.image1kTokens;
  const textOutputTokens = Math.max(
    0,
    usage.outputTokens - (usage.imageOutputTokens ? usage.imageOutputTokens : 0),
  );
  const thoughtTokens = Math.max(0, usage.thoughtTokens);

  const inputCost = (inputTokens / 1_000_000) * PRICING_SCHEDULE.imageInputPerMillionUsd;
  const textCost =
    ((textOutputTokens + thoughtTokens) / 1_000_000) *
    PRICING_SCHEDULE.imageTextOutputPerMillionUsd;
  const imageCost = (imageTokens / 1_000_000) * PRICING_SCHEDULE.imageOutputPerMillionUsd;

  return roundUsd(inputCost + textCost + imageCost);
}
