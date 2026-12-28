export type VocalMode = "instrumental" | "vocal";
export type AudioMode = "score" | "ambience" | "silence";
export type SceneStatus = "idle" | "generating" | "failed";
export type CostOperation = "analyze" | "generate" | "edit" | "image";

export type FeatureFlagKey = "audioDecision" | "sceneChunking";
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  audioDecision: true,
  sceneChunking: true,
};

export interface FeatureFlagDescriptor {
  key: FeatureFlagKey;
  enabled: boolean;
  defaultEnabled: boolean;
  source: "env" | "db" | "default";
  description: string;
}

export interface NarrativeBeat {
  timestamp: string;
  cue: string;
}

export interface MusicalBrief {
  title: string;
  recommendedAudioMode?: AudioMode;
  audioRationale?: string;
  ambienceCue?: string;
  authorTone?: string;
  intensity?: string;
  mood: string;
  tempoBpm: string;
  instrumentation: string;
  avoid?: string;
  recommendedSeconds?: number;
  narrativeArc: NarrativeBeat[];
  promptBrief: string;
}

export interface TokenUsage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  imageOutputTokens?: number;
}

export interface SceneImage {
  id: string;
  sceneId: string;
  segmentId?: string | null;
  version: number;
  interactionId: string | null;
  prompt: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  estimatedCostUsd: number;
  costUsd: number;
  createdAt: string;
}

export interface Take {
  id: string;
  sceneId: string;
  segmentId?: string | null;
  version: number;
  parentTakeId: string | null;
  interactionId: string;
  prompt: string;
  songPlan: string;
  audioFilename: string;
  mimeType: string;
  byteSize: number;
  durationSeconds: number | null;
  estimatedCostUsd: number;
  costUsd: number;
  createdAt: string;
}

export interface SceneSegment {
  id: string;
  sceneId: string;
  position: number;
  title: string;
  excerpt: string;
  shiftReason: string;
  wordCount: number;
  targetSeconds: number;
  audioMode: AudioMode;
  audioRationale: string;
  musicalBrief: MusicalBrief | null;
  visualCue: string;
  status: SceneStatus;
  lastError: string | null;
  activeTakeId: string | null;
  activeImageId: string | null;
  image: SceneImage | null;
  images: SceneImage[];
  takes: Take[];
  createdAt: string;
  updatedAt: string;
}

export interface Scene {
  id: string;
  title: string;
  sceneText: string;
  direction: string;
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
  audioMode: AudioMode;
  musicalBrief: MusicalBrief | null;
  status: SceneStatus;
  lastError: string | null;
  activeTakeId: string | null;
  activeImageId: string | null;
  image: SceneImage | null;
  images: SceneImage[];
  segments: SceneSegment[];
  totalEstimatedCostUsd: number;
  totalCostUsd: number;
  createdAt: string;
  updatedAt: string;
  takes: Take[];
}

export interface SceneSummary {
  id: string;
  title: string;
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
  audioMode: AudioMode;
  status: SceneStatus;
  takeCount: number;
  imageCount: number;
  segmentCount: number;
  hasImage: boolean;
  activeTakeId: string | null;
  activeTakeDurationSeconds: number | null;
  totalEstimatedCostUsd: number;
  totalCostUsd: number;
  updatedAt: string;
}

export interface CostEvent {
  id: string;
  sceneId: string | null;
  sceneTitle: string;
  takeId: string | null;
  operation: CostOperation;
  model: string;
  interactionId: string | null;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  estimatedCostUsd: number;
  costUsd: number;
  pricingNote: string;
  createdAt: string;
}

export interface ModelCostBreakdown {
  model: string;
  calls: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  estimatedCostUsd: number;
  costUsd: number;
}

export interface SceneCostBreakdown {
  sceneId: string | null;
  sceneTitle: string;
  deleted: boolean;
  calls: number;
  estimatedCostUsd: number;
  costUsd: number;
  lastActivityAt: string;
}

export interface PricingSchedule {
  analysisModel: string;
  analysisInputPerMillionUsd: number;
  analysisCachedInputPerMillionUsd: number;
  analysisOutputPerMillionUsd: number;
  lyriaPerSongUsd: number;
  imageInputPerMillionUsd: number;
  imageTextOutputPerMillionUsd: number;
  imageOutputPerMillionUsd: number;
  image1kTokens: number;
  image1kBaseUsd: number;
}

export interface CostSummary {
  totalEstimatedCostUsd: number;
  totalCostUsd: number;
  todayCostUsd: number;
  totalCalls: number;
  byModel: ModelCostBreakdown[];
  byScene: SceneCostBreakdown[];
  events: CostEvent[];
  pricing: PricingSchedule;
}

export interface AuthStatus {
  authRequired: boolean;
  authenticated: boolean;
}

export interface ApiKeyStatus {
  configured: boolean;
  source: "custom" | "env" | "none";
  maskedKey: string | null;
}

export interface PublicSharedTake {
  sceneId: string;
  sceneTitle: string;
  segmentTitle?: string | null;
  sceneText: string;
  vocalMode: VocalMode;
  audioMode: AudioMode;
  mood: string | null;
  tempoBpm: string | null;
  instrumentation: string | null;
  take: {
    id: string;
    version: number;
    durationSeconds: number | null;
    byteSize: number;
    songPlan: string;
    createdAt: string;
  };
  image: {
    id: string;
    version: number;
    mimeType: string;
  } | null;
  audioUrl: string;
  downloadUrl: string;
  imageUrl: string | null;
}

export const MIN_TARGET_SECONDS = 45;
export const MAX_TARGET_SECONDS = 300;
export const DEFAULT_MIN_SECONDS = 45;
export const DEFAULT_MAX_SECONDS = 240;
export const MIN_READING_WPM = 120;
export const MAX_READING_WPM = 450;
export const DEFAULT_READING_WPM = 250; // Average high school silent reading speed

export function normalizeReadingWpm(value?: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return DEFAULT_READING_WPM;
  }
  return Math.min(MAX_READING_WPM, Math.max(MIN_READING_WPM, Math.round(value)));
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export interface ReadingAlignment {
  wordCount: number;
  readingWpm: number;
  rawReadingSeconds: number;
  targetSeconds: number;
  clampedTo: "min" | "max" | null;
}

export function computeReadingAlignment(params: {
  sceneText: string;
  readingWpm?: number;
  minSeconds?: number;
  maxSeconds?: number;
}): ReadingAlignment {
  const wordCount = countWords(params.sceneText);
  const readingWpm = normalizeReadingWpm(params.readingWpm);
  const { minSeconds, maxSeconds } = normalizeLengthBounds(
    params.minSeconds,
    params.maxSeconds,
  );
  const rawReadingSeconds =
    wordCount > 0 ? Math.max(1, Math.round((wordCount / readingWpm) * 60)) : minSeconds;

  if (wordCount === 0) {
    return {
      wordCount: 0,
      readingWpm,
      rawReadingSeconds: 0,
      targetSeconds: Math.min(maxSeconds, Math.max(minSeconds, Math.round((minSeconds + maxSeconds) / 2))),
      clampedTo: null,
    };
  }

  if (rawReadingSeconds < minSeconds) {
    return {
      wordCount,
      readingWpm,
      rawReadingSeconds,
      targetSeconds: minSeconds,
      clampedTo: "min",
    };
  }
  if (rawReadingSeconds > maxSeconds) {
    return {
      wordCount,
      readingWpm,
      rawReadingSeconds,
      targetSeconds: maxSeconds,
      clampedTo: "max",
    };
  }
  return {
    wordCount,
    readingWpm,
    rawReadingSeconds,
    targetSeconds: rawReadingSeconds,
    clampedTo: null,
  };
}

export const PRICING_SCHEDULE: PricingSchedule = {
  analysisModel: "gemini-4-neon",
  analysisInputPerMillionUsd: 3.0,
  analysisCachedInputPerMillionUsd: 0.15,
  analysisOutputPerMillionUsd: 15.0,
  lyriaPerSongUsd: 0.1,
  imageInputPerMillionUsd: 1.5,
  imageTextOutputPerMillionUsd: 7.5,
  imageOutputPerMillionUsd: 30,
  image1kTokens: 1120,
  image1kBaseUsd: 0.0336,
};

export function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function normalizeLengthBounds(
  minSeconds?: number,
  maxSeconds?: number,
): { minSeconds: number; maxSeconds: number } {
  const rawMin =
    typeof minSeconds === "number" && !Number.isNaN(minSeconds)
      ? Math.round(minSeconds)
      : DEFAULT_MIN_SECONDS;
  const rawMax =
    typeof maxSeconds === "number" && !Number.isNaN(maxSeconds)
      ? Math.round(maxSeconds)
      : DEFAULT_MAX_SECONDS;

  const clampedMin = Math.min(MAX_TARGET_SECONDS, Math.max(MIN_TARGET_SECONDS, rawMin));
  const clampedMax = Math.min(MAX_TARGET_SECONDS, Math.max(MIN_TARGET_SECONDS, rawMax));
  return clampedMin <= clampedMax
    ? { minSeconds: clampedMin, maxSeconds: clampedMax }
    : { minSeconds: clampedMax, maxSeconds: clampedMin };
}

export interface MaxBoundCostEstimate {
  previewMaxUsd: number;
  musicMaxUsd: number;
  imageMaxUsd: number;
  combinedMaxUsd: number;
  estimatedInputTokens: number;
  estimatedMaxOutputTokens: number;
}

/**
 * Conservative upper-bound estimate driven by pasted scene length and maxSeconds bound.
 * - gemini-helium scales with input tokens and max-bound arc/thinking budget.
 * - lyria-4 is flat $0.10 per generated or edited song across 45s-5:00.
 * - gemini-nano-banana-2.1 1K image is $0.0336 base ($30/1M * 1120 image tokens) + input/thought tokens.
 */
export function estimateMaxBoundCosts(params: {
  sceneTextLength: number;
  maxSeconds: number;
}): MaxBoundCostEstimate {
  const safeChars = Math.max(0, params.sceneTextLength);
  const clampedMax = Math.min(
    MAX_TARGET_SECONDS,
    Math.max(MIN_TARGET_SECONDS, Math.round(params.maxSeconds || DEFAULT_MAX_SECONDS)),
  );
  const estimatedInputTokens = Math.ceil((safeChars + 700) / 3.5);
  const estimatedMaxOutputTokens = Math.round(1400 + (clampedMax / MAX_TARGET_SECONDS) * 2600);

  const previewMaxUsd = roundUsd(
    (estimatedInputTokens / 1_000_000) * PRICING_SCHEDULE.analysisInputPerMillionUsd +
      (estimatedMaxOutputTokens / 1_000_000) * PRICING_SCHEDULE.analysisOutputPerMillionUsd,
  );
  const musicMaxUsd = PRICING_SCHEDULE.lyriaPerSongUsd;
  const imageInputTokens = Math.min(4000, Math.ceil((Math.min(safeChars, 6000) + 500) / 3.5));
  const imageMaxUsd = roundUsd(
    (imageInputTokens / 1_000_000) * PRICING_SCHEDULE.imageInputPerMillionUsd +
      (1000 / 1_000_000) * PRICING_SCHEDULE.imageTextOutputPerMillionUsd +
      PRICING_SCHEDULE.image1kBaseUsd,
  );
  const combinedMaxUsd = roundUsd(previewMaxUsd + musicMaxUsd);

  return {
    previewMaxUsd,
    musicMaxUsd,
    imageMaxUsd,
    combinedMaxUsd,
    estimatedInputTokens,
    estimatedMaxOutputTokens,
  };
}

export function formatDuration(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}
