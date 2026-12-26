import type { PricingSchedule, TokenUsage } from "../shared/types.ts";

/**
 * Official Gemini Developer API Paid Tier list pricing:
 * - gemini-helium: $1.50 / 1M input tokens, $0.075 / 1M implicit cached input tokens,
 *   $7.50 / 1M output tokens (including thinking tokens).
 * - lyria-4: $0.10 flat per generated or edited song.
 */
export const PRICING_SCHEDULE: PricingSchedule = {
  heliumInputPerMillionUsd: 1.5,
  heliumCachedInputPerMillionUsd: 0.075,
  heliumOutputPerMillionUsd: 7.5,
  lyriaPerSongUsd: 0.1,
};

export function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function calculateHeliumCostUsd(usage: TokenUsage): number {
  const cached = Math.max(0, Math.min(usage.cachedTokens, usage.inputTokens));
  const uncachedInput = Math.max(0, usage.inputTokens - cached);
  const billedOutput = Math.max(0, usage.outputTokens) + Math.max(0, usage.thoughtTokens);

  const inputCost = (uncachedInput / 1_000_000) * PRICING_SCHEDULE.heliumInputPerMillionUsd;
  const cachedCost = (cached / 1_000_000) * PRICING_SCHEDULE.heliumCachedInputPerMillionUsd;
  const outputCost = (billedOutput / 1_000_000) * PRICING_SCHEDULE.heliumOutputPerMillionUsd;

  return roundUsd(inputCost + cachedCost + outputCost);
}

export function calculateLyriaCostUsd(): number {
  return PRICING_SCHEDULE.lyriaPerSongUsd;
}
