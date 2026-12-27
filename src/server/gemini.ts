import { GoogleGenAI } from "@google/genai";
import {
  computeReadingAlignment,
  formatDuration,
  type MusicalBrief,
  type Scene,
  type TokenUsage,
  type VocalMode,
} from "../shared/types.ts";
import {
  calculateAnalysisCostUsd,
  calculateImageCostUsd,
  calculateLyriaCostUsd,
} from "./pricing.ts";

export const ANALYSIS_MODEL = "gemini-4-neon";
export const MUSIC_MODEL = "lyria-4";
export const IMAGE_MODEL = "gemini-nano-banana-2.1";
export const LYRIA_TIMEOUT_MS = 300_000;

export interface AnalyzeSceneParams {
  sceneText: string;
  direction?: string;
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
}

export interface AnalyzeSceneResult {
  brief: MusicalBrief;
  interactionId: string | null;
  usage: TokenUsage;
  costUsd: number;
}

export interface GenerateMusicParams {
  prompt: string;
  previousInteractionId?: string;
}

export interface GeneratedMusicResult {
  interactionId: string;
  audioBuffer: Buffer;
  mimeType: string;
  songPlan: string;
  costUsd: number;
}

export interface GenerateImageParams {
  prompt: string;
}

export interface GeneratedImageResult {
  interactionId: string | null;
  imageBuffer: Buffer;
  mimeType: string;
  usage: TokenUsage;
  costUsd: number;
}

export interface GeminiProvider {
  analyzeScene(params: AnalyzeSceneParams): Promise<AnalyzeSceneResult>;
  generateMusic(params: GenerateMusicParams): Promise<GeneratedMusicResult>;
  generateImage(params: GenerateImageParams): Promise<GeneratedImageResult>;
}

const MUSICAL_BRIEF_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Evocative short title for the scene's theme track (2 to 6 words).",
    },
    authorTone: {
      type: "string",
      description:
        "The author's actual narrative intent and subtext (e.g. 'Dry deadpan satire and workplace annoyance', 'Quiet domestic warmth', 'Genuine high-stakes peril'). Distinguish tone from surface setting words.",
    },
    intensity: {
      type: "string",
      description:
        "Strict musical energy ceiling from 1/5 (ambient/minimal) to 5/5 (full climax), e.g. '2/5 - Restrained, understated, low-stakes groove'.",
    },
    mood: {
      type: "string",
      description: "Concise emotional arc and tonal mood matching the subtext (1 sentence).",
    },
    tempoBpm: {
      type: "string",
      description: "Tempo and rhythmic feel, e.g. '88 BPM, dry unhurried pulse'.",
    },
    instrumentation: {
      type: "string",
      description:
        "Specific restrained or genre-appropriate instruments matching the actual emotional stakes (never default to epic orchestral trailer brass unless stakes are truly climactic).",
    },
    avoid: {
      type: "string",
      description:
        "Specific musical cliches or over-dramatic elements to exclude (e.g. 'Avoid combat percussion, distorted trailer brass, thriller risers, or ominous drones').",
    },
    recommendedSeconds: {
      type: "integer",
      description:
        "Ideal dynamic track duration in seconds chosen inside the requested min/max bounds based on the scene's length and pacing.",
    },
    narrativeArc: {
      type: "array",
      description: "3 to 5 timestamped musical cues spanning 0:00 to recommendedSeconds.",
      items: {
        type: "object",
        properties: {
          timestamp: {
            type: "string",
            description: "Timestamp range such as '0:00-0:30'.",
          },
          cue: {
            type: "string",
            description: "Concrete musical shift tied to the scene's emotional turn.",
          },
        },
        required: ["timestamp", "cue"],
      },
    },
    promptBrief: {
      type: "string",
      description:
        "Concise, production-ready Lyria 4 musical prompt grounded in the author's subtext and intensity ceiling, explicitly stating what textures to use and what over-intense tropes to avoid.",
    },
  },
  required: [
    "title",
    "authorTone",
    "intensity",
    "mood",
    "tempoBpm",
    "instrumentation",
    "avoid",
    "recommendedSeconds",
    "narrativeArc",
    "promptBrief",
  ],
};

function buildAnalysisPrompt(params: AnalyzeSceneParams): string {
  const minLabel = formatDuration(params.minSeconds);
  const maxLabel = formatDuration(params.maxSeconds);
  const alignment = computeReadingAlignment({
    sceneText: params.sceneText,
    readingWpm: params.readingWpm,
    minSeconds: params.minSeconds,
    maxSeconds: params.maxSeconds,
  });
  const vocalLabel =
    params.vocalMode === "vocal"
      ? "Vocal track (include appropriate vocal style and lyrical motifs inspired by the scene)"
      : "Strictly instrumental (no vocals, no lyrics, no singing)";
  const directionLine = params.direction?.trim()
    ? `User musical direction: ${params.direction.trim()}`
    : "User musical direction: None specified (derive organically from the author's actual tone and subtext).";

  return [
    "You are an acclaimed prestige-cinema and literary film composer (in the grounded tradition of Gustavo Santaolalla, Max Richter, Trent Reznor & Atticus Ross, Nicholas Britell, and Thomas Newman).",
    "Read the complete book scene below carefully for AUTHORIAL INTENT, SUBTEXT, CHARACTER PERSPECTIVE, AND REAL EMOTIONAL STAKES before choosing any musical style.",
    "TWO CRITICAL GUARDRAILS AGAINST CARICATURE:",
    "1. NEVER over-dramatize surface setting nouns (such as 'helicopter', 'soldier', 'weapons', 'military', 'sword', 'storm', 'blood') into blockbuster action/thriller tropes (distorted trailer brass, combat percussion, ominous horror drones) when the actual scene is quiet, fatigued, conversational, or low-stakes.",
    "2. NEVER turn dry cynicism, wry inner monologue, weariness, or irritation toward a bad boss/companion into goofy sitcom or cartoon music! Strictly avoid words and tropes like 'quirky', 'comedic', 'jaunty', 'playful', 'clumsy', 'pompous muted bassoon', 'sneaky pizzicato strings', 'woodblock shuffles', 'clavinet stabs', or 'deadpan stings' unless the text is explicitly slapstick farce.",
    "Instead, score the REAL human feeling underneath the narrator's voice (e.g., for an exhausted soldier biting his tongue on a hot flight home with an incompetent superior, write a grounded, mature, weary, slightly dusty ambient/minimalist cue: muted electric guitar or warm Rhodes, subtle steady low pulse, restrained acoustic texture, understated tension and fatigue).",
    "Calibrate intensity honestly on a 1/5 to 5/5 scale. In 'avoid', explicitly exclude BOTH over-intense action clichés AND goofy/cartoonish comedy clichés.",
    `Reading-speed alignment: the text has ${alignment.wordCount} words (~${formatDuration(alignment.rawReadingSeconds)} silent reading at ${alignment.readingWpm} WPM).`,
    `Dynamic length bounds: ${params.minSeconds}s (${minLabel}) to ${params.maxSeconds}s (${maxLabel}). Target recommendedSeconds closely around ${alignment.targetSeconds}s (${formatDuration(alignment.targetSeconds)}) so the music paces with the reader.`,
    `Vocal setting: ${vocalLabel}.`,
    directionLine,
    "Map narrativeArc timestamps proportionally to the reader's progress through the prose from 0:00 up to recommendedSeconds, and keep every field tight, mature, grounded, and immediately editable.",
    "",
    "<scene>",
    params.sceneText,
    "</scene>",
  ].join("\n");
}

export function buildInitialMusicPrompt(scene: Scene): string {
  const minLabel = formatDuration(scene.minSeconds);
  const maxLabel = formatDuration(scene.maxSeconds);
  const alignment = computeReadingAlignment({
    sceneText: scene.sceneText,
    readingWpm: scene.readingWpm,
    minSeconds: scene.minSeconds,
    maxSeconds: scene.maxSeconds,
  });
  const vocalDirective =
    scene.vocalMode === "vocal"
      ? "Include expressive vocals and lyrics drawn from the scene's themes."
      : "Strictly instrumental only: no vocals, no lyrics, no singing, no spoken word.";

  const rec = scene.musicalBrief?.recommendedSeconds;
  const targetSec =
    typeof rec === "number" && Number.isFinite(rec)
      ? Math.min(scene.maxSeconds, Math.max(scene.minSeconds, Math.round(rec)))
      : alignment.targetSeconds;

  const lengthDirective = `Target duration: approximately ${targetSec} seconds (${formatDuration(targetSec)}), aligned to reading ${alignment.wordCount} words at ${alignment.readingWpm} WPM within bounds ${scene.minSeconds}s (${minLabel}) to ${scene.maxSeconds}s (${maxLabel}).`;

  const lines: string[] = [
    "Compose a custom theme track paced to match the author's intended tone and emotional stakes.",
    lengthDirective,
    vocalDirective,
  ];

  if (scene.direction.trim()) {
    lines.push(`User musical direction: ${scene.direction.trim()}`);
  }

  if (scene.musicalBrief) {
    const b = scene.musicalBrief;
    lines.push("");
    lines.push("Musical Brief (follow this tone and intensity strictly):");
    if (b.title) lines.push(`Title: ${b.title}`);
    if (b.authorTone) lines.push(`Authorial tone & subtext: ${b.authorTone}`);
    if (b.intensity) lines.push(`Energy ceiling: ${b.intensity}`);
    if (b.mood) lines.push(`Mood: ${b.mood}`);
    if (b.tempoBpm) lines.push(`Tempo: ${b.tempoBpm}`);
    if (b.instrumentation) lines.push(`Instrumentation: ${b.instrumentation}`);
    if (b.avoid) lines.push(`Strictly avoid: ${b.avoid}`);
    if (b.narrativeArc.length > 0) {
      lines.push("Narrative Arc:");
      for (const beat of b.narrativeArc) {
        lines.push(`- ${beat.timestamp}: ${beat.cue}`);
      }
    }
    if (b.promptBrief) {
      lines.push(`Production brief: ${b.promptBrief}`);
    }
  } else {
    lines.push("");
    lines.push("Match the author's underlying tone and emotional stakes without over-dramatizing surface setting words.");
    lines.push("Book scene:");
    lines.push(scene.sceneText);
  }

  return lines.join("\n");
}

export function buildSceneImagePrompt(scene: Scene): string {
  const excerpt = scene.sceneText.trim().slice(0, 4500);
  const lines: string[] = [
    "Create an evocative, cinematic widescreen editorial illustration capturing the atmosphere, setting, and lighting of this book scene.",
    "Strictly no text, no letters, no book titles, no typography, and no watermarks anywhere in the image.",
  ];
  if (scene.musicalBrief?.mood) {
    lines.push(`Emotional tone: ${scene.musicalBrief.mood}`);
  }
  if (scene.direction.trim()) {
    lines.push(`Artistic mood hint: ${scene.direction.trim()}`);
  }
  lines.push("");
  lines.push("<scene>");
  lines.push(excerpt);
  lines.push("</scene>");
  return lines.join("\n");
}

interface RawInteractionStep {
  type?: string;
  content?: Array<{
    type?: string;
    data?: string;
    mime_type?: string;
    text?: string;
  }>;
}

interface RawInteractionUsage {
  total_input_tokens?: number;
  total_cached_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  output_tokens_by_modality?: Array<{
    modality?: string;
    tokens?: number;
  }>;
}

interface RawInteraction {
  id?: string;
  output_text?: string | null;
  output_audio?: {
    data?: string;
    mime_type?: string;
  } | null;
  output_image?: {
    data?: string;
    mime_type?: string;
  } | null;
  usage?: RawInteractionUsage | null;
  steps?: RawInteractionStep[];
}

function extractUsage(interaction: RawInteraction): TokenUsage {
  const u = interaction.usage;
  let imageOutputTokens = 0;
  for (const mod of u?.output_tokens_by_modality ?? []) {
    if (String(mod.modality ?? "").toLowerCase() === "image") {
      imageOutputTokens += Math.max(0, Number(mod.tokens ?? 0));
    }
  }
  return {
    inputTokens: Math.max(0, Number(u?.total_input_tokens ?? 0)),
    cachedTokens: Math.max(0, Number(u?.total_cached_tokens ?? 0)),
    outputTokens: Math.max(0, Number(u?.total_output_tokens ?? 0)),
    thoughtTokens: Math.max(0, Number(u?.total_thought_tokens ?? 0)),
    ...(imageOutputTokens > 0 ? { imageOutputTokens } : {}),
  };
}

function extractImageFromInteraction(interaction: RawInteraction): {
  data: string;
  mimeType: string;
} | null {
  if (interaction.output_image?.data) {
    return {
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || "image/png",
    };
  }
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const part of step.content ?? []) {
      if (part.type === "image" && part.data) {
        return {
          data: part.data,
          mimeType: part.mime_type || "image/png",
        };
      }
    }
  }
  return null;
}

function extractAudioFromInteraction(interaction: RawInteraction): {
  data: string;
  mimeType: string;
} | null {
  if (interaction.output_audio?.data) {
    return {
      data: interaction.output_audio.data,
      mimeType: interaction.output_audio.mime_type || "audio/mpeg",
    };
  }
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const part of step.content ?? []) {
      if (part.type === "audio" && part.data) {
        return {
          data: part.data,
          mimeType: part.mime_type || "audio/mpeg",
        };
      }
    }
  }
  return null;
}

function extractTextFromInteraction(interaction: RawInteraction): string {
  if (typeof interaction.output_text === "string" && interaction.output_text.trim().length > 0) {
    return interaction.output_text.trim();
  }
  const chunks: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const part of step.content ?? []) {
      if (part.type === "text" && part.text) {
        chunks.push(part.text);
      }
    }
  }
  return chunks.join("\n").trim();
}

function formatGeminiError(error: unknown, context: string): Error {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes("403") || lower.includes("billing") || lower.includes("paid")) {
    return new Error(
      `${context} failed: Lyria 4 requires a paid-tier GEMINI_API_KEY. (${raw})`,
    );
  }
  return new Error(`${context} failed: ${raw}`);
}

export class LiveGeminiProvider implements GeminiProvider {
  private readonly textClient: GoogleGenAI;
  private readonly musicClient: GoogleGenAI;

  constructor(apiKey: string | null) {
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured in .env or environment.");
    }
    this.textClient = new GoogleGenAI({ apiKey });
    this.musicClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        apiVersion: "v1beta",
        timeout: LYRIA_TIMEOUT_MS,
      },
    });
  }

  async analyzeScene(params: AnalyzeSceneParams): Promise<AnalyzeSceneResult> {
    try {
      const interaction = (await this.textClient.interactions.create({
        model: ANALYSIS_MODEL,
        input: buildAnalysisPrompt(params),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: MUSICAL_BRIEF_SCHEMA,
        },
      })) as unknown as RawInteraction;

      const text = extractTextFromInteraction(interaction);
      if (!text) {
        throw new Error(`Empty structured response from ${ANALYSIS_MODEL}.`);
      }
      const parsed = JSON.parse(text) as Partial<MusicalBrief>;
      const fallbackAlignment = computeReadingAlignment({
        sceneText: params.sceneText,
        readingWpm: params.readingWpm,
        minSeconds: params.minSeconds,
        maxSeconds: params.maxSeconds,
      });
      const rawRec = Number(parsed.recommendedSeconds);
      const recommendedSeconds = Number.isFinite(rawRec)
        ? Math.min(params.maxSeconds, Math.max(params.minSeconds, Math.round(rawRec)))
        : fallbackAlignment.targetSeconds;

      const brief: MusicalBrief = {
        title: String(parsed.title ?? "Untitled Theme").trim(),
        authorTone: parsed.authorTone ? String(parsed.authorTone).trim() : "",
        intensity: parsed.intensity ? String(parsed.intensity).trim() : "",
        mood: String(parsed.mood ?? "").trim(),
        tempoBpm: String(parsed.tempoBpm ?? "").trim(),
        instrumentation: String(parsed.instrumentation ?? "").trim(),
        avoid: parsed.avoid ? String(parsed.avoid).trim() : "",
        recommendedSeconds,
        narrativeArc: Array.isArray(parsed.narrativeArc)
          ? parsed.narrativeArc.map((beat) => ({
              timestamp: String(beat?.timestamp ?? "").trim(),
              cue: String(beat?.cue ?? "").trim(),
            }))
          : [],
        promptBrief: String(parsed.promptBrief ?? "").trim(),
      };

      const usage = extractUsage(interaction);
      const costUsd = calculateAnalysisCostUsd(usage);

      return {
        brief,
        interactionId: interaction.id ?? null,
        usage,
        costUsd,
      };
    } catch (error) {
      throw formatGeminiError(error, "Direction analysis");
    }
  }

  async generateMusic(params: GenerateMusicParams): Promise<GeneratedMusicResult> {
    try {
      // Strictly omit system_instruction, thinking_config, tools, and image inputs for lyria-4.
      const request: {
        model: string;
        input: string;
        store: boolean;
        previous_interaction_id?: string;
      } = {
        model: MUSIC_MODEL,
        input: params.prompt,
        store: true,
      };
      if (params.previousInteractionId) {
        request.previous_interaction_id = params.previousInteractionId;
      }

      const interaction = (await this.musicClient.interactions.create(
        request,
      )) as unknown as RawInteraction;

      const audio = extractAudioFromInteraction(interaction);
      if (!audio) {
        throw new Error("lyria-4 returned no audio payload.");
      }
      if (!interaction.id) {
        throw new Error("lyria-4 returned no interaction id.");
      }

      return {
        interactionId: interaction.id,
        audioBuffer: Buffer.from(audio.data, "base64"),
        mimeType: audio.mimeType,
        songPlan: extractTextFromInteraction(interaction),
        costUsd: calculateLyriaCostUsd(),
      };
    } catch (error) {
      throw formatGeminiError(error, "Music generation");
    }
  }

  async generateImage(params: GenerateImageParams): Promise<GeneratedImageResult> {
    try {
      const interaction = (await this.musicClient.interactions.create({
        model: IMAGE_MODEL,
        input: params.prompt,
        response_format: {
          type: "image",
          aspect_ratio: "16:9",
          image_size: "1K",
        },
      })) as unknown as RawInteraction;

      const image = extractImageFromInteraction(interaction);
      if (!image) {
        throw new Error(`${IMAGE_MODEL} returned no image payload.`);
      }

      const usage = extractUsage(interaction);
      const costUsd = calculateImageCostUsd(usage);

      return {
        interactionId: interaction.id ?? null,
        imageBuffer: Buffer.from(image.data, "base64"),
        mimeType: image.mimeType,
        usage,
        costUsd,
      };
    } catch (error) {
      throw formatGeminiError(error, "Image generation");
    }
  }
}
