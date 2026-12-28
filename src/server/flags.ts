import {
  DEFAULT_FEATURE_FLAGS,
  type FeatureFlagDescriptor,
  type FeatureFlagKey,
  type FeatureFlags,
} from "../shared/types.ts";
import type { ResonareStore } from "./db.ts";

interface FlagDefinition {
  key: FeatureFlagKey;
  envVar: string;
  defaultEnabled: boolean;
  description: string;
}

export const FLAG_DEFINITIONS: readonly FlagDefinition[] = [
  {
    key: "audioDecision",
    envVar: "FF_AUDIO_DECISION",
    defaultEnabled: DEFAULT_FEATURE_FLAGS.audioDecision,
    description:
      "Recommend Score, subtle diegetic Ambience, or zero-cost Silence per scene and segment.",
  },
  {
    key: "sceneChunking",
    envVar: "FF_SCENE_CHUNKING",
    defaultEnabled: DEFAULT_FEATURE_FLAGS.sceneChunking,
    description:
      "Split long scenes/chapters on thematic shifts with per-segment audio, artwork, and storyboard playback.",
  },
  {
    key: "readerMode",
    envVar: "FF_READER_MODE",
    defaultEnabled: DEFAULT_FEATURE_FLAGS.readerMode,
    description:
      "Immersive mobile reading view (Scroll + Paged) with live WPM speed tracking and smooth dual-deck audio crossfading between beats.",
  },
  {
    key: "referenceStory",
    envVar: "FF_REFERENCE_STORY",
    defaultEnabled: DEFAULT_FEATURE_FLAGS.referenceStory,
    description:
      "One-tap import for bundled MysticScribe Zenith Empire reference chapters.",
  },
];

function parseBoolEnv(raw: string | undefined): boolean | null {
  if (raw === undefined) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "1" || norm === "true" || norm === "on" || norm === "yes") return true;
  if (norm === "0" || norm === "false" || norm === "off" || norm === "no") return false;
  return null;
}

export function isValidFlagKey(value: string): value is FeatureFlagKey {
  return FLAG_DEFINITIONS.some((def) => def.key === value);
}

export function resolveFeatureFlags(
  store: ResonareStore,
  overrides?: Partial<FeatureFlags>,
): { flags: FeatureFlags; descriptors: FeatureFlagDescriptor[] } {
  const flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  const descriptors: FeatureFlagDescriptor[] = [];

  for (const def of FLAG_DEFINITIONS) {
    let enabled = def.defaultEnabled;
    let source: FeatureFlagDescriptor["source"] = "default";

    if (overrides && typeof overrides[def.key] === "boolean") {
      enabled = overrides[def.key]!;
      source = "env";
    } else {
      const envVal = parseBoolEnv(process.env[def.envVar]);
      if (envVal !== null) {
        enabled = envVal;
        source = "env";
      } else {
        const dbVal = parseBoolEnv(store.getSetting(`flag:${def.key}`) ?? undefined);
        if (dbVal !== null) {
          enabled = dbVal;
          source = "db";
        }
      }
    }

    flags[def.key] = enabled;
    descriptors.push({
      key: def.key,
      enabled,
      defaultEnabled: def.defaultEnabled,
      source,
      description: def.description,
    });
  }

  return { flags, descriptors };
}

export function setFeatureFlagOverride(
  store: ResonareStore,
  key: FeatureFlagKey,
  enabled: boolean | null,
): void {
  const settingKey = `flag:${key}`;
  if (enabled === null) {
    store.deleteSetting(settingKey);
  } else {
    store.setSetting(settingKey, enabled ? "true" : "false");
  }
}
