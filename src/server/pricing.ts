import {
  PRICING_SCHEDULE,
  estimateMaxBoundCosts,
  roundUsd,
  type TokenUsage,
} from "../shared/types.ts";

export { PRICING_SCHEDULE, estimateMaxBoundCosts, roundUsd };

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
