import { GoogleGenAI } from "@google/genai";
import {
  computeReadingAlignment,
  countWords,
  formatDuration,
  type AudioMode,
  type BookCharacter,
  type Chapter,
  type ChapterKind,
  type ChapterMusicSuite,
  type ChapterScene,
  type ImageFocus,
  type MusicalBrief,
  type Scene,
  type SceneCharacterState,
  type SceneSegment,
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

export function normalizeAudioMode(value: unknown): AudioMode {
  if (value === "ambience" || value === "silence" || value === "score") {
    return value;
  }
  return "score";
}

export interface AnalyzeSceneParams {
  sceneText: string;
  direction?: string;
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
  enableAudioDecision?: boolean;
}

export interface AnalyzeSceneResult {
  brief: MusicalBrief;
  interactionId: string | null;
  usage: TokenUsage;
  costUsd: number;
}

export interface PriorChapterContext {
  chapterPosition: number;
  title: string;
  storySummary: string;
  endingTone: string;
  lastSceneTitle?: string;
  lastSceneAudioMode?: AudioMode;
  lastSceneMood?: string;
  lastSceneKey?: string;
  lastSceneTempo?: string;
  lastSceneInstrumentation?: string;
  lastSceneExitBridge?: string;
}

export interface ChunkSceneParams {
  sceneText: string;
  kind?: ChapterKind;
  direction?: string;
  existingArtStyle?: string;
  existingMusicalPalette?: string;
  existingCharacters?: BookCharacter[];
  priorChapters?: PriorChapterContext[];
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
}

export interface CharacterProfileDraft {
  name: string;
  aliases: string[];
  visualProfile: string;
}

export interface SceneChunkDraft {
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
  musicalBrief: MusicalBrief;
}

export interface ChunkSceneResult {
  artStyle: string;
  musicalPalette: string;
  chapterMusicSuite?: ChapterMusicSuite;
  chapterSummary: string;
  endingTone: string;
  newCharacters: CharacterProfileDraft[];
  segments: SceneChunkDraft[];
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

export interface ImageReferenceInput {
  data: Buffer;
  mimeType: string;
  label?: string;
}

export interface GenerateImageParams {
  prompt: string;
  referenceImages?: ImageReferenceInput[];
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
  chunkScene?(params: ChunkSceneParams): Promise<ChunkSceneResult>;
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
    recommendedAudioMode: {
      type: "string",
      enum: ["score", "ambience", "silence"],
      description:
        "Cinematic sound design decision: 'score' when music (diegetic or underscore) genuinely elevates rhythm, emotion, or atmosphere; 'ambience' when an ultra-minimal, quiet atmospheric musical texture built from this book's sonic world fits better than full melody; or 'silence' when stark complete quiet serves the scene best.",
    },
    audioRationale: {
      type: "string",
      description:
        "One crisp sentence explaining why this scene calls for score, minimal atmospheric ambience, or silence.",
    },
    ambienceCue: {
      type: "string",
      description:
        "Minimal, clean atmospheric instrumental texture matching this book's sonic palette (e.g. 'Warm low analog pad and sparse muted Rhodes sustain', 'Soft sustained upright bass harmonic and airy studio space', 'Muted distant sub-bass pulse'). Never ask for raw non-musical foley noise.",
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
    musicalKey: {
      type: "string",
      description:
        "Explicit key center and mode (e.g. 'D minor', 'F major', 'A Dorian'). Adjacent scenes in a chapter MUST stay in the same key or a closely related harmonic neighbor (relative major/minor, fifth, or shared tonic pedal) so transitions blend smoothly without key clashes.",
    },
    tempoBpm: {
      type: "string",
      description: "Tempo and rhythmic feel, e.g. '76 BPM, steady unhurried pulse' or 'Free-form ambient drone anchored on D' for ambience.",
    },
    instrumentation: {
      type: "string",
      description:
        "Specific genre-authentic instruments matching this book's sonic palette and the scene's actual stakes (minimal sustained/sparse instruments for ambience; 'None: deliberate silence' only when silence).",
    },
    avoid: {
      type: "string",
      description:
        "Specific musical cliches or over-dramatic elements to exclude (e.g. 'Avoid combat percussion, distorted trailer brass, quirky bassoons, or sitcom pizzicato').",
    },
    recommendedSeconds: {
      type: "integer",
      description:
        "Ideal dynamic track duration in seconds chosen inside the requested min/max bounds based on the scene's length and pacing.",
    },
    entryBridge: {
      type: "string",
      description:
        "Concrete musical opening instruction for 0:00-0:10 describing how this cue enters smoothly from the previous scene's closing pitch, drone, or texture (or opens cleanly for Scene 1) so the transition blends musically inside the score itself.",
    },
    exitBridge: {
      type: "string",
      description:
        "Concrete musical closing instruction for the final 10-15 seconds describing how this cue tapers onto a sustained pivot tone, shared pedal, or compatible pulse that hands off seamlessly into the next scene without an abrupt cadence.",
    },
    chapterMotifRole: {
      type: "string",
      description:
        "One short sentence explaining how this scene introduces, echoes, strips back, or transforms the chapter's shared musical motif.",
    },
    narrativeArc: {
      type: "array",
      description: "3 to 5 timestamped musical or ambient cues spanning 0:00 to recommendedSeconds.",
      items: {
        type: "object",
        properties: {
          timestamp: {
            type: "string",
            description: "Timestamp range such as '0:00-0:30'.",
          },
          cue: {
            type: "string",
            description: "Concrete sonic shift tied to the scene's emotional or environmental turn.",
          },
        },
        required: ["timestamp", "cue"],
      },
    },
    promptBrief: {
      type: "string",
      description:
        "Concise, production-ready Lyria 4 prompt grounded in the author's subtext and chosen audioMode, explicitly stating what textures to use and what cliches to avoid. NEVER name real living composers, bands, or recording artists.",
    },
  },
  required: [
    "title",
    "recommendedAudioMode",
    "audioRationale",
    "ambienceCue",
    "authorTone",
    "intensity",
    "mood",
    "musicalKey",
    "tempoBpm",
    "instrumentation",
    "avoid",
    "recommendedSeconds",
    "entryBridge",
    "exitBridge",
    "chapterMotifRole",
    "narrativeArc",
    "promptBrief",
  ],
};

const SCENE_CHUNKS_SCHEMA = {
  type: "object",
  properties: {
    artStyle: {
      type: "string",
      description:
        "Unified visual art direction bible tailored authentically to THIS book's genre, era, and mood (choose the best-fitting medium: e.g. neon-lit 35mm cinema still, crisp ink-and-wash graphic art, warm sunlit watercolor, high-contrast noir photography, rich oil painting, or sleek sci-fi concept art, plus lighting palette and framing) so every illustration across all chapters looks created by the exact same artist. Reuse existingArtStyle verbatim if provided.",
    },
    musicalPalette: {
      type: "string",
      description:
        "Unified book-wide sonic identity tailored authentically to THIS book's actual genre, setting, and narrative voice (e.g. deep nocturnal club bass & electric Rhodes for urban nightlife fantasy; smoky upright bass & muted brass for noir; warm indie guitar & brushed drums for contemporary drama; analog synthesizers & glassy pads for sci-fi; chamber strings & folk instruments for historical/alpine fantasy). Keep consistent across chapters of this book while composing a distinct cue per scene. Reuse existingMusicalPalette verbatim if provided.",
    },
    chapterMusicSuite: {
      type: "object",
      description:
        "Unified chapter-level musical blueprint binding every scene in THIS chapter into one cohesive multi-movement suite with seamless scene-to-scene musical transitions.",
      properties: {
        homeKey: {
          type: "string",
          description:
            "Primary harmonic center and closely related modulation family for this chapter (e.g. 'D minor, moving smoothly only to F major, A minor, or G minor').",
        },
        tempoBand: {
          type: "string",
          description:
            "Cohesive BPM range and rhythmic feel shared across the chapter (e.g. '68-84 BPM, shifting smoothly by gradual pulse changes or half/double-time feel').",
        },
        sharedMotif: {
          type: "string",
          description:
            "Concrete recurring melodic, rhythmic, or timbral thread woven through the chapter (e.g. 'Pulsing low cello D-A fifth ostinato paired with a crystalline glass-harmonic pedal').",
        },
        roomAcoustic: {
          type: "string",
          description:
            "Consistent recording room acoustic and mix perspective shared across every scene in this chapter (e.g. 'Intimate, dry-stone chamber studio with warm close-miked strings and matched reading-level mastering').",
        },
        arcSummary: {
          type: "string",
          description:
            "1 to 2 sentences mapping how the chapter's unified score evolves continuously from Scene 1 through the final scene.",
        },
      },
      required: ["homeKey", "tempoBand", "sharedMotif", "roomAcoustic", "arcSummary"],
    },
    chapterSummary: {
      type: "string",
      description:
        "Concise 2 to 3 sentence narrative summary of the key plot events, losses, revelations, and character shifts in THIS chapter so future chapters inherit exact emotional and story continuity.",
    },
    endingTone: {
      type: "string",
      description:
        "One crisp sentence capturing the exact emotional state, lingering weight, and atmosphere at the end of THIS chapter so the opening scene of the next chapter carries that emotional gravity forward.",
    },
    newCharacters: {
      type: "array",
      description:
        "Canonical visual identity profiles for every named or recurring character appearing in this text (reuse existing character appearances verbatim if provided; add any new characters with concrete immutable visual traits: approximate age, face shape, skin tone, hair color/style, eye color, build, posture, and signature clothing/gear).",
      items: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Canonical character name (e.g. 'Cassian Graves', 'Corporal Rygar').",
          },
          aliases: {
            type: "array",
            items: { type: "string" },
            description: "Alternate names, titles, or short forms used in prose (e.g. ['Cassian', 'Cass']).",
          },
          visualProfile: {
            type: "string",
            description:
              "Concrete, consistent visual appearance sheet (age, build, facial features, hair, eyes, clothing, distinguishing marks) used across every scene image featuring this character.",
          },
        },
        required: ["name", "aliases", "visualProfile"],
      },
    },
    segments: {
      type: "array",
      description:
        "Ordered sequential breakdown of the chapter/scene into 1 to 6 thematic beats covering the entire text verbatim in reading order.",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short evocative beat title (2 to 5 words).",
          },
          excerpt: {
            type: "string",
            description:
              "Verbatim prose belonging to this beat from the original text, preserving paragraph breaks. Every paragraph of the input must belong to exactly one segment in reading order.",
          },
          shiftReason: {
            type: "string",
            description:
              "Short phrase (5 to 12 words) describing the thematic, emotional, or setting shift that starts this scene.",
          },
          needsImage: {
            type: "boolean",
            description:
              "True ONLY for 2 to 3 standout scenes in a 5-scene chapter (never every scene: this is a literary novel, not a picture book). Pick scenes where a single visual truly deepens atmosphere or marks a major story pivot.",
          },
          imageFocus: {
            type: "string",
            enum: ["environment", "character", "moment"],
            description:
              "'environment' for atmospheric landscapes, architecture, weather, symbolic objects, or wide distant vistas without close-ups of people (use this for at least half of illustrated scenes!); 'character' when a key character moment warrants seeing their face/body; 'moment' for a dramatic wide action/story tableau.",
          },
          imageRationale: {
            type: "string",
            description:
              "One short sentence explaining why this scene should or should not display an end-of-scene illustration and why its framing focus fits.",
          },
          visualCue: {
            type: "string",
            description:
              "One vivid widescreen visual description of this scene's setting, lighting, composition, and mood for editorial artwork (no text/letters). When imageFocus='environment', describe landscape/architecture/objects with people absent or tiny distant silhouettes.",
          },
          characterNames: {
            type: "array",
            items: { type: "string" },
            description:
              "Canonical names of characters visually prominent in this scene's closing illustration (empty array when imageFocus='environment').",
          },
          characterStates: {
            type: "array",
            description:
              "Chronological appearance state of any recurring characters in this scene (how their clothing, grime, soot, wounds, bandages, weapons, or demeanor look AT THIS SPECIFIC POINT in the story).",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Canonical character name." },
                stateLabel: {
                  type: "string",
                  description: "Short story-time label, e.g. 'Dawn Timber Yard' or 'After the Village Fire'.",
                },
                appearanceDelta: {
                  type: "string",
                  description:
                    "Concrete current-moment condition layered over their core identity (attire, dirt/soot, injuries, missing cloak, torn hands, exhaustion).",
                },
              },
              required: ["name", "stateLabel", "appearanceDelta"],
            },
          },
          brief: MUSICAL_BRIEF_SCHEMA,
        },
        required: [
          "title",
          "excerpt",
          "shiftReason",
          "needsImage",
          "imageFocus",
          "imageRationale",
          "visualCue",
          "characterNames",
          "characterStates",
          "brief",
        ],
      },
    },
  },
  required: [
    "artStyle",
    "musicalPalette",
    "chapterMusicSuite",
    "chapterSummary",
    "endingTone",
    "newCharacters",
    "segments",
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

  const audioDecisionLines =
    params.enableAudioDecision !== false
      ? [
          "FILM SOUND DESIGN DECISION (recommendedAudioMode):",
          "Just like great cinema, NOT every scene deserves theme music. Choose honestly between:",
          "- 'score': Use musical composition when emotional arc, lyricism, wonder, grief, or dramatic escalation genuinely benefits from music.",
          "- 'ambience': Use a subtle non-musical environmental soundbed when the scene is mundane, observational, gritty, or grounded in a strong physical environment (e.g. riding in a noisy helicopter with an obnoxious boss -> subtle low muffled rotor thrum and humid air; sitting in a rainy diner -> soft rain on glass and quiet room hum) where forcing music feels artificial.",
          "- 'silence': Recommend zero background audio ($0.00) when stark dialogue, raw confrontation, or quiet tension hits hardest with complete stillness.",
          "Always populate ambienceCue with a concrete purely environmental texture even if you choose score or silence.",
        ]
      : [];

  return [
    "You are an acclaimed prestige-cinema film composer and supervising sound designer (in the grounded tradition of Gustavo Santaolalla, Max Richter, Trent Reznor & Atticus Ross, Nicholas Britell, and Thomas Newman).",
    "Read the complete book scene below carefully for AUTHORIAL INTENT, SUBTEXT, CHARACTER PERSPECTIVE, AND REAL EMOTIONAL STAKES before choosing any audio treatment.",
    ...audioDecisionLines,
    "TWO CRITICAL GUARDRAILS AGAINST CARICATURE:",
    "1. NEVER over-dramatize surface setting nouns (such as 'helicopter', 'soldier', 'weapons', 'military', 'sword', 'storm', 'blood') into blockbuster action/thriller tropes (distorted trailer brass, combat percussion, ominous horror drones) when the actual scene is quiet, fatigued, conversational, or low-stakes.",
    "2. NEVER turn dry cynicism, wry inner monologue, weariness, or irritation toward a bad boss/companion into goofy sitcom or cartoon music! Strictly avoid words and tropes like 'quirky', 'comedic', 'jaunty', 'playful', 'clumsy', 'pompous muted bassoon', 'sneaky pizzicato strings', 'woodblock shuffles', 'clavinet stabs', or 'deadpan stings' unless the text is explicitly slapstick farce.",
    "Instead, judge whether the real human feeling calls for grounded score, subtle environmental ambience, or silence.",
    "Calibrate intensity honestly on a 1/5 to 5/5 scale. In 'avoid', explicitly exclude BOTH over-intense action clichés AND goofy/cartoonish comedy clichés.",
    `Reading-speed alignment: the text has ${alignment.wordCount} words (~${formatDuration(alignment.rawReadingSeconds)} silent reading at ${alignment.readingWpm} WPM).`,
    `Dynamic length bounds: ${params.minSeconds}s (${minLabel}) to ${params.maxSeconds}s (${maxLabel}). Target recommendedSeconds closely around ${alignment.targetSeconds}s (${formatDuration(alignment.targetSeconds)}) so the audio paces with the reader.`,
    `Vocal setting (if score): ${vocalLabel}.`,
    directionLine,
    "Map narrativeArc timestamps proportionally to the reader's progress through the prose from 0:00 up to recommendedSeconds, and keep every field tight, mature, grounded, and immediately editable.",
    "",
    "<scene>",
    params.sceneText,
    "</scene>",
  ].join("\n");
}

function buildChunkPrompt(params: ChunkSceneParams): string {
  const totalWords = countWords(params.sceneText);
  const minLabel = formatDuration(params.minSeconds);
  const maxLabel = formatDuration(params.maxSeconds);
  const directionLine = params.direction?.trim()
    ? `User overall direction: ${params.direction.trim()}`
    : "User overall direction: None specified.";
  const isSingleScene = params.kind === "scene";

  const artStyleBlock = params.existingArtStyle?.trim()
    ? `EXISTING BOOK ART STYLE (keep verbatim in artStyle): ${params.existingArtStyle.trim()}`
    : "BOOK ART STYLE: Define a cohesive visual art style that genuinely matches THIS book's genre, era, and mood (NEVER default every book to medieval oil painting — e.g. urban nightlife may fit 35mm neon photography or sleek graphic noir; contemporary comedy-drama may fit warm sunlit watercolor or editorial ink; sci-fi may fit crisp cinematic framing; historical/fantasy may fit painterly gouache/oil).";

  const musicalPaletteBlock = params.existingMusicalPalette?.trim()
    ? `EXISTING BOOK MUSICAL PALETTE (keep verbatim in musicalPalette and stay within this sonic world across every scene while composing a distinct cue per scene): ${params.existingMusicalPalette.trim()}`
    : "BOOK MUSICAL PALETTE: Define a cohesive book-wide sonic identity derived strictly from THIS book's actual genre, era, setting, and voice (NEVER default every book to solo cello or European chamber strings — match the actual world: e.g. pulsing deep-house/electronic bass for a nightclub, smoky jazz for noir, warm acoustic indie for slice-of-life, analog synths for cyberpunk/sci-fi, chamber/folk strings for historical fantasy).";

  const priorChaptersBlock =
    params.priorChapters && params.priorChapters.length > 0
      ? [
          "PRIOR STORY & TONAL CONTINUITY (CRITICAL: inherit the emotional aftermath of what just happened!):",
          ...params.priorChapters.map((pc) => {
            const harmonicBits = [pc.lastSceneKey, pc.lastSceneTempo].filter(Boolean).join(", ");
            const lastScenePart = pc.lastSceneTitle
              ? ` | Final scene ended on "${pc.lastSceneTitle}" (${pc.lastSceneAudioMode ?? "score"}${harmonicBits ? `, ${harmonicBits}` : ""}: ${pc.lastSceneMood || "n/a"}; ${pc.lastSceneInstrumentation || "matched palette"}${pc.lastSceneExitBridge ? `; closing handoff: ${pc.lastSceneExitBridge}` : ""})`
              : "";
            const label =
              pc.chapterPosition <= 0 ? `Prior Book "${pc.title}"` : `Ch.${pc.chapterPosition} "${pc.title}"`;
            return `- ${label}: ${pc.storySummary} | Ending emotional state: ${pc.endingTone}${lastScenePart}`;
          }),
          "CONTINUITY RULE: Scene 1 of THIS chapter MUST carry the lingering emotional weight of the previous chapter's or prior book's ending (for example, waking the morning after a devastating tragedy MUST sound genuinely somber, heavy, hollow, and grieving — never neutral, breezy, or serene) while evolving cleanly as the new chapter unfolds. Every scene must still have its own distinct musical cue and harmonic contour.",
        ].join("\n")
      : "";

  const characterBlock =
    params.existingCharacters && params.existingCharacters.length > 0
      ? [
          "EXISTING BOOK & SERIES CHARACTERS (preserve their exact canonical names and core immutable facial/physical identity; track their evolving appearance via characterStates):",
          ...params.existingCharacters.map((ch) => {
            const latestState = ch.states?.at(-1);
            const stateLocation = latestState
              ? latestState.chapterPosition <= 0
                ? latestState.stateLabel
                : `Ch.${latestState.chapterPosition} Sc.${latestState.scenePosition} ${latestState.stateLabel}`
              : "";
            const stateNote = latestState
              ? ` | Latest state (${stateLocation}): ${latestState.appearanceDelta}`
              : "";
            return `- [${ch.id}] ${ch.name}${ch.aliases.length > 0 ? ` (aliases: ${ch.aliases.join(", ")})` : ""}: ${ch.visualProfile}${stateNote}`;
          }),
        ].join("\n")
      : "BOOK CHARACTERS: Extract every named recurring character into newCharacters with hyper-specific, immutable physical identity details (exact age, face bone structure, nose, jaw, skin tone, eye color/shape, hair color/length/texture, height/build, permanent scars) — keep temporary clothing/dirt/injuries in per-scene characterStates so characters visibly evolve across the book while keeping the exact same face!";

  return [
    "You are a supervising film sound designer and illustrated-edition art director preparing a book chapter for an immersive continuous reading experience.",
    "Read the ENTIRE text below carefully (zero truncation).",
    isSingleScene
      ? "Keep the text as 1 cohesive scene (segments array of length 1) preserving the entire text verbatim."
      : "Split the chapter into 1 to 6 sequential scenes covering the ENTIRE text verbatim in exact reading order (every paragraph appears once). ALWAYS split on explicit '* * *' scene breaks AND whenever there is a major tonal or emotional pivot (for example: NEVER merge warm domestic warmth with a sudden tense arrival or creeping dread in one scene — split them so each scene's music nails the exact emotional voltage).",
    artStyleBlock,
    musicalPaletteBlock,
    ...(priorChaptersBlock ? [priorChaptersBlock] : []),
    characterBlock,
    "Rules for each scene:",
    "- CHAPTER-WIDE MUSICAL SUITE & PROMPT-LEVEL BLENDING (CRITICAL): Plan the ENTIRE chapter's music as one unified multi-movement suite BEFORE detailing individual scenes. Fill chapterMusicSuite with a single homeKey family, compatible tempoBand, recurring sharedMotif, and unified roomAcoustic. Every consecutive scored/ambient scene MUST share that key center or move only to a closely related key (relative major/minor, fifth, or shared pivot tone), stay inside the same roomAcoustic, and weave/transform sharedMotif (documenting how in chapterMotifRole). For EVERY scene, write concrete musical handoffs in entryBridge (how 0:00-0:10 picks up the previous scene's closing pitch/pedal/timbre) and exitBridge (how the final 10-15 seconds settle onto a clean sustained pivot tone, drone, or steady pulse that flows directly into the next scene's opening without relying on artificial reverb smearing).",
    "- DIEGETIC MUSIC & GENRE FIDELITY (HIGHEST PRIORITY): If the prose explicitly describes music playing in the scene (for example: pounding nightclub dance music with a bass line and grace notes, a jazz trio in a lounge, a vinyl record in a kitchen, a folk fiddler, a synth club), HONOR THAT EXACT MUSICAL GENRE AND ENERGY! Mix it cleanly so it remains pleasant while reading, but NEVER substitute a completely different genre (such as turning club dance music into a cello piece).",
    "- AUDIO MODE ('score' | 'ambience' | 'silence'): Choose honestly like a master film sound designer:",
    "  * 'score': When music (diegetic or underscore) genuinely elevates rhythm, emotion, atmosphere, warmth, dread, or momentum. Match the book's musicalPalette and the scene's actual energy (restrained and smooth enough for reading, yet true to the genre and emotional voltage). Keep consecutive scored scenes within a cohesive harmonic family/key center and compatible acoustic room tone so transitions between scenes blur effortlessly.",
    "  * 'ambience': When full melody would distract, use an ultra-minimal, crystal-clear atmospheric texture built from THIS book's own sonic palette (1/5 to 1.5/5 density: e.g. warm filtered sub-bass thrum, airy analog pad, sparse acoustic harmonic — never muddy synthetic foley noise).",
    "  * 'silence': Use deliberately when complete quiet makes a scene hit harder (e.g. a breathless shock hush, stark dry dialogue, sterile clinical tension, or an intimate quiet pause where ANY background audio feels forced). Do not overuse silence, and do not fear it when earned.",
    "- VISUAL CADENCE & ANTI-REPETITION (needsImage + imageFocus): Treat this as a curated illustrated edition, not a picture book. Only set needsImage=true when a scene has a genuinely compelling visual moment, setting reveal, or emotional anchor (typically 1 to 3 scenes in a multi-scene chapter; 0 or 1 on a very short single-paragraph scene where text alone is punchier). CRITICAL SHOT DIVERSITY: Every illustrated scene in a chapter MUST use a clearly distinct camera distance, angle, and primary subject. NEVER generate two similar wide shots of the same room, counter, or archway across consecutive illustrated scenes! When multiple scenes occur in one location, either skip redundant images or vary dramatically across: (1) wide architectural/setting shot, (2) tight close-up detail, exterior/weather/imagined cutaway, or dynamic physical action ('moment'), and (3) intimate human 'character' portrait/two-shot. Avoid back-to-back imageFocus='environment' illustrations of the same interior.",
    "- TEMPORAL CHARACTER EVOLUTION (characterStates): For every scene where recurring characters appear, record their current story-time condition in characterStates (attire, wear, posture, lighting, props) so their look evolves accurately across the book's timeline. Leave characterNames empty on imageFocus='environment' scenes.",
    "- Avoid BOTH cliché blockbuster trailer bombast AND cartoonish sitcom parody unless the prose genuinely calls for it.",
    `- Align each scene's brief.recommendedSeconds to that scene's word count at ${params.readingWpm} WPM, clamped to ${params.minSeconds}s (${minLabel})..${params.maxSeconds}s (${maxLabel}).`,
    `- Vocal setting (for score scenes): ${params.vocalMode === "vocal" ? "Vocal allowed" : "Strictly instrumental"}.`,
    `- Total length: ${totalWords} words.`,
    directionLine,
    "",
    "<chapter>",
    params.sceneText,
    "</chapter>",
  ].join("\n");
}

function buildAudioPromptFromSpec(spec: {
  sceneText: string;
  direction: string;
  minSeconds: number;
  maxSeconds: number;
  readingWpm: number;
  vocalMode: VocalMode;
  audioMode: AudioMode;
  musicalBrief: MusicalBrief | null;
  musicalPalette?: string;
  chapterSuite?: ChapterMusicSuite;
  chapterRoadmap?: string[];
  scenePosition?: number;
  totalChapterScenes?: number;
  previousSceneNote?: string;
  nextSceneNote?: string;
}): string {
  const minLabel = formatDuration(spec.minSeconds);
  const maxLabel = formatDuration(spec.maxSeconds);
  const alignment = computeReadingAlignment({
    sceneText: spec.sceneText,
    readingWpm: spec.readingWpm,
    minSeconds: spec.minSeconds,
    maxSeconds: spec.maxSeconds,
  });

  const rec = spec.musicalBrief?.recommendedSeconds;
  const targetSec =
    typeof rec === "number" && Number.isFinite(rec)
      ? Math.min(spec.maxSeconds, Math.max(spec.minSeconds, Math.round(rec)))
      : alignment.targetSeconds;

  const lengthDirective = `Target duration: approximately ${targetSec} seconds (${formatDuration(targetSec)}), aligned to reading ${alignment.wordCount} words at ${spec.readingWpm} WPM within bounds ${spec.minSeconds}s (${minLabel}) to ${spec.maxSeconds}s (${maxLabel}).`;

  const suite = spec.chapterSuite ?? spec.musicalBrief?.chapterSuite;
  const buildSuiteAndBlendLines = (): string[] => {
    const out: string[] = [];
    if (suite) {
      const movementLabel =
        spec.scenePosition && spec.totalChapterScenes
          ? ` (Movement ${spec.scenePosition} of ${spec.totalChapterScenes})`
          : "";
      out.push(`CHAPTER MUSICAL SUITE${movementLabel} (stay strictly cohesive with the rest of this chapter):`);
      if (suite.homeKey) out.push(`- Chapter key family: ${suite.homeKey}`);
      if (suite.tempoBand) out.push(`- Chapter tempo band: ${suite.tempoBand}`);
      if (suite.sharedMotif) out.push(`- Recurring chapter motif: ${suite.sharedMotif}`);
      if (suite.roomAcoustic) out.push(`- Unified studio room & mix space: ${suite.roomAcoustic}`);
      if (suite.arcSummary) out.push(`- Chapter arc: ${suite.arcSummary}`);
      if (spec.musicalBrief?.chapterMotifRole) {
        out.push(`- This scene's motif role: ${spec.musicalBrief.chapterMotifRole}`);
      }
    }
    if (spec.chapterRoadmap && spec.chapterRoadmap.length > 1) {
      out.push("Chapter scene progression (for whole-chapter musical awareness):");
      for (const row of spec.chapterRoadmap) {
        out.push(`- ${row}`);
      }
    }
    const entryBridge = spec.musicalBrief?.entryBridge?.trim();
    if (spec.previousSceneNote?.trim() || entryBridge) {
      const prevBits = [
        spec.previousSceneNote?.trim() ? `Preceding scene ended on: ${spec.previousSceneNote.trim()}` : "",
        entryBridge ? `Opening musical handoff (0:00-0:10): ${entryBridge}` : "",
      ].filter(Boolean);
      out.push(
        `INCOMING SCENE BLEND (compose the opening 0:00-0:10 to interlock harmonically and timbrally with the preceding scene, carrying over a compatible pivot tone/pedal and identical room tone rather than starting like an unrelated track): ${prevBits.join(" | ")}`,
      );
    }
    const exitBridge = spec.musicalBrief?.exitBridge?.trim();
    if (spec.nextSceneNote?.trim() || exitBridge) {
      const nextBits = [
        spec.nextSceneNote?.trim() ? `Next scene enters on: ${spec.nextSceneNote.trim()}` : "",
        exitBridge ? `Closing musical handoff (final 10-15s): ${exitBridge}` : "",
      ].filter(Boolean);
      out.push(
        `OUTGOING SCENE BLEND (over the final 10-15 seconds, gradually simplify rhythmic/melodic motion onto a steady sustained pitch center or compatible harmonic bed that leads directly into the next scene, avoiding abrupt hard stops or dead-air fade-outs): ${nextBits.join(" | ")}`,
      );
    }
    return out;
  };

  if (spec.audioMode === "ambience") {
    const cue =
      spec.musicalBrief?.ambienceCue?.trim() ||
      spec.musicalBrief?.promptBrief?.trim() ||
      "Quiet, clean, minimal atmospheric texture evoking the scene's physical space and mood.";
    const mood = spec.musicalBrief?.mood?.trim() || "Quiet, clear, grounded stillness";
    const musicalKey = spec.musicalBrief?.musicalKey?.trim();
    const instruments = spec.musicalBrief?.instrumentation?.trim();
    const lines: string[] = [
      "Compose an ultra-minimal, crystal-clear atmospheric instrumental underscore designed to sit quietly beneath reading prose, tailored authentically to the scene's genre and setting.",
      lengthDirective,
      "Strictly instrumental only: no vocals, no lyrics, and no sudden loud spikes.",
      "PRODUCTION CLARITY & CONTINUITY (CRITICAL): Use clean, natural, transparent studio fidelity matching this book's sonic world and the chapter's exact room acoustic (never force unrelated instruments). Begin with clear, audible musical presence immediately at 0:00 (zero silent intro or dead-air lead-in) and maintain continuous gentle presence through the end with zero long silent gaps or dead-air fade-outs. Strictly avoid murky underwater low-pass muddiness, swirling phaser artifacts, or distorted synthetic noise trying to mimic raw foley.",
      `Atmospheric mood: ${mood}`,
      ...(musicalKey ? [`Musical key & pitch center: ${musicalKey}`] : []),
      ...(instruments ? [`Sonic textures: ${instruments}`] : []),
      `Scene atmosphere focus: ${cue}`,
      "Keep energy ceiling low (1/5 to 1.5/5): spacious, steady, and unobtrusive for focused reading.",
    ];
    if (spec.musicalPalette?.trim()) {
      lines.push(`Book sonic palette (stay inside this sonic world): ${spec.musicalPalette.trim()}`);
    }
    lines.push(...buildSuiteAndBlendLines());
    if (spec.direction.trim()) {
      lines.push(`User direction: ${spec.direction.trim()}`);
    }
    if (spec.musicalBrief?.narrativeArc && spec.musicalBrief.narrativeArc.length > 0) {
      lines.push("Gentle atmospheric phrasing:");
      for (const beat of spec.musicalBrief.narrativeArc) {
        lines.push(`- ${beat.timestamp}: ${beat.cue}`);
      }
    }
    return lines.join("\n");
  }

  const vocalDirective =
    spec.vocalMode === "vocal"
      ? "Include expressive vocals and lyrics drawn from the scene's themes."
      : "Strictly instrumental only: no vocals, no lyrics, no singing, no spoken word.";

  const lines: string[] = [
    "Compose a custom instrumental soundtrack movement tailored authentically to this scene's exact genre, setting, diegetic music cues, and emotional stakes as part of a cohesive chapter score.",
    lengthDirective,
    vocalDirective,
    "READING MIX & SEAMLESS SCENE BLENDING (CRITICAL): Stay 100% faithful to the musical genre, key center, room acoustic, and instruments specified below so consecutive scenes feel like continuous movements of one film score rather than unrelated tracks. Begin playing audibly right at 0:00 with ZERO silent intro, dead-air lead-in, or sluggish fade-in. Mix cleanly with smooth, ear-friendly dynamics and consistent loudness across the chapter, and maintain continuous harmonic presence through the end with zero long silent pauses or dead-air fade-outs so transitions and loops blur naturally.",
  ];
  if (spec.musicalPalette?.trim()) {
    lines.push(
      `Book sonic palette (keep consistent ensemble color across the book while writing a distinct movement): ${spec.musicalPalette.trim()}`,
    );
  }
  lines.push(...buildSuiteAndBlendLines());

  if (spec.direction.trim()) {
    lines.push(`User musical direction: ${spec.direction.trim()}`);
  }

  if (spec.musicalBrief) {
    const b = spec.musicalBrief;
    lines.push("");
    lines.push("Musical Brief (follow this key, tone, and intensity strictly):");
    if (b.title) lines.push(`Title: ${b.title}`);
    if (b.authorTone) lines.push(`Authorial tone & subtext: ${b.authorTone}`);
    if (b.intensity) lines.push(`Energy ceiling: ${b.intensity}`);
    if (b.mood) lines.push(`Mood: ${b.mood}`);
    if (b.musicalKey) lines.push(`Musical key & mode: ${b.musicalKey}`);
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
    lines.push(
      "Match the author's underlying tone and emotional stakes without over-dramatizing surface setting words.",
    );
    lines.push("Book scene:");
    lines.push(spec.sceneText);
  }

  return lines.join("\n");
}

export function buildInitialMusicPrompt(scene: Scene): string {
  return buildAudioPromptFromSpec({
    sceneText: scene.sceneText,
    direction: scene.direction,
    minSeconds: scene.minSeconds,
    maxSeconds: scene.maxSeconds,
    readingWpm: scene.readingWpm,
    vocalMode: scene.vocalMode,
    audioMode: scene.audioMode ?? "score",
    musicalBrief: scene.musicalBrief,
  });
}

export function buildSegmentMusicPrompt(scene: Scene, segment: SceneSegment): string {
  return buildAudioPromptFromSpec({
    sceneText: segment.excerpt,
    direction: scene.direction,
    minSeconds: scene.minSeconds,
    maxSeconds: scene.maxSeconds,
    readingWpm: scene.readingWpm,
    vocalMode: scene.vocalMode,
    audioMode: segment.audioMode,
    musicalBrief: segment.musicalBrief,
  });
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

export function buildSegmentImagePrompt(scene: Scene, segment: SceneSegment): string {
  const excerpt = segment.excerpt.trim().slice(0, 4500);
  const lines: string[] = [
    "Create an evocative, cinematic widescreen editorial illustration capturing this specific story beat's atmosphere, setting, and lighting.",
    "Strictly no text, no letters, no book titles, no typography, and no watermarks anywhere in the image.",
    `Beat title: ${segment.title}`,
  ];
  if (segment.visualCue.trim()) {
    lines.push(`Visual composition cue: ${segment.visualCue.trim()}`);
  }
  if (segment.musicalBrief?.mood) {
    lines.push(`Emotional tone: ${segment.musicalBrief.mood}`);
  }
  if (scene.direction.trim()) {
    lines.push(`Overall artistic hint: ${scene.direction.trim()}`);
  }
  lines.push("");
  lines.push("<beat>");
  lines.push(excerpt);
  lines.push("</beat>");
  return lines.join("\n");
}

export interface ChapterSceneMusicContext {
  chapterSuite?: ChapterMusicSuite;
  chapterRoadmap?: string[];
  previousSceneNote?: string;
  nextSceneNote?: string;
}

export function buildChapterSceneMusicPrompt(
  chapter: Chapter,
  scene: ChapterScene,
  opts: ChapterSceneMusicContext = {},
): string {
  return buildAudioPromptFromSpec({
    sceneText: scene.excerpt,
    direction: chapter.direction,
    minSeconds: 45,
    maxSeconds: 240,
    readingWpm: chapter.readingWpm,
    vocalMode: "instrumental",
    audioMode: scene.audioMode,
    musicalBrief: scene.musicalBrief,
    musicalPalette: chapter.musicalPalette,
    chapterSuite: opts.chapterSuite ?? scene.musicalBrief?.chapterSuite,
    chapterRoadmap: opts.chapterRoadmap,
    scenePosition: scene.position,
    totalChapterScenes: chapter.scenes?.length || undefined,
    previousSceneNote: opts.previousSceneNote,
    nextSceneNote: opts.nextSceneNote,
  });
}

export function buildChapterSceneImagePrompt(
  chapter: Chapter,
  scene: ChapterScene,
  bookCharacters: BookCharacter[] = chapter.characters ?? [],
  opts: { referenceCharacterNames?: string[]; priorSceneVisualCues?: string[] } = {},
): string {
  const excerpt = scene.excerpt.trim().slice(0, 4500);
  const focus = scene.imageFocus || "moment";
  const lines: string[] = [
    "Create an evocative, cinematic widescreen editorial illustration designed to sit cleanly at the close of this book scene.",
    "Strictly no text, no letters, no book titles, no typography, and no watermarks anywhere in the image.",
    ...(chapter.seriesTitle
      ? [`Series: ${chapter.seriesTitle}${chapter.seriesPosition ? ` (Book ${chapter.seriesPosition})` : ""}`]
      : []),
    `Book: ${chapter.bookTitle}`,
    `Chapter ${chapter.position}: ${chapter.title}`,
    `Scene ${scene.position}: ${scene.title}`,
  ];
  if (chapter.artStyle?.trim()) {
    lines.push(
      `MANDATORY BOOK ART STYLE (maintain exact visual continuity across every illustration in this book): ${chapter.artStyle.trim()}`,
    );
  }

  if (focus === "environment") {
    lines.push(
      "COMPOSITION FOCUS (ENVIRONMENT / ATMOSPHERE): Frame an atmospheric landscape, architectural, weather, or symbolic object widescreen study. Do NOT make this a close-up portrait of people; keep human figures either absent or tiny, distant silhouettes dwarfed by the setting.",
    );
  } else {
    const sceneSearchText = `${scene.title}\n${scene.visualCue}\n${excerpt}`.toLowerCase();
    const explicitNames = new Set((scene.characterNames ?? []).map((n) => n.trim().toLowerCase()));
    const matchedCharacters = bookCharacters.filter((ch) => {
      const names = [ch.name, ...ch.aliases].map((n) => n.trim().toLowerCase()).filter(Boolean);
      return names.some((n) => explicitNames.has(n) || (explicitNames.size === 0 && sceneSearchText.includes(n)));
    });
    if (matchedCharacters.length > 0) {
      if (opts.referenceCharacterNames && opts.referenceCharacterNames.length > 0) {
        lines.push(
          `VISUAL LIKENESS LOCK: Attached reference illustration(s) establish the canonical face, age, hair, and build of ${opts.referenceCharacterNames.join(", ")}. Preserve their exact facial likeness while updating their clothing, grime, injuries, posture, and lighting strictly to match their CURRENT STORY-TIME STATE below.`,
        );
      }
      lines.push(
        "CHARACTER IDENTITY & CURRENT STORY-TIME STATE (maintain identical core face/build while evolving condition to this exact moment in the book):",
      );
      for (const ch of matchedCharacters) {
        const sceneState = (scene.characterStates ?? []).find(
          (st) =>
            st.name.toLowerCase() === ch.name.toLowerCase() ||
            ch.aliases.some((a) => a.toLowerCase() === st.name.toLowerCase()),
        );
        const priorState = [...(ch.states ?? [])]
          .filter(
            (st) =>
              st.chapterPosition < chapter.position ||
              (st.chapterPosition === chapter.position && st.scenePosition <= scene.position),
          )
          .at(-1);
        const stateText = sceneState
          ? `CURRENT STATE [Ch.${chapter.position} Sc.${scene.position} - ${sceneState.stateLabel}]: ${sceneState.appearanceDelta}`
          : priorState
            ? `CURRENT STATE [${
                priorState.chapterPosition <= 0
                  ? priorState.stateLabel
                  : `Ch.${priorState.chapterPosition} Sc.${priorState.scenePosition} - ${priorState.stateLabel}`
              }]: ${priorState.appearanceDelta}`
            : "";
        lines.push(
          `- [${ch.id}] ${ch.name} — CORE IDENTITY: ${ch.visualProfile}${stateText ? ` | ${stateText}` : ""}`,
        );
      }
    }
  }

  if (opts.priorSceneVisualCues && opts.priorSceneVisualCues.length > 0) {
    lines.push(
      "ANTI-REPETITION DIRECTIVE (CRITICAL): Earlier illustrations in this same chapter ALREADY depicted the scenes below. Use a markedly different camera distance, angle, lighting balance, and focal subject — NEVER repeat the same room angle, foreground/background layout, or composition:",
    );
    for (const prior of opts.priorSceneVisualCues) {
      lines.push(`- Already illustrated: ${prior}`);
    }
  }
  if (scene.visualCue.trim()) {
    lines.push(`Visual composition cue: ${scene.visualCue.trim()}`);
  }
  if (scene.musicalBrief?.mood) {
    lines.push(`Emotional tone: ${scene.musicalBrief.mood}`);
  }
  if (chapter.direction.trim()) {
    lines.push(`Artistic direction: ${chapter.direction.trim()}`);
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
        recommendedAudioMode: normalizeAudioMode(parsed.recommendedAudioMode),
        audioRationale: parsed.audioRationale ? String(parsed.audioRationale).trim() : "",
        ambienceCue: parsed.ambienceCue ? String(parsed.ambienceCue).trim() : "",
        authorTone: parsed.authorTone ? String(parsed.authorTone).trim() : "",
        intensity: parsed.intensity ? String(parsed.intensity).trim() : "",
        mood: String(parsed.mood ?? "").trim(),
        musicalKey: parsed.musicalKey ? String(parsed.musicalKey).trim() : "",
        tempoBpm: String(parsed.tempoBpm ?? "").trim(),
        instrumentation: String(parsed.instrumentation ?? "").trim(),
        avoid: parsed.avoid ? String(parsed.avoid).trim() : "",
        recommendedSeconds,
        entryBridge: parsed.entryBridge ? String(parsed.entryBridge).trim() : "",
        exitBridge: parsed.exitBridge ? String(parsed.exitBridge).trim() : "",
        chapterMotifRole: parsed.chapterMotifRole ? String(parsed.chapterMotifRole).trim() : "",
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

  async chunkScene(params: ChunkSceneParams): Promise<ChunkSceneResult> {
    try {
      const interaction = (await this.textClient.interactions.create({
        model: ANALYSIS_MODEL,
        input: buildChunkPrompt(params),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: SCENE_CHUNKS_SCHEMA,
        },
      })) as unknown as RawInteraction;

      const text = extractTextFromInteraction(interaction);
      if (!text) {
        throw new Error(`Empty structured chunk response from ${ANALYSIS_MODEL}.`);
      }

      const parsed = JSON.parse(text) as {
        artStyle?: string;
        musicalPalette?: string;
        chapterMusicSuite?: Partial<ChapterMusicSuite>;
        chapterSummary?: string;
        endingTone?: string;
        newCharacters?: Array<{
          name?: string;
          aliases?: string[];
          visualProfile?: string;
        }>;
        segments?: Array<{
          title?: string;
          excerpt?: string;
          shiftReason?: string;
          needsImage?: boolean;
          imageFocus?: string;
          imageRationale?: string;
          visualCue?: string;
          characterNames?: string[];
          characterStates?: Array<{
            name?: string;
            stateLabel?: string;
            appearanceDelta?: string;
          }>;
          brief?: Partial<MusicalBrief>;
        }>;
      };

      const artStyle = String(parsed.artStyle ?? params.existingArtStyle ?? "").trim();
      const musicalPalette = String(
        parsed.musicalPalette ?? params.existingMusicalPalette ?? "",
      ).trim();
      const rawSuite = parsed.chapterMusicSuite;
      const chapterMusicSuite: ChapterMusicSuite | undefined =
        rawSuite &&
        (rawSuite.homeKey || rawSuite.tempoBand || rawSuite.sharedMotif || rawSuite.roomAcoustic || rawSuite.arcSummary)
          ? {
              homeKey: String(rawSuite.homeKey ?? "").trim(),
              tempoBand: String(rawSuite.tempoBand ?? "").trim(),
              sharedMotif: String(rawSuite.sharedMotif ?? "").trim(),
              roomAcoustic: String(rawSuite.roomAcoustic ?? "").trim(),
              arcSummary: String(rawSuite.arcSummary ?? "").trim(),
            }
          : undefined;
      const chapterSummary = String(parsed.chapterSummary ?? "").trim();
      const endingTone = String(parsed.endingTone ?? "").trim();
      const newCharacters: CharacterProfileDraft[] = Array.isArray(parsed.newCharacters)
        ? parsed.newCharacters
            .map((ch) => ({
              name: String(ch?.name ?? "").trim(),
              aliases: Array.isArray(ch?.aliases)
                ? ch.aliases.map((a) => String(a ?? "").trim()).filter(Boolean)
                : [],
              visualProfile: String(ch?.visualProfile ?? "").trim(),
            }))
            .filter((ch) => ch.name.length > 0 && ch.visualProfile.length > 0)
        : [];

      const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
      if (rawSegments.length === 0) {
        throw new Error("Thematic chunking returned zero segments.");
      }

      const segments: SceneChunkDraft[] = rawSegments.slice(0, 6).map((seg, idx) => {
        const excerpt = String(seg?.excerpt ?? "").trim() || params.sceneText.trim();
        const alignment = computeReadingAlignment({
          sceneText: excerpt,
          readingWpm: params.readingWpm,
          minSeconds: params.minSeconds,
          maxSeconds: params.maxSeconds,
        });
        const rawBrief = seg?.brief ?? {};
        const rawRec = Number(rawBrief.recommendedSeconds);
        const targetSeconds = Number.isFinite(rawRec)
          ? Math.min(params.maxSeconds, Math.max(params.minSeconds, Math.round(rawRec)))
          : alignment.targetSeconds;
        const audioMode = normalizeAudioMode(rawBrief.recommendedAudioMode);
        const audioRationale = String(rawBrief.audioRationale ?? "").trim();
        const needsImage = typeof seg?.needsImage === "boolean" ? seg.needsImage : idx % 2 === 0;
        const imageFocus: ImageFocus =
          seg?.imageFocus === "environment" || seg?.imageFocus === "character" || seg?.imageFocus === "moment"
            ? seg.imageFocus
            : "moment";
        const imageRationale = String(seg?.imageRationale ?? "").trim();
        const characterNames = Array.isArray(seg?.characterNames)
          ? seg.characterNames.map((n) => String(n ?? "").trim()).filter(Boolean)
          : [];
        const characterStates: SceneCharacterState[] = Array.isArray(seg?.characterStates)
          ? seg.characterStates
              .map((st) => ({
                name: String(st?.name ?? "").trim(),
                stateLabel: String(st?.stateLabel ?? "").trim(),
                appearanceDelta: String(st?.appearanceDelta ?? "").trim(),
              }))
              .filter((st) => st.name.length > 0 && (st.stateLabel.length > 0 || st.appearanceDelta.length > 0))
          : [];

        const musicalBrief: MusicalBrief = {
          title: String(rawBrief.title ?? seg?.title ?? `Scene ${idx + 1}`).trim(),
          recommendedAudioMode: audioMode,
          audioRationale,
          ambienceCue: rawBrief.ambienceCue ? String(rawBrief.ambienceCue).trim() : "",
          authorTone: rawBrief.authorTone ? String(rawBrief.authorTone).trim() : "",
          intensity: rawBrief.intensity ? String(rawBrief.intensity).trim() : "",
          mood: String(rawBrief.mood ?? "").trim(),
          musicalKey: rawBrief.musicalKey ? String(rawBrief.musicalKey).trim() : "",
          tempoBpm: String(rawBrief.tempoBpm ?? "").trim(),
          instrumentation: String(rawBrief.instrumentation ?? "").trim(),
          avoid: rawBrief.avoid ? String(rawBrief.avoid).trim() : "",
          recommendedSeconds: targetSeconds,
          entryBridge: rawBrief.entryBridge ? String(rawBrief.entryBridge).trim() : "",
          exitBridge: rawBrief.exitBridge ? String(rawBrief.exitBridge).trim() : "",
          chapterMotifRole: rawBrief.chapterMotifRole ? String(rawBrief.chapterMotifRole).trim() : "",
          ...(chapterMusicSuite ? { chapterSuite: chapterMusicSuite } : {}),
          narrativeArc: Array.isArray(rawBrief.narrativeArc)
            ? rawBrief.narrativeArc.map((beat) => ({
                timestamp: String(beat?.timestamp ?? "").trim(),
                cue: String(beat?.cue ?? "").trim(),
              }))
            : [],
          promptBrief: String(rawBrief.promptBrief ?? "").trim(),
        };

        return {
          title: String(seg?.title ?? musicalBrief.title ?? `Scene ${idx + 1}`).trim(),
          excerpt,
          shiftReason: String(seg?.shiftReason ?? "").trim(),
          wordCount: alignment.wordCount,
          targetSeconds,
          audioMode,
          audioRationale,
          needsImage,
          imageFocus,
          imageRationale,
          visualCue: String(seg?.visualCue ?? "").trim(),
          characterNames,
          characterStates,
          musicalBrief,
        };
      });

      const usage = extractUsage(interaction);
      const costUsd = calculateAnalysisCostUsd(usage);

      return {
        artStyle,
        musicalPalette,
        ...(chapterMusicSuite ? { chapterMusicSuite } : {}),
        chapterSummary,
        endingTone,
        newCharacters,
        segments,
        interactionId: interaction.id ?? null,
        usage,
        costUsd,
      };
    } catch (error) {
      throw formatGeminiError(error, "Thematic chunking");
    }
  }

  async generateMusic(params: GenerateMusicParams): Promise<GeneratedMusicResult> {
    const invoke = async (inputPrompt: string): Promise<RawInteraction> => {
      // Strictly omit system_instruction, thinking_config, tools, and image inputs for lyria-4.
      const request: {
        model: string;
        input: string;
        store: boolean;
        previous_interaction_id?: string;
      } = {
        model: MUSIC_MODEL,
        input: inputPrompt,
        store: true,
      };
      if (params.previousInteractionId) {
        request.previous_interaction_id = params.previousInteractionId;
      }
      return (await this.musicClient.interactions.create(request)) as unknown as RawInteraction;
    };

    try {
      let interaction: RawInteraction;
      try {
        interaction = await invoke(params.prompt);
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : String(firstErr).toLowerCase();
        const isPolicyOrRecitation =
          msg.includes("recitation") || msg.includes("copyright") || msg.includes("prohibited");
        if (!isPolicyOrRecitation || params.previousInteractionId) {
          throw firstErr;
        }
        // Retry once with a clean, original-composition framing stripped of titles/proper nouns
        const safePrompt = [
          "Compose a completely original instrumental soundtrack cue with zero references to any existing songs, artists, or copyrighted works.",
          ...params.prompt
            .split("\n")
            .filter((line) => !/^(Title:|Book:|Chapter:)/i.test(line.trim())),
        ].join("\n");
        interaction = await invoke(safePrompt);
      }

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
      const refs = params.referenceImages ?? [];
      const inputPayload =
        refs.length > 0
          ? [
              { type: "text" as const, text: params.prompt },
              ...refs.map((ref) => ({
                type: "image" as const,
                data: ref.data.toString("base64"),
                mime_type: ref.mimeType,
              })),
            ]
          : params.prompt;

      const interaction = (await this.musicClient.interactions.create({
        model: IMAGE_MODEL,
        input: inputPayload as unknown as string,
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
