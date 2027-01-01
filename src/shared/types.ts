export type VocalMode = "instrumental" | "vocal";
export type AudioMode = "score" | "ambience" | "silence";
export type SceneStatus = "idle" | "generating" | "failed";
export type ChapterKind = "chapter" | "scene";
export type ChapterStatus = "idle" | "analyzing" | "producing" | "ready" | "failed";
export type AssetStatus = "idle" | "generating" | "ready" | "skipped" | "failed";
export type CostOperation = "analyze" | "generate" | "edit" | "image";

export type FeatureFlagKey = "referenceStory";
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  referenceStory: true,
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

export interface ChapterMusicSuite {
  homeKey: string;
  tempoBand: string;
  sharedMotif: string;
  roomAcoustic: string;
  arcSummary: string;
}

export interface MusicalBrief {
  title: string;
  recommendedAudioMode?: AudioMode;
  audioRationale?: string;
  ambienceCue?: string;
  authorTone?: string;
  intensity?: string;
  mood: string;
  musicalKey?: string;
  tempoBpm: string;
  instrumentation: string;
  avoid?: string;
  recommendedSeconds?: number;
  entryBridge?: string;
  exitBridge?: string;
  chapterMotifRole?: string;
  chapterSuite?: ChapterMusicSuite;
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

export interface ReferenceStorySummary {
  slug: string;
  series: string;
  title: string;
  wordCount: number;
}

export interface ChapterAudioTake {
  id: string;
  chapterSceneId: string;
  version: number;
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

export interface ChapterImageTake {
  id: string;
  chapterSceneId: string;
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

export type ImageFocus = "environment" | "character" | "moment";

export interface CharacterTimelineState {
  id: string;
  characterId: string;
  chapterId: string;
  chapterPosition: number;
  scenePosition: number;
  stateLabel: string;
  appearanceDelta: string;
  referenceImageFilename: string | null;
  createdAt: string;
}

export interface SceneCharacterState {
  name: string;
  stateLabel: string;
  appearanceDelta: string;
}

export interface BookCharacter {
  id: string;
  bookId: string;
  name: string;
  aliases: string[];
  visualProfile: string;
  states: CharacterTimelineState[];
  createdAt: string;
  updatedAt: string;
}

export interface ChapterScene {
  id: string;
  chapterId: string;
  position: number;
  title: string;
  excerpt: string;
  shiftReason: string;
  wordCount: number;
  targetSeconds: number;
  audioMode: AudioMode;
  audioRationale: string;
  needsImage: boolean;
  imageFocus: ImageFocus;
  imageRationale: string;
  visualCue: string;
  characterNames: string[];
  characterStates: SceneCharacterState[];
  musicalBrief: MusicalBrief | null;
  audioStatus: AssetStatus;
  imageStatus: AssetStatus;
  lastError: string | null;
  activeTakeId: string | null;
  activeImageId: string | null;
  audioTake: ChapterAudioTake | null;
  audioTakes: ChapterAudioTake[];
  imageTake: ChapterImageTake | null;
  imageTakes: ChapterImageTake[];
  createdAt: string;
  updatedAt: string;
}

export interface ChapterSummary {
  id: string;
  bookId: string;
  position: number;
  title: string;
  kind: ChapterKind;
  wordCount: number;
  status: ChapterStatus;
  progressLabel: string;
  sceneCount: number;
  readyAudioCount: number;
  readyImageCount: number;
  totalCostUsd: number;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  bookId: string;
  bookTitle: string;
  seriesId: string | null;
  seriesTitle: string | null;
  seriesPosition: number | null;
  artStyle: string;
  musicalPalette: string;
  characters: BookCharacter[];
  readingWpm: number;
  position: number;
  title: string;
  kind: ChapterKind;
  rawText: string;
  direction: string;
  storySummary: string;
  endingTone: string;
  status: ChapterStatus;
  progressLabel: string;
  lastError: string | null;
  totalEstimatedCostUsd: number;
  totalCostUsd: number;
  scenes: ChapterScene[];
  createdAt: string;
  updatedAt: string;
}

export type BookCategory = "promoted" | "test";

export interface BookSummary {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  artStyle: string;
  musicalPalette: string;
  category: BookCategory;
  seriesId: string | null;
  seriesTitle: string | null;
  seriesPosition: number | null;
  readingWpm: number;
  chapterCount: number;
  characterCount: number;
  totalCostUsd: number;
  updatedAt: string;
  chapters: ChapterSummary[];
}

export interface Book {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  artStyle: string;
  musicalPalette: string;
  category: BookCategory;
  seriesId: string | null;
  seriesTitle: string | null;
  seriesPosition: number | null;
  readingWpm: number;
  totalCostUsd: number;
  createdAt: string;
  updatedAt: string;
  characters: BookCharacter[];
  chapters: ChapterSummary[];
}

export interface SeriesBookLink {
  id: string;
  title: string;
  seriesPosition: number;
  chapterCount: number;
}

export interface SeriesSummary {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  artStyle: string;
  musicalPalette: string;
  category: BookCategory;
  bookCount: number;
  totalCostUsd: number;
  createdAt: string;
  updatedAt: string;
  books: BookSummary[];
}

export interface SeriesPriorBookDigest {
  bookTitle: string;
  storySummary: string;
  endingTone: string;
  lastSceneTitle?: string;
  lastSceneAudioMode?: AudioMode;
  lastSceneMood?: string;
  lastSceneInstrumentation?: string;
}

export const COMMENT_COLOR_PRESETS = [
  "mint",
  "green",
  "amber",
  "yellow",
  "coral",
  "red",
  "blue",
  "cobalt",
  "violet",
  "purple",
  "teal",
  "cyan",
  "rose",
  "pink",
] as const;

export type CommentColorPreset = (typeof COMMENT_COLOR_PRESETS)[number];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const PRESET_SET = new Set<string>(COMMENT_COLOR_PRESETS);

/**
 * Validates and normalizes an API-supplied highlight color (named preset or #RGB/#RRGGBB hex).
 * Returns `null` when cleared/empty, or `undefined` when invalid.
 */
export function normalizeCommentColor(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (PRESET_SET.has(trimmed)) return trimmed;
  if (HEX_COLOR_RE.test(trimmed)) return trimmed;
  return undefined;
}

export interface BookCommentReply {
  id: string;
  commentId: string;
  body: string;
  authorName: string;
  createdAt: string;
}

export interface BookComment {
  id: string;
  bookId: string;
  chapterId: string;
  sceneId: string | null;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  quote: string;
  body: string;
  authorName: string;
  color: string | null;
  resolved: boolean;
  replies: BookCommentReply[];
  createdAt: string;
  updatedAt: string;
}

export interface BookCommentWithContext extends BookComment {
  bookTitle: string;
  chapterTitle: string;
  chapterPosition: number;
}

export interface BookReadBundle {
  book: Book;
  chapters: Chapter[];
  comments?: BookComment[];
  series?: {
    id: string;
    title: string;
    author: string;
    synopsis: string;
    artStyle: string;
    musicalPalette: string;
    bookCount: number;
    books: SeriesBookLink[];
    inheritedCharacters: BookCharacter[];
    priorBookDigests: SeriesPriorBookDigest[];
    prevBook: SeriesBookLink | null;
    nextBook: SeriesBookLink | null;
  } | null;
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
export const MAX_READING_WPM = 600;
export const DEFAULT_READING_WPM = 400; // Calibrated default reading speed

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

export interface ReaderBeat {
  id: string;
  position: number;
  title: string;
  text: string;
  wordCount: number;
  audioMode: AudioMode;
  audioUrl: string | null;
  imageUrl: string | null;
}

export interface ReaderPage {
  index: number;
  beatId: string;
  beatPosition: number;
  beatTitle: string;
  audioMode: AudioMode;
  audioUrl: string | null;
  imageUrl: string | null;
  paragraphs: string[];
  wordCount: number;
}

export interface ReadingSample {
  words: number;
  durationMs: number;
}

/**
 * Splits reader beats into comfortable mobile pages while preserving paragraph boundaries.
 */
export function paginateReaderBeats(
  beats: ReaderBeat[],
  targetWordsPerPage = 190,
): ReaderPage[] {
  const pages: ReaderPage[] = [];
  for (const beat of beats) {
    const paragraphs = beat.text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (paragraphs.length === 0) continue;

    let current: string[] = [];
    let currentWords = 0;

    const flush = () => {
      if (current.length === 0) return;
      pages.push({
        index: pages.length,
        beatId: beat.id,
        beatPosition: beat.position,
        beatTitle: beat.title,
        audioMode: beat.audioMode,
        audioUrl: beat.audioUrl,
        imageUrl: beat.imageUrl,
        paragraphs: current,
        wordCount: currentWords,
      });
      current = [];
      currentWords = 0;
    };

    for (const para of paragraphs) {
      const w = countWords(para);
      if (current.length > 0 && currentWords + w > targetWordsPerPage && currentWords >= 70) {
        flush();
      }
      current.push(para);
      currentWords += w;
    }
    flush();
  }
  return pages;
}

/**
 * Computes a clamped, outlier-resistant live WPM estimate from reading dwell samples.
 * Ignores accidental rapid skips (< 1.5s) and long idle pauses (> 5 min per chunk).
 */
export function computeLiveWpm(samples: ReadingSample[]): number | null {
  const valid = samples.filter(
    (s) => s.words >= 15 && s.durationMs >= 1500 && s.durationMs <= 300_000,
  );
  if (valid.length === 0) return null;

  let totalWords = 0;
  let totalMinutes = 0;
  for (const s of valid) {
    const rawWpm = s.words / (s.durationMs / 60_000);
    if (rawWpm < 60 || rawWpm > 900) continue;
    totalWords += s.words;
    totalMinutes += s.durationMs / 60_000;
  }
  if (totalWords < 20 || totalMinutes <= 0) return null;

  const avg = Math.round(totalWords / totalMinutes);
  return Math.min(MAX_READING_WPM, Math.max(MIN_READING_WPM, avg));
}

/**
 * Scales scene-to-scene crossfade duration (2800ms..5600ms) and settle debounce
 * based on the shorter of the outgoing and incoming scene reading lengths so
 * reverb-blurred dissolves always have generous breathing room.
 */
export function computeAdaptiveCrossfadeMs(params: {
  prevWordCount: number | null;
  nextWordCount: number | null;
  readingWpm: number;
}): { fadeMs: number; debounceMs: number } {
  const wpm = normalizeReadingWpm(params.readingWpm);
  const durations: number[] = [];
  if (typeof params.prevWordCount === "number" && params.prevWordCount > 0) {
    durations.push((params.prevWordCount / wpm) * 60);
  }
  if (typeof params.nextWordCount === "number" && params.nextWordCount > 0) {
    durations.push((params.nextWordCount / wpm) * 60);
  }
  if (durations.length === 0) {
    return { fadeMs: 4800, debounceMs: 260 };
  }
  const minSec = Math.min(...durations);
  const fadeMs = Math.round(Math.max(2800, Math.min(5600, minSec * 135)));
  const debounceMs = Math.round(Math.max(180, Math.min(360, minSec * 7)));
  return { fadeMs, debounceMs };
}
