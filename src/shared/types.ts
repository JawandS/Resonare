export type VocalMode = "instrumental" | "vocal";
export type SceneStatus = "idle" | "generating" | "failed";
export type CostOperation = "analyze" | "generate" | "edit";

export interface NarrativeBeat {
  timestamp: string;
  cue: string;
}

export interface MusicalBrief {
  title: string;
  mood: string;
  tempoBpm: string;
  instrumentation: string;
  narrativeArc: NarrativeBeat[];
  promptBrief: string;
}

export interface TokenUsage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  thoughtTokens: number;
}

export interface Take {
  id: string;
  sceneId: string;
  version: number;
  parentTakeId: string | null;
  interactionId: string;
  prompt: string;
  songPlan: string;
  audioFilename: string;
  mimeType: string;
  byteSize: number;
  costUsd: number;
  createdAt: string;
}

export interface Scene {
  id: string;
  title: string;
  sceneText: string;
  direction: string;
  targetSeconds: number;
  vocalMode: VocalMode;
  musicalBrief: MusicalBrief | null;
  status: SceneStatus;
  lastError: string | null;
  activeTakeId: string | null;
  totalCostUsd: number;
  createdAt: string;
  updatedAt: string;
  takes: Take[];
}

export interface SceneSummary {
  id: string;
  title: string;
  targetSeconds: number;
  vocalMode: VocalMode;
  status: SceneStatus;
  takeCount: number;
  activeTakeId: string | null;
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
  costUsd: number;
}

export interface SceneCostBreakdown {
  sceneId: string | null;
  sceneTitle: string;
  deleted: boolean;
  calls: number;
  costUsd: number;
  lastActivityAt: string;
}

export interface PricingSchedule {
  heliumInputPerMillionUsd: number;
  heliumCachedInputPerMillionUsd: number;
  heliumOutputPerMillionUsd: number;
  lyriaPerSongUsd: number;
}

export interface CostSummary {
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

export const MIN_TARGET_SECONDS = 45;
export const MAX_TARGET_SECONDS = 300;
export const DEFAULT_TARGET_SECONDS = 120;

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
