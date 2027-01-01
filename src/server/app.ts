import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Hono, type Context } from "hono";
import {
  COMMENT_COLOR_PRESETS,
  estimateMaxBoundCosts,
  formatDuration,
  normalizeCommentColor,
  type AudioMode,
  type ChapterKind,
  type CostEvent,
  type FeatureFlags,
  type MusicalBrief,
  type PublicSharedTake,
  type VocalMode,
} from "../shared/types.ts";
import {
  clearSessionCookie,
  createAuthMiddleware,
  isAuthenticated,
  setSessionCookie,
  verifyPassword,
} from "./auth.ts";
import { BooksStore } from "./books-store.ts";
import { loadConfig, type AppConfig } from "./config.ts";
import { decryptSecret, encryptSecret, maskApiKey } from "./crypto.ts";
import { ResonareStore } from "./db.ts";
import {
  isValidFlagKey,
  resolveFeatureFlags,
  setFeatureFlagOverride,
} from "./flags.ts";
import {
  ANALYSIS_MODEL,
  IMAGE_MODEL,
  MUSIC_MODEL,
  buildChapterSceneImagePrompt,
  buildChapterSceneMusicPrompt,
  buildInitialMusicPrompt,
  buildSceneImagePrompt,
  buildSegmentImagePrompt,
  buildSegmentMusicPrompt,
  LiveGeminiProvider,
  type GeminiProvider,
} from "./gemini.ts";
import { parseMp3DurationSeconds, trimMp3Silence } from "./mp3.ts";
import {
  buildShareDescription,
  getDefaultOgPng,
  injectSocialMeta,
  readImageDimensions,
  type SocialMeta,
} from "./og.ts";
import { REFERENCE_STORY_CHAPTERS } from "./reference-stories.ts";

const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(path.resolve("./package.json"), "utf8")) as {
      version?: string;
    };
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

export interface CreateAppOptions {
  config?: Partial<AppConfig>;
  store?: ResonareStore;
  provider?: GeminiProvider | null;
  featureFlags?: Partial<FeatureFlags>;
}

export interface ResonareApp {
  app: Hono;
  config: AppConfig;
  store: ResonareStore;
  waitForPendingJobs: () => Promise<void>;
  close: () => void;
}

interface ParsedRange {
  start: number;
  end: number;
}

function parseByteRange(rangeHeader: string, fileSize: number): ParsedRange | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";

  if (rawStart === "") {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0 || fileSize === 0) {
      return "invalid";
    }
    const start = Math.max(0, fileSize - suffixLength);
    return { start, end: fileSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd === "" ? fileSize - 1 : Math.min(Number(rawEnd), fileSize - 1);
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    return "invalid";
  }
  return { start, end };
}

function safeDownloadFilename(title: string, version: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${slug || "resonare-theme"}-v${version}.mp3`;
}

function safeImageDownloadFilename(title: string, mimeType: string, version?: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const ext = mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : "png";
  const suffix = version !== undefined ? `-art-v${version}` : "";
  return `${slug || "resonare-scene"}${suffix}.${ext}`;
}

function csvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatCostsCsv(events: CostEvent[]): string {
  const header = [
    "created_at",
    "scene_id",
    "scene_title",
    "take_id",
    "operation",
    "model",
    "interaction_id",
    "input_tokens",
    "cached_tokens",
    "output_tokens",
    "thought_tokens",
    "estimated_cost_usd",
    "cost_usd",
    "pricing_note",
  ].join(",");

  const rows = events.map((ev) =>
    [
      csvCell(ev.createdAt),
      csvCell(ev.sceneId),
      csvCell(ev.sceneTitle),
      csvCell(ev.takeId),
      csvCell(ev.operation),
      csvCell(ev.model),
      csvCell(ev.interactionId),
      csvCell(ev.inputTokens),
      csvCell(ev.cachedTokens),
      csvCell(ev.outputTokens),
      csvCell(ev.thoughtTokens),
      csvCell(ev.estimatedCostUsd.toFixed(6)),
      csvCell(ev.costUsd.toFixed(6)),
      csvCell(ev.pricingNote),
    ].join(","),
  );

  return [header, ...rows].join("\n") + "\n";
}

async function unlinkSafe(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      console.error(`Failed to remove audio file ${filePath}:`, err);
    }
  }
}

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const SHARE_PATH_RE = /^\/s\/([^/]+)\/([^/]+)\/?$/;

function resolvePublicOrigin(c: Context): string {
  const rawProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const rawHost =
    c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host")?.trim();
  try {
    const parsed = new URL(c.req.url);
    const proto = rawProto || parsed.protocol.replace(/:$/, "") || "https";
    const host = rawHost || parsed.host;
    return `${proto}://${host}`;
  } catch {
    return rawHost ? `${rawProto || "https"}://${rawHost}` : "http://localhost:3000";
  }
}

function streamAudioResponse(
  c: Context,
  filePath: string,
  mimeType: string,
  downloadFilename: string | null,
  cacheControl: string,
): Response {
  const fileSize = statSync(filePath).size;
  const headers = new Headers();
  headers.set("Content-Type", mimeType || "audio/mpeg");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", cacheControl);

  if (downloadFilename) {
    headers.set("Content-Disposition", `attachment; filename="${downloadFilename}"`);
  }

  const rangeHeader = c.req.header("range");
  if (rangeHeader) {
    const parsed = parseByteRange(rangeHeader, fileSize);
    if (parsed === "invalid") {
      headers.set("Content-Range", `bytes */${fileSize}`);
      return new Response(null, { status: 416, headers });
    }
    const chunkLength = parsed.end - parsed.start + 1;
    headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${fileSize}`);
    headers.set("Content-Length", String(chunkLength));
    const stream = Readable.toWeb(
      createReadStream(filePath, { start: parsed.start, end: parsed.end }),
    ) as ReadableStream;
    return new Response(stream, { status: 206, headers });
  }

  headers.set("Content-Length", String(fileSize));
  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new Response(stream, { status: 200, headers });
}

export function createApp(options: CreateAppOptions = {}): ResonareApp {
  const config = loadConfig(options.config);
  const store = options.store ?? new ResonareStore(config.dbPath, config.audioDir, config.imageDir);
  const books = new BooksStore(store.getDatabase());

  let lazyProvider: GeminiProvider | null = options.provider ?? null;
  const resolveApiKey = (): { key: string | null; source: "custom" | "env" | "none" } => {
    const encrypted = store.getSetting("gemini_api_key_enc");
    if (encrypted) {
      const decrypted = decryptSecret(encrypted, config.encryptionSeed);
      if (decrypted && decrypted.trim().length > 0) {
        return { key: decrypted.trim(), source: "custom" };
      }
    }
    if (config.geminiApiKey) {
      return { key: config.geminiApiKey, source: "env" };
    }
    return { key: null, source: "none" };
  };

  const getProvider = (): GeminiProvider => {
    if (options.provider) {
      return options.provider;
    }
    if (!lazyProvider) {
      lazyProvider = new LiveGeminiProvider(resolveApiKey().key);
    }
    return lazyProvider;
  };

  const pendingJobs = new Set<Promise<void>>();
  const trackJob = (job: Promise<void>): void => {
    pendingJobs.add(job);
    void job.finally(() => {
      pendingJobs.delete(job);
    });
  };

  const app = new Hono();
  const getFlagsState = () => resolveFeatureFlags(store, options.featureFlags);

  app.use("/api/*", createAuthMiddleware(config.appPassword));

  // Health
  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      version: APP_VERSION,
      authRequired: Boolean(config.appPassword),
      hasApiKey: Boolean(options.provider || resolveApiKey().key),
      flags: getFlagsState().flags,
    });
  });

  // Feature flags
  app.get("/api/flags", (c) => {
    return c.json(getFlagsState());
  });

  app.patch("/api/flags", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    let updatedAny = false;
    for (const [key, value] of Object.entries(body)) {
      if (!isValidFlagKey(key)) {
        return c.json({ error: `Unknown feature flag: ${key}` }, 400);
      }
      if (typeof value !== "boolean" && value !== null) {
        return c.json({ error: `Flag ${key} must be boolean or null.` }, 400);
      }
      setFeatureFlagOverride(store, key, value);
      updatedAny = true;
    }
    if (!updatedAny) {
      return c.json({ error: "Provide at least one flag key to update." }, 400);
    }
    return c.json(getFlagsState());
  });

  // Bundled Reference Story Chapters (gated by referenceStory flag)
  app.get("/api/reference-stories", (c) => {
    if (!getFlagsState().flags.referenceStory) {
      return c.json({ error: "Reference story importer is disabled." }, 404);
    }
    return c.json({
      chapters: REFERENCE_STORY_CHAPTERS.map(({ slug, series, title, wordCount }) => ({
        slug,
        series,
        title,
        wordCount,
      })),
    });
  });

  app.post("/api/reference-stories/:slug/import", (c) => {
    if (!getFlagsState().flags.referenceStory) {
      return c.json({ error: "Reference story importer is disabled." }, 404);
    }
    const slug = c.req.param("slug");
    const chapter = REFERENCE_STORY_CHAPTERS.find((ch) => ch.slug === slug);
    if (!chapter) {
      return c.json({ error: "Reference chapter not found." }, 404);
    }
    const scene = store.createScene({
      title: chapter.title,
      sceneText: chapter.sceneText,
      direction: "",
    });
    return c.json({ scene }, 201);
  });

  // =========================================================================
  // Books -> Chapters -> Scenes Management API & Automated Production Pipeline
  // =========================================================================

  const produceChapterSceneAssets = async (
    chapterId: string,
    sceneId: string,
    opts: { audio?: boolean; image?: boolean; force?: boolean },
  ): Promise<{ audioOk: boolean; imageOk: boolean }> => {
    const chapter = books.getChapter(chapterId);
    const scene = books.getChapterScene(sceneId);
    if (!chapter || !scene) return { audioOk: false, imageOk: false };
    const provider = getProvider();
    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: scene.excerpt.length,
      maxSeconds: 240,
    });

    const wantAudio = opts.audio !== false;
    const wantImage = opts.image !== false;

    const audioTask = async (): Promise<boolean> => {
      if (!wantAudio) return true;
      if (scene.audioMode === "silence") {
        books.setChapterSceneAssetStatus(sceneId, "audio", "skipped");
        return true;
      }
      if (!opts.force && scene.audioTake) {
        books.setChapterSceneAssetStatus(sceneId, "audio", "ready");
        return true;
      }
      books.setChapterSceneAssetStatus(sceneId, "audio", "generating");
      const takeId = books.allocateAudioTakeId();
      const audioFilename = `${chapterId}-${takeId}.mp3`;
      const audioPath = path.join(config.audioDir, audioFilename);
      try {
        // Build full chapter-wide musical context: chapter suite, scene roadmap, incoming handoff (including prior scene's actual Lyria songPlan), and outgoing handoff into next scene
        const freshChapterForAudio = books.getChapter(chapterId) ?? chapter;
        const chapterScenes = [...(freshChapterForAudio.scenes ?? [])].sort((a, b) => a.position - b.position);
        const chapterSuite =
          scene.musicalBrief?.chapterSuite ??
          chapterScenes.find((s) => s.musicalBrief?.chapterSuite)?.musicalBrief?.chapterSuite;

        const chapterRoadmap = chapterScenes.map((s) => {
          const isCurrent = s.id === scene.id;
          const b = s.musicalBrief;
          const meta = [s.audioMode, b?.musicalKey, b?.tempoBpm, b?.intensity].filter(Boolean).join(", ");
          return `${isCurrent ? "[CURRENT SCENE] " : ""}Sc.${s.position} "${s.title}" (${meta || s.audioMode}): ${b?.mood || s.shiftReason || "scene beat"}`;
        });

        let previousSceneNote = "";
        let nextSceneNote = "";
        const seriesCtxForAudio = books.getSeriesContextForBook(freshChapterForAudio.bookId);
        const bundleForAudio = books.getBookWithChapters(freshChapterForAudio.bookId);
        if (bundleForAudio) {
          const orderedScenes: Array<{ chId: string; chPos: number; chTitle: string; endingTone: string; sc: typeof scene }> = [];
          for (const ch of bundleForAudio.chapters) {
            for (const s of ch.scenes) {
              orderedScenes.push({
                chId: ch.id,
                chPos: ch.position,
                chTitle: ch.title,
                endingTone: ch.endingTone,
                sc: s,
              });
            }
          }
          const idx = orderedScenes.findIndex((item) => item.sc.id === scene.id);
          if (idx > 0) {
            // Walk back past any deliberate silence scene to find the last audible scene, noting silence if immediately preceding
            const immediatePrev = orderedScenes[idx - 1];
            let audiblePrev = immediatePrev;
            if (immediatePrev.sc.audioMode === "silence") {
              for (let j = idx - 2; j >= 0; j -= 1) {
                if (orderedScenes[j].sc.audioMode !== "silence") {
                  audiblePrev = orderedScenes[j];
                  break;
                }
              }
            }
            const prevBrief = audiblePrev.sc.musicalBrief;
            const rawSongPlan = audiblePrev.sc.audioTake?.songPlan?.replace(/\s+/g, " ").trim() ?? "";
            const compactSongPlan = rawSongPlan.length > 260 ? `${rawSongPlan.slice(0, 257)}...` : rawSongPlan;
            const parts = [
              `Ch.${audiblePrev.chPos} Sc.${audiblePrev.sc.position} "${audiblePrev.sc.title}" (${audiblePrev.sc.audioMode})`,
              immediatePrev.sc.audioMode === "silence" ? "Preceded directly by a brief deliberate silence beat" : "",
              prevBrief?.musicalKey ? `Key: ${prevBrief.musicalKey}` : "",
              prevBrief?.tempoBpm ? `Tempo: ${prevBrief.tempoBpm}` : "",
              prevBrief?.mood ? `Mood: ${prevBrief.mood}` : "",
              prevBrief?.instrumentation ? `Instruments: ${prevBrief.instrumentation}` : "",
              prevBrief?.exitBridge ? `Closing handoff: ${prevBrief.exitBridge}` : "",
              compactSongPlan ? `Actual prior track plan: ${compactSongPlan}` : "",
              audiblePrev.chPos < freshChapterForAudio.position && audiblePrev.endingTone
                ? `Prior chapter ended in: ${audiblePrev.endingTone}`
                : "",
            ].filter(Boolean);
            previousSceneNote = parts.join(" | ");
          } else if (seriesCtxForAudio.previousBookLastSceneNote) {
            previousSceneNote = seriesCtxForAudio.previousBookLastSceneNote;
          }

          if (idx >= 0 && idx + 1 < orderedScenes.length && orderedScenes[idx + 1].chId === freshChapterForAudio.id) {
            const next = orderedScenes[idx + 1];
            const nextBrief = next.sc.musicalBrief;
            if (next.sc.audioMode === "silence") {
              nextSceneNote = `Sc.${next.sc.position} "${next.sc.title}" is deliberate silence (resolve calmly onto a quiet sustained pitch that yields cleanly to stillness).`;
            } else {
              const nextParts = [
                `Sc.${next.sc.position} "${next.sc.title}" (${next.sc.audioMode})`,
                nextBrief?.musicalKey ? `Key: ${nextBrief.musicalKey}` : "",
                nextBrief?.tempoBpm ? `Tempo: ${nextBrief.tempoBpm}` : "",
                nextBrief?.mood ? `Mood: ${nextBrief.mood}` : "",
                nextBrief?.instrumentation ? `Instruments: ${nextBrief.instrumentation}` : "",
                nextBrief?.entryBridge ? `Opening pickup: ${nextBrief.entryBridge}` : "",
              ].filter(Boolean);
              nextSceneNote = nextParts.join(" | ");
            }
          }
        }
        const effectiveChapterForAudio = {
          ...freshChapterForAudio,
          musicalPalette: freshChapterForAudio.musicalPalette || seriesCtxForAudio.effectiveMusicalPalette,
        };
        const prompt = buildChapterSceneMusicPrompt(effectiveChapterForAudio, scene, {
          chapterSuite,
          chapterRoadmap,
          previousSceneNote,
          nextSceneNote,
        });
        const result = await provider.generateMusic({ prompt });
        const { buffer: finalAudio } = await trimMp3Silence(result.audioBuffer);
        await writeFile(audioPath, finalAudio);

        store.recordCostEvent({
          sceneId: chapterId,
          sceneTitle: `${chapter.bookTitle} · ${chapter.title} · #${scene.position} ${scene.title}`,
          takeId,
          operation: "generate",
          model: MUSIC_MODEL,
          interactionId: result.interactionId,
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.10 flat/${scene.audioMode} (scene #${scene.position}, ${chapter.readingWpm} WPM)`,
        });

        books.addChapterSceneAudioTake(sceneId, {
          takeId,
          interactionId: result.interactionId,
          prompt,
          songPlan: result.songPlan,
          audioFilename,
          mimeType: result.mimeType || "audio/mpeg",
          byteSize: finalAudio.byteLength,
          durationSeconds: parseMp3DurationSeconds(finalAudio),
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
        });
        return true;
      } catch (err) {
        await unlinkSafe(audioPath);
        const msg = err instanceof Error ? err.message : "Scene audio generation failed.";
        books.setChapterSceneAssetStatus(sceneId, "audio", "failed", msg);
        return false;
      }
    };

    const imageTask = async (): Promise<boolean> => {
      if (!wantImage) return true;
      if (!scene.needsImage) {
        books.setChapterSceneAssetStatus(sceneId, "image", "skipped");
        return true;
      }
      if (!opts.force && scene.imageTake) {
        books.setChapterSceneAssetStatus(sceneId, "image", "ready");
        return true;
      }
      books.setChapterSceneAssetStatus(sceneId, "image", "generating");
      const imageId = books.allocateImageTakeId();
      let imagePath = "";
      try {
        const freshChapter = books.getChapter(chapterId) ?? chapter;
        const seriesCtxForImg = books.getSeriesContextForBook(freshChapter.bookId);
        const effectiveCharacters = seriesCtxForImg.effectiveCharacters;
        const effectiveChapterForImg = {
          ...freshChapter,
          artStyle: freshChapter.artStyle || seriesCtxForImg.effectiveArtStyle,
          characters: effectiveCharacters,
        };
        const referenceImages: Array<{ data: Buffer; mimeType: string; label?: string }> = [];
        const referenceCharacterNames: string[] = [];

        const matchedCharacters =
          scene.imageFocus === "environment"
            ? []
            : effectiveCharacters.filter((ch) => {
                const names = [ch.name, ...ch.aliases].map((n) => n.toLowerCase()).filter(Boolean);
                const explicit = new Set(scene.characterNames.map((n) => n.toLowerCase()));
                if (explicit.size > 0) {
                  return names.some((n) => explicit.has(n));
                }
                const searchText = `${scene.title}\n${scene.visualCue}\n${scene.excerpt}`.toLowerCase();
                return names.some((n) => searchText.includes(n));
              });

        const seenRefFiles = new Set<string>();
        for (const ch of matchedCharacters) {
          if (referenceImages.length >= 2) break;
          const priorWithImg = [...ch.states]
            .filter(
              (st) =>
                st.referenceImageFilename &&
                (st.chapterPosition < freshChapter.position ||
                  (st.chapterPosition === freshChapter.position && st.scenePosition < scene.position)),
            )
            .at(-1);
          if (!priorWithImg?.referenceImageFilename || seenRefFiles.has(priorWithImg.referenceImageFilename)) {
            continue;
          }
          const refPath = path.join(config.imageDir, path.basename(priorWithImg.referenceImageFilename));
          if (!existsSync(refPath)) continue;
          try {
            const data = await readFile(refPath);
            const mimeType = refPath.endsWith(".jpg") || refPath.endsWith(".jpeg") ? "image/jpeg" : "image/png";
            referenceImages.push({ data, mimeType, label: ch.name });
            referenceCharacterNames.push(ch.name);
            seenRefFiles.add(priorWithImg.referenceImageFilename);
          } catch {
            // Skip unreadable reference file
          }
        }

        const priorSceneVisualCues = (freshChapter.scenes ?? [])
          .filter((s) => s.position < scene.position && s.needsImage && s.visualCue?.trim())
          .map((s) => `Scene ${s.position} "${s.title}" (${s.imageFocus || "moment"}): ${s.visualCue.trim()}`);

        const prompt = buildChapterSceneImagePrompt(effectiveChapterForImg, scene, effectiveCharacters, {
          referenceCharacterNames,
          priorSceneVisualCues,
        });
        const result = await provider.generateImage({
          prompt,
          ...(referenceImages.length > 0 ? { referenceImages } : {}),
        });
        const ext =
          result.mimeType.includes("jpeg") || result.mimeType.includes("jpg") ? "jpg" : "png";
        const filename = `${chapterId}-${imageId}.${ext}`;
        imagePath = path.join(config.imageDir, filename);
        await writeFile(imagePath, result.imageBuffer);

        store.recordCostEvent({
          sceneId: chapterId,
          sceneTitle: `${chapter.bookTitle} · ${chapter.title} · #${scene.position} ${scene.title}`,
          takeId: imageId,
          operation: "image",
          model: IMAGE_MODEL,
          interactionId: result.interactionId,
          usage: result.usage,
          estimatedCostUsd: maxEstimate.imageMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.0336/1K image + tokens (scene #${scene.position})`,
        });

        books.addChapterSceneImageTake(sceneId, {
          imageId,
          interactionId: result.interactionId,
          prompt,
          filename,
          mimeType: result.mimeType,
          byteSize: result.imageBuffer.byteLength,
          estimatedCostUsd: maxEstimate.imageMaxUsd,
          costUsd: result.costUsd,
        });

        // Anchor this generated image on the timeline state of any featured characters for future scenes
        for (const ch of matchedCharacters) {
          let bookCharId = ch.id;
          if (ch.bookId !== freshChapter.bookId) {
            const synced = books.upsertBookCharacters(freshChapter.bookId, [
              { name: ch.name, aliases: ch.aliases, visualProfile: ch.visualProfile },
            ]);
            const localMatch = synced.find(
              (c) => c.name.toLowerCase() === ch.name.toLowerCase(),
            );
            if (!localMatch) continue;
            bookCharId = localMatch.id;
          }
          const st = scene.characterStates.find(
            (s) =>
              s.name.toLowerCase() === ch.name.toLowerCase() ||
              ch.aliases.some((a) => a.toLowerCase() === s.name.toLowerCase()),
          );
          books.upsertCharacterTimelineState({
            characterId: bookCharId,
            chapterId,
            chapterPosition: freshChapter.position,
            scenePosition: scene.position,
            stateLabel: st?.stateLabel || scene.title,
            appearanceDelta: st?.appearanceDelta || "",
            referenceImageFilename: filename,
          });
        }
        return true;
      } catch (err) {
        if (imagePath) await unlinkSafe(imagePath);
        const msg = err instanceof Error ? err.message : "Scene artwork generation failed.";
        books.setChapterSceneAssetStatus(sceneId, "image", "failed", msg);
        return false;
      }
    };

    const [audioOk, imageOk] = await Promise.all([audioTask(), imageTask()]);
    return { audioOk, imageOk };
  };

  const runChapterProductionWork = async (
    chapterId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> => {
    try {
      let chapter = books.getChapter(chapterId);
      if (!chapter) return;
      const provider = getProvider();

      // Stage 1: Automatically break chapter into scenes + decide audioMode & needsImage
      if (chapter.scenes.length === 0 || opts.force) {
        if (!provider.chunkScene) {
          throw new Error("Provider does not support chapter scene analysis.");
        }
        books.setChapterProgress(
          chapterId,
          "analyzing",
          chapter.kind === "scene"
            ? "Analyzing scene tone, audio mode, and visual cue..."
            : "Breaking chapter into scenes and deciding audio & visuals...",
        );
        const maxEstimate = estimateMaxBoundCosts({
          sceneTextLength: chapter.rawText.length,
          maxSeconds: 240,
        });
        const seriesCtx = books.getSeriesContextForBook(chapter.bookId);
        const bookBundle = books.getBookWithChapters(chapter.bookId);
        const priorBookChapters = (bookBundle?.chapters ?? [])
          .filter((ch) => ch.position < chapter!.position)
          .map((ch) => {
            const lastSc = ch.scenes.at(-1);
            const fallbackSummary =
              ch.storySummary ||
              (ch.scenes.length > 0
                ? ch.scenes
                    .map((s) => `${s.title} (${s.shiftReason || s.musicalBrief?.mood || ""})`)
                    .join(" -> ")
                : ch.rawText.slice(0, 320));
            const fallbackEnding =
              ch.endingTone ||
              lastSc?.musicalBrief?.authorTone ||
              lastSc?.musicalBrief?.mood ||
              "";
            return {
              chapterPosition: ch.position,
              title: ch.title,
              storySummary: fallbackSummary,
              endingTone: fallbackEnding,
              lastSceneTitle: lastSc?.title,
              lastSceneAudioMode: lastSc?.audioMode,
              lastSceneMood: lastSc?.musicalBrief?.mood,
              lastSceneKey: lastSc?.musicalBrief?.musicalKey,
              lastSceneTempo: lastSc?.musicalBrief?.tempoBpm,
              lastSceneInstrumentation: lastSc?.musicalBrief?.instrumentation,
              lastSceneExitBridge: lastSc?.musicalBrief?.exitBridge,
            };
          });

        const priorChapters = [...seriesCtx.priorBookDigests, ...priorBookChapters];

        const analysis = await provider.chunkScene({
          sceneText: chapter.rawText,
          kind: chapter.kind,
          direction: chapter.direction,
          existingArtStyle: seriesCtx.effectiveArtStyle,
          existingMusicalPalette: seriesCtx.effectiveMusicalPalette,
          existingCharacters: seriesCtx.effectiveCharacters,
          priorChapters,
          minSeconds: 45,
          maxSeconds: 240,
          readingWpm: chapter.readingWpm,
          vocalMode: "instrumental",
        });
        const resolvedArtStyle = analysis.artStyle || seriesCtx.effectiveArtStyle;
        const resolvedMusicalPalette = analysis.musicalPalette || seriesCtx.effectiveMusicalPalette;
        if (
          (!chapter.artStyle && resolvedArtStyle) ||
          (!chapter.musicalPalette && resolvedMusicalPalette)
        ) {
          books.updateBook(chapter.bookId, {
            ...(!chapter.artStyle && resolvedArtStyle ? { artStyle: resolvedArtStyle } : {}),
            ...(!chapter.musicalPalette && resolvedMusicalPalette
              ? { musicalPalette: resolvedMusicalPalette }
              : {}),
          });
        }
        if (
          seriesCtx.series &&
          ((!seriesCtx.series.artStyle && resolvedArtStyle) ||
            (!seriesCtx.series.musicalPalette && resolvedMusicalPalette))
        ) {
          books.updateSeries(seriesCtx.series.id, {
            ...(!seriesCtx.series.artStyle && resolvedArtStyle ? { artStyle: resolvedArtStyle } : {}),
            ...(!seriesCtx.series.musicalPalette && resolvedMusicalPalette
              ? { musicalPalette: resolvedMusicalPalette }
              : {}),
          });
        }
        if (analysis.chapterSummary || analysis.endingTone) {
          books.updateChapterNarrativeContext(chapterId, {
            storySummary: analysis.chapterSummary,
            endingTone: analysis.endingTone,
          });
        }
        if (analysis.newCharacters && analysis.newCharacters.length > 0) {
          // Preserve canonical visual profiles from earlier books in the series if matched by name/alias
          const syncedDrafts = analysis.newCharacters.map((draft) => {
            const lower = draft.name.trim().toLowerCase();
            const seriesChar = seriesCtx.effectiveCharacters.find(
              (c) =>
                c.name.toLowerCase() === lower ||
                c.aliases.some((a) => a.toLowerCase() === lower),
            );
            return seriesChar && seriesChar.visualProfile.length >= 20
              ? {
                  name: seriesChar.name,
                  aliases: Array.from(new Set([...seriesChar.aliases, ...(draft.aliases ?? [])])),
                  visualProfile: seriesChar.visualProfile,
                }
              : draft;
          });
          books.upsertBookCharacters(chapter.bookId, syncedDrafts);
        }
        store.recordCostEvent({
          sceneId: chapterId,
          sceneTitle: `${chapter.bookTitle} · ${chapter.title}`,
          operation: "analyze",
          model: ANALYSIS_MODEL,
          interactionId: analysis.interactionId,
          usage: analysis.usage,
          estimatedCostUsd: maxEstimate.previewMaxUsd,
          costUsd: analysis.costUsd,
          pricingNote: `$3.00/1M in, $0.15/1M cached, $15.00/1M out+thought (chapter director: ${analysis.segments.length} scenes)`,
        });
        const replaced = books.replaceChapterScenes(chapterId, analysis.segments);
        await Promise.all([
          ...replaced.removedAudioFilenames.map((f) =>
            unlinkSafe(path.join(config.audioDir, path.basename(f))),
          ),
          ...replaced.removedImageFilenames.map((f) =>
            unlinkSafe(path.join(config.imageDir, path.basename(f))),
          ),
        ]);
        chapter = books.getChapter(chapterId);
        if (!chapter) return;

        // Record chronological character states extracted across every scene in this chapter
        for (const sc of chapter.scenes) {
          for (const st of sc.characterStates) {
            let matched = chapter.characters.find(
              (ch) =>
                ch.name.toLowerCase() === st.name.toLowerCase() ||
                ch.aliases.some((a) => a.toLowerCase() === st.name.toLowerCase()),
            );
            if (!matched) {
              const fromSeries = seriesCtx.effectiveCharacters.find(
                (ch) =>
                  ch.name.toLowerCase() === st.name.toLowerCase() ||
                  ch.aliases.some((a) => a.toLowerCase() === st.name.toLowerCase()),
              );
              if (fromSeries) {
                const synced = books.upsertBookCharacters(chapter.bookId, [
                  {
                    name: fromSeries.name,
                    aliases: fromSeries.aliases,
                    visualProfile: fromSeries.visualProfile,
                  },
                ]);
                matched = synced.find(
                  (c) => c.name.toLowerCase() === fromSeries.name.toLowerCase(),
                );
                if (matched) chapter.characters = synced;
              }
            }
            if (matched) {
              books.upsertCharacterTimelineState({
                characterId: matched.id,
                chapterId,
                chapterPosition: chapter.position,
                scenePosition: sc.position,
                stateLabel: st.stateLabel || sc.title,
                appearanceDelta: st.appearanceDelta,
              });
            }
          }
        }
        chapter = books.getChapter(chapterId);
        if (!chapter) return;
      }

      // Stage 2: Produce chapter audio sequentially in scene order (so each scene inherits the prior scene's actual Lyria songPlan & harmonic handoff) alongside sequential end-of-scene images (so portrait references chain cleanly!)
      const totalScenes = chapter.scenes.length;
      books.setChapterProgress(
        chapterId,
        "producing",
        `Producing 0 of ${totalScenes} scenes...`,
      );

      let completedAudio = 0;
      let failures = 0;

      const audioPipeline = (async () => {
        for (const sc of chapter!.scenes) {
          const r = await produceChapterSceneAssets(chapterId, sc.id, {
            audio: true,
            image: false,
            force: opts.force,
          });
          completedAudio += 1;
          books.setChapterProgress(
            chapterId,
            "producing",
            `Producing ${completedAudio} of ${totalScenes} scenes...`,
          );
          if (!r.audioOk) failures += 1;
        }
      })();

      const imagePipeline = (async () => {
        for (const sc of chapter!.scenes) {
          const r = await produceChapterSceneAssets(chapterId, sc.id, {
            audio: false,
            image: true,
            force: opts.force,
          });
          if (!r.imageOk) failures += 1;
        }
      })();

      await Promise.all([audioPipeline, imagePipeline]);

      const finalChapter = books.getChapter(chapterId);
      if (!finalChapter) return;
      const audioReady = finalChapter.scenes.filter((s) => s.audioStatus === "ready").length;
      const imgReady = finalChapter.scenes.filter((s) => s.imageStatus === "ready").length;
      const silentCount = finalChapter.scenes.filter((s) => s.audioMode === "silence").length;
      const summaryParts = [
        `${finalChapter.scenes.length} ${finalChapter.scenes.length === 1 ? "scene" : "scenes"}`,
        `${audioReady} audio`,
        ...(silentCount > 0 ? [`${silentCount} silent`] : []),
        `${imgReady} ${imgReady === 1 ? "image" : "images"}`,
      ];

      if (failures > 0 && audioReady === 0 && imgReady === 0 && silentCount === 0) {
        books.setChapterProgress(
          chapterId,
          "failed",
          "Production failed",
          "One or more scene generation calls failed.",
        );
      } else {
        books.setChapterProgress(chapterId, "ready", summaryParts.join(" · "), null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chapter production failed.";
      books.setChapterProgress(chapterId, "failed", "Production failed", message);
    }
  };

  const enqueueChapterProduction = (
    chapterId: string,
    opts: { force?: boolean } = {},
  ): "started" | "not_found" | "conflict" => {
    const lock = books.tryBeginChapterProduction(chapterId);
    if (lock !== "started") return lock;
    trackJob(runChapterProductionWork(chapterId, opts));
    return "started";
  };

  app.get("/api/series", (c) => {
    return c.json({ series: books.listSeries() });
  });

  app.post("/api/series", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      author?: string;
      synopsis?: string;
      artStyle?: string;
      musicalPalette?: string;
      category?: "promoted" | "test";
    };
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      return c.json({ error: "Series title is required." }, 400);
    }
    const created = books.createSeries({
      title,
      author: typeof body.author === "string" ? body.author : "",
      synopsis: typeof body.synopsis === "string" ? body.synopsis : "",
      artStyle: typeof body.artStyle === "string" ? body.artStyle : "",
      musicalPalette: typeof body.musicalPalette === "string" ? body.musicalPalette : "",
      category: body.category === "test" ? "test" : "promoted",
    });
    return c.json({ series: created }, 201);
  });

  app.get("/api/series/:seriesId", (c) => {
    const found = books.getSeries(c.req.param("seriesId"));
    if (!found) return c.json({ error: "Series not found." }, 404);
    return c.json({ series: found });
  });

  app.patch("/api/series/:seriesId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      author?: string;
      synopsis?: string;
      artStyle?: string;
      musicalPalette?: string;
      category?: "promoted" | "test";
    };
    const updated = books.updateSeries(c.req.param("seriesId"), body);
    if (!updated) return c.json({ error: "Series not found." }, 404);
    return c.json({ series: updated });
  });

  app.post("/api/series/:seriesId/reset-context", async (c) => {
    const seriesId = c.req.param("seriesId");
    const body = (await c.req.json().catch(() => ({}))) as { includeBooks?: boolean };
    const existing = books.getSeries(seriesId);
    if (!existing) return c.json({ error: "Series not found." }, 404);
    if (
      body.includeBooks &&
      existing.books.some((b) =>
        b.chapters.some((ch) => ch.status === "analyzing" || ch.status === "producing"),
      )
    ) {
      return c.json(
        { error: "Wait for active chapter production in this series to finish before resetting." },
        409,
      );
    }
    const reset = books.resetSeriesContext(seriesId, { includeBooks: Boolean(body.includeBooks) });
    return c.json({ series: reset });
  });

  app.delete("/api/series/:seriesId", (c) => {
    const deleted = books.deleteSeries(c.req.param("seriesId"));
    if (!deleted) return c.json({ error: "Series not found." }, 404);
    return c.json({ deleted: true });
  });

  app.get("/api/books", (c) => {
    return c.json({ books: books.listBooks() });
  });

  app.post("/api/books", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      author?: string;
      synopsis?: string;
      category?: "promoted" | "test";
      seriesId?: string | null;
      seriesPosition?: number | null;
      readingWpm?: number;
    };
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      return c.json({ error: "Book title is required." }, 400);
    }
    const seriesId =
      typeof body.seriesId === "string" && body.seriesId.trim() ? body.seriesId.trim() : null;
    if (seriesId && !books.getSeries(seriesId)) {
      return c.json({ error: "Series not found." }, 400);
    }
    const book = books.createBook({
      title,
      author: typeof body.author === "string" ? body.author : "",
      synopsis: typeof body.synopsis === "string" ? body.synopsis : "",
      category: body.category === "test" ? "test" : "promoted",
      seriesId,
      seriesPosition:
        typeof body.seriesPosition === "number" ? body.seriesPosition : undefined,
      readingWpm: typeof body.readingWpm === "number" ? body.readingWpm : undefined,
    });
    return c.json({ book }, 201);
  });

  app.post("/api/books/import-reference", async (c) => {
    if (!getFlagsState().flags.referenceStory) {
      return c.json({ error: "Reference story importer is disabled." }, 404);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      slug?: string;
      autoProduce?: boolean;
      readingWpm?: number;
    };
    const slug = typeof body.slug === "string" ? body.slug : "cold-relay-ch-1";
    const ref = REFERENCE_STORY_CHAPTERS.find((ch) => ch.slug === slug);
    if (!ref) {
      return c.json({ error: "Reference chapter not found." }, 404);
    }

    let book = books.findBookByTitle(ref.series);
    if (!book) {
      book = books.createBook({
        title: ref.series,
        author: "JawandS",
        synopsis: ref.synopsis,
        readingWpm: typeof body.readingWpm === "number" ? body.readingWpm : undefined,
      });
    } else if (typeof body.readingWpm === "number") {
      book = books.updateBook(book.id, { readingWpm: body.readingWpm }) ?? book;
    }

    const seriesPrefix = new RegExp(`^${ref.series.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*`, "i");
    const cleanTitle = ref.title.replace(seriesPrefix, "");
    const chapter = books.createChapter(book.id, {
      title: cleanTitle,
      text: ref.sceneText,
      kind: "chapter",
    });
    if (!chapter) {
      return c.json({ error: "Failed to create chapter." }, 500);
    }

    const autoProduce = body.autoProduce !== false;
    if (autoProduce) {
      enqueueChapterProduction(chapter.id);
    }
    return c.json(
      { book: books.getBook(book.id), chapter: books.getChapter(chapter.id) },
      autoProduce ? 202 : 201,
    );
  });

  app.get("/api/books/:bookId", (c) => {
    const book = books.getBook(c.req.param("bookId"));
    if (!book) return c.json({ error: "Book not found." }, 404);
    return c.json({ book });
  });

  app.get("/api/books/:bookId/read", (c) => {
    const bundle = books.getBookWithChapters(c.req.param("bookId"));
    if (!bundle) return c.json({ error: "Book not found." }, 404);
    return c.json(bundle);
  });

  app.get("/api/comments", (c) => {
    const rawStatus = c.req.query("status");
    const status =
      rawStatus === "open" || rawStatus === "resolved" ? rawStatus : "all";
    const bookId = c.req.query("bookId")?.trim() || undefined;
    const chapterId = c.req.query("chapterId")?.trim() || undefined;
    const color = c.req.query("color")?.trim() || undefined;
    const allMatchingScope = books.listAllComments({ status: "all", bookId, chapterId, color });
    const comments =
      status === "all"
        ? allMatchingScope
        : allMatchingScope.filter((item) => (status === "open" ? !item.resolved : item.resolved));
    const openCount = allMatchingScope.filter((item) => !item.resolved).length;
    return c.json({
      comments,
      openCount,
      resolvedCount: allMatchingScope.length - openCount,
    });
  });

  app.get("/api/books/:bookId/comments", (c) => {
    const book = books.getBook(c.req.param("bookId"));
    if (!book) return c.json({ error: "Book not found." }, 404);
    const rawStatus = c.req.query("status");
    const status =
      rawStatus === "open" || rawStatus === "resolved" ? rawStatus : "all";
    const chapterId = c.req.query("chapterId")?.trim() || undefined;
    const color = c.req.query("color")?.trim() || undefined;
    const all = books.listBookComments(book.id, { status: "all", chapterId, color });
    const comments =
      status === "all"
        ? all
        : all.filter((item) => (status === "open" ? !item.resolved : item.resolved));
    const openCount = all.filter((item) => !item.resolved).length;
    return c.json({
      comments,
      openCount,
      resolvedCount: all.length - openCount,
    });
  });

  app.post("/api/books/:bookId/comments", async (c) => {
    const bookId = c.req.param("bookId");
    const book = books.getBook(bookId);
    if (!book) return c.json({ error: "Book not found." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      chapterId?: string;
      sceneId?: string | null;
      paragraphIndex?: number;
      startOffset?: number;
      endOffset?: number;
      quote?: string;
      body?: string;
      authorName?: string;
      color?: string | null;
    };
    const chapterId = typeof body.chapterId === "string" ? body.chapterId.trim() : "";
    const quote = typeof body.quote === "string" ? body.quote.trim() : "";
    const commentText = typeof body.body === "string" ? body.body.trim() : "";
    if (!chapterId) return c.json({ error: "chapterId is required." }, 400);
    if (!quote) return c.json({ error: "Highlighted quote is required." }, 400);
    if (!commentText) return c.json({ error: "Comment text is required." }, 400);

    let normalizedColor: string | null = null;
    if (body.color !== undefined) {
      const parsed = normalizeCommentColor(body.color);
      if (parsed === undefined) {
        return c.json(
          {
            error: `Invalid highlight color. Use a hex value (#RRGGBB) or preset: ${COMMENT_COLOR_PRESETS.join(", ")}.`,
          },
          400,
        );
      }
      normalizedColor = parsed;
    }

    const created = books.createBookComment(bookId, {
      chapterId,
      sceneId: typeof body.sceneId === "string" && body.sceneId.trim() ? body.sceneId.trim() : null,
      paragraphIndex: typeof body.paragraphIndex === "number" ? body.paragraphIndex : 0,
      startOffset: typeof body.startOffset === "number" ? body.startOffset : 0,
      endOffset: typeof body.endOffset === "number" ? body.endOffset : quote.length,
      quote,
      body: commentText,
      authorName: typeof body.authorName === "string" ? body.authorName : undefined,
      color: normalizedColor,
    });
    if (!created) return c.json({ error: "Chapter not found in this book." }, 404);
    return c.json({ comment: created }, 201);
  });

  app.patch("/api/book-comments/:commentId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      body?: string;
      resolved?: boolean;
      color?: string | null;
    };
    let colorPatch: string | null | undefined;
    if (body.color !== undefined) {
      const parsed = normalizeCommentColor(body.color);
      if (parsed === undefined) {
        return c.json(
          {
            error: `Invalid highlight color. Use a hex value (#RRGGBB) or preset: ${COMMENT_COLOR_PRESETS.join(", ")}.`,
          },
          400,
        );
      }
      colorPatch = parsed;
    }
    const updated = books.updateBookComment(c.req.param("commentId"), {
      ...(typeof body.body === "string" ? { body: body.body } : {}),
      ...(typeof body.resolved === "boolean" ? { resolved: body.resolved } : {}),
      ...(colorPatch !== undefined ? { color: colorPatch } : {}),
    });
    if (!updated) return c.json({ error: "Comment not found." }, 404);
    return c.json({ comment: updated });
  });

  app.delete("/api/book-comments/:commentId", (c) => {
    const ok = books.deleteBookComment(c.req.param("commentId"));
    if (!ok) return c.json({ error: "Comment not found." }, 404);
    return c.json({ deleted: true });
  });

  app.post("/api/book-comments/:commentId/replies", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      body?: string;
      authorName?: string;
    };
    const replyText = typeof body.body === "string" ? body.body.trim() : "";
    if (!replyText) return c.json({ error: "Reply text is required." }, 400);
    const created = books.createBookCommentReply(c.req.param("commentId"), {
      body: replyText,
      authorName: typeof body.authorName === "string" ? body.authorName : undefined,
    });
    if (!created) return c.json({ error: "Comment not found." }, 404);
    return c.json(created, 201);
  });

  app.delete("/api/book-comment-replies/:replyId", (c) => {
    const ok = books.deleteBookCommentReply(c.req.param("replyId"));
    if (!ok) return c.json({ error: "Reply not found." }, 404);
    return c.json({ deleted: true });
  });

  app.post("/api/books/:bookId/reset-context", async (c) => {
    const bookId = c.req.param("bookId");
    const body = (await c.req.json().catch(() => ({}))) as { reproduce?: boolean };
    const existing = books.getBook(bookId);
    if (!existing) return c.json({ error: "Book not found." }, 404);
    if (existing.chapters.some((ch) => ch.status === "analyzing" || ch.status === "producing")) {
      return c.json({ error: "Wait for active chapter production to finish before resetting context." }, 409);
    }

    const resetBook = books.resetBookContext(bookId);
    if (!resetBook) return c.json({ error: "Book not found." }, 404);

    if (body.reproduce && resetBook.chapters.length > 0) {
      const chapterIds = resetBook.chapters.map((ch) => ch.id);
      const job = (async () => {
        for (const chId of chapterIds) {
          const lock = books.tryBeginChapterProduction(chId);
          if (lock === "started") {
            await runChapterProductionWork(chId, { force: true });
          }
        }
      })();
      trackJob(job);
      return c.json({ book: books.getBook(bookId), reproducing: chapterIds.length }, 202);
    }

    return c.json({ book: resetBook, reproducing: 0 });
  });

  app.patch("/api/books/:bookId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      author?: string;
      synopsis?: string;
      artStyle?: string;
      musicalPalette?: string;
      category?: "promoted" | "test";
      seriesId?: string | null;
      seriesPosition?: number | null;
      readingWpm?: number;
    };
    if (typeof body.seriesId === "string" && body.seriesId.trim() && !books.getSeries(body.seriesId.trim())) {
      return c.json({ error: "Series not found." }, 400);
    }
    const book = books.updateBook(c.req.param("bookId"), body);
    if (!book) return c.json({ error: "Book not found." }, 404);
    return c.json({ book });
  });

  app.get("/api/books/:bookId/characters", (c) => {
    const book = books.getBook(c.req.param("bookId"));
    if (!book) return c.json({ error: "Book not found." }, 404);
    return c.json({ artStyle: book.artStyle, characters: book.characters });
  });

  app.post("/api/books/:bookId/characters", async (c) => {
    const bookId = c.req.param("bookId");
    const book = books.getBook(bookId);
    if (!book) return c.json({ error: "Book not found." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      aliases?: string[];
      visualProfile?: string;
    };
    if (!body.name?.trim() || !body.visualProfile?.trim()) {
      return c.json({ error: "Character name and visualProfile are required." }, 400);
    }
    const characters = books.upsertBookCharacters(bookId, [
      {
        name: body.name.trim(),
        aliases: Array.isArray(body.aliases) ? body.aliases : [],
        visualProfile: body.visualProfile.trim(),
      },
    ]);
    return c.json({ characters }, 201);
  });

  app.patch("/api/book-characters/:characterId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      aliases?: string[];
      visualProfile?: string;
    };
    const character = books.updateBookCharacter(c.req.param("characterId"), body);
    if (!character) return c.json({ error: "Character not found." }, 404);
    return c.json({ character });
  });

  app.delete("/api/book-characters/:characterId", (c) => {
    const ok = books.deleteBookCharacter(c.req.param("characterId"));
    if (!ok) return c.json({ error: "Character not found." }, 404);
    return c.json({ deleted: true });
  });

  app.delete("/api/books/:bookId", async (c) => {
    const res = books.deleteBook(c.req.param("bookId"));
    if (!res.deleted) return c.json({ error: "Book not found." }, 404);
    await Promise.all([
      ...res.audioFilenames.map((f) => unlinkSafe(path.join(config.audioDir, path.basename(f)))),
      ...res.imageFilenames.map((f) => unlinkSafe(path.join(config.imageDir, path.basename(f)))),
    ]);
    return c.json({ deleted: true });
  });

  app.post("/api/books/:bookId/chapters", async (c) => {
    const bookId = c.req.param("bookId");
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      text?: string;
      kind?: ChapterKind;
      direction?: string;
      autoProduce?: boolean;
    };
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      return c.json({ error: "Chapter or scene text is required." }, 400);
    }

    const chapter = books.createChapter(bookId, {
      title: typeof body.title === "string" ? body.title : undefined,
      text,
      kind: body.kind === "scene" ? "scene" : "chapter",
      direction: typeof body.direction === "string" ? body.direction : "",
    });
    if (!chapter) return c.json({ error: "Book not found." }, 404);

    const autoProduce = body.autoProduce !== false;
    if (autoProduce) {
      enqueueChapterProduction(chapter.id);
    }
    return c.json({ chapter: books.getChapter(chapter.id) }, autoProduce ? 202 : 201);
  });

  app.get("/api/chapters/:chapterId", (c) => {
    const chapter = books.getChapter(c.req.param("chapterId"));
    if (!chapter) return c.json({ error: "Chapter not found." }, 404);
    return c.json({ chapter });
  });

  app.patch("/api/chapters/:chapterId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      rawText?: string;
      direction?: string;
    };
    const chapter = books.updateChapter(c.req.param("chapterId"), body);
    if (!chapter) return c.json({ error: "Chapter not found." }, 404);
    return c.json({ chapter });
  });

  app.delete("/api/chapters/:chapterId", async (c) => {
    const res = books.deleteChapter(c.req.param("chapterId"));
    if (!res.deleted) return c.json({ error: "Chapter not found." }, 404);
    await Promise.all([
      ...res.audioFilenames.map((f) => unlinkSafe(path.join(config.audioDir, path.basename(f)))),
      ...res.imageFilenames.map((f) => unlinkSafe(path.join(config.imageDir, path.basename(f)))),
    ]);
    return c.json({ deleted: true });
  });

  app.post("/api/chapters/:chapterId/produce", async (c) => {
    const chapterId = c.req.param("chapterId");
    const body = (await c.req.json().catch(() => ({}))) as { force?: boolean };
    const status = enqueueChapterProduction(chapterId, { force: Boolean(body.force) });
    if (status === "not_found") return c.json({ error: "Chapter not found." }, 404);
    if (status === "conflict") {
      return c.json({ error: "Chapter production is already in progress." }, 409);
    }
    return c.json({ chapter: books.getChapter(chapterId) }, 202);
  });

  app.post("/api/chapters/:chapterId/scenes", async (c) => {
    const chapterId = c.req.param("chapterId");
    const chapter = books.getChapter(chapterId);
    if (!chapter) return c.json({ error: "Chapter not found." }, 404);

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      text?: string;
      direction?: string;
      autoProduce?: boolean;
    };
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return c.json({ error: "Scene text is required." }, 400);

    const autoProduce = body.autoProduce !== false;
    const job = (async () => {
      try {
        const provider = getProvider();
        if (!provider.chunkScene) throw new Error("Provider does not support scene analysis.");
        books.setChapterProgress(chapterId, "analyzing", "Analyzing new scene...");
        const maxEstimate = estimateMaxBoundCosts({ sceneTextLength: text.length, maxSeconds: 240 });
        const analysis = await provider.chunkScene({
          sceneText: text,
          kind: "scene",
          direction: body.direction ?? chapter.direction,
          minSeconds: 45,
          maxSeconds: 240,
          readingWpm: chapter.readingWpm,
          vocalMode: "instrumental",
        });
        store.recordCostEvent({
          sceneId: chapterId,
          sceneTitle: `${chapter.bookTitle} · ${chapter.title}`,
          operation: "analyze",
          model: ANALYSIS_MODEL,
          interactionId: analysis.interactionId,
          usage: analysis.usage,
          estimatedCostUsd: maxEstimate.previewMaxUsd,
          costUsd: analysis.costUsd,
          pricingNote: `$3.00/1M in, $0.15/1M cached, $15.00/1M out+thought (append scene)`,
        });
        const draft = analysis.segments[0];
        if (body.title?.trim()) draft.title = body.title.trim();
        const appended = books.appendChapterScene(chapterId, draft);
        if (appended && autoProduce) {
          books.setChapterProgress(chapterId, "producing", `Producing ${appended.title}...`);
          await produceChapterSceneAssets(chapterId, appended.id, { audio: true, image: true });
        }
        const finalCh = books.getChapter(chapterId);
        if (finalCh) {
          const audioReady = finalCh.scenes.filter((s) => s.audioStatus === "ready").length;
          const imgReady = finalCh.scenes.filter((s) => s.imageStatus === "ready").length;
          books.setChapterProgress(
            chapterId,
            "ready",
            `${finalCh.scenes.length} scenes · ${audioReady} audio · ${imgReady} images`,
          );
        }
      } catch (err) {
        books.setChapterProgress(
          chapterId,
          "failed",
          "Failed to add scene",
          err instanceof Error ? err.message : "Scene append failed.",
        );
      }
    })();

    trackJob(job);
    return c.json({ chapter: books.getChapter(chapterId) }, 202);
  });

  app.patch("/api/chapter-scenes/:sceneId", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      excerpt?: string;
      audioMode?: AudioMode;
      audioRationale?: string;
      needsImage?: boolean;
      imageRationale?: string;
      visualCue?: string;
      musicalBrief?: MusicalBrief | null;
      activeTakeId?: string | null;
      activeImageId?: string | null;
    };
    const scene = books.updateChapterScene(c.req.param("sceneId"), body);
    if (!scene) return c.json({ error: "Scene not found." }, 404);
    return c.json({ scene, chapter: books.getChapter(scene.chapterId) });
  });

  app.post("/api/chapter-scenes/:sceneId/produce", async (c) => {
    const sceneId = c.req.param("sceneId");
    const scene = books.getChapterScene(sceneId);
    if (!scene) return c.json({ error: "Scene not found." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      audio?: boolean;
      image?: boolean;
    };
    const wantAudio = body.audio !== undefined ? Boolean(body.audio) : true;
    const wantImage = body.image !== undefined ? Boolean(body.image) : true;
    trackJob(
      produceChapterSceneAssets(scene.chapterId, sceneId, {
        audio: wantAudio,
        image: wantImage,
        force: true,
      }).then(() => undefined),
    );
    return c.json({ scene: books.getChapterScene(sceneId) }, 202);
  });

  app.get("/api/chapter-scenes/:sceneId/audio/:takeId", (c) => {
    const take = books.getAudioTake(c.req.param("takeId"));
    if (!take || take.chapterSceneId !== c.req.param("sceneId")) {
      return c.json({ error: "Audio take not found." }, 404);
    }
    const filePath = path.join(config.audioDir, path.basename(take.audioFilename));
    if (!existsSync(filePath)) return c.json({ error: "Audio file not found." }, 404);
    const scene = books.getChapterScene(take.chapterSceneId);
    const downloadName =
      c.req.query("download") === "1"
        ? safeDownloadFilename(scene?.title ?? "resonare-scene", take.version)
        : null;
    return streamAudioResponse(
      c,
      filePath,
      take.mimeType,
      downloadName,
      "private, max-age=31536000, immutable",
    );
  });

  app.get("/api/chapter-scenes/:sceneId/image/:imageId", (c) => {
    const img = books.getImageTake(c.req.param("imageId"));
    if (!img || img.chapterSceneId !== c.req.param("sceneId")) {
      return c.json({ error: "Image take not found." }, 404);
    }
    const filePath = path.join(config.imageDir, path.basename(img.filename));
    if (!existsSync(filePath)) return c.json({ error: "Image file not found." }, 404);
    const fileSize = statSync(filePath).size;
    const headers = new Headers({
      "Content-Type": img.mimeType || "image/png",
      "Content-Length": String(fileSize),
      "Cache-Control": "private, max-age=31536000, immutable",
    });
    if (c.req.query("download") === "1") {
      const scene = books.getChapterScene(img.chapterSceneId);
      const downloadName = safeImageDownloadFilename(
        scene?.title ?? "resonare-scene",
        img.mimeType,
        img.version,
      );
      headers.set("Content-Disposition", `attachment; filename="${downloadName}"`);
    }
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  // Encrypted frontend API key management (authenticated)
  app.get("/api/settings/api-key", (c) => {
    const resolved = resolveApiKey();
    return c.json({
      configured: Boolean(resolved.key),
      source: resolved.source,
      maskedKey: resolved.key ? maskApiKey(resolved.key) : null,
    });
  });

  app.put("/api/settings/api-key", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { apiKey?: unknown };
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!apiKey) {
      return c.json({ error: "API key is required." }, 400);
    }
    store.setSetting("gemini_api_key_enc", encryptSecret(apiKey, config.encryptionSeed));
    if (!options.provider) {
      lazyProvider = null;
    }
    return c.json({
      configured: true,
      source: "custom",
      maskedKey: maskApiKey(apiKey),
    });
  });

  app.delete("/api/settings/api-key", (c) => {
    store.deleteSetting("gemini_api_key_enc");
    if (!options.provider) {
      lazyProvider = null;
    }
    const resolved = resolveApiKey();
    return c.json({
      configured: Boolean(resolved.key),
      source: resolved.source,
      maskedKey: resolved.key ? maskApiKey(resolved.key) : null,
    });
  });

  // Auth
  app.get("/api/auth/status", (c) => {
    return c.json({
      authRequired: Boolean(config.appPassword),
      authenticated: isAuthenticated(c, config.appPassword),
    });
  });

  app.post("/api/auth/login", async (c) => {
    if (!config.appPassword) {
      return c.json({ authRequired: false, authenticated: true });
    }
    const body = (await c.req.json().catch(() => ({}))) as { password?: unknown };
    const password = typeof body.password === "string" ? body.password : "";
    if (!verifyPassword(password, config.appPassword)) {
      return c.json({ error: "Invalid password." }, 401);
    }
    setSessionCookie(c, config.appPassword);
    return c.json({ authRequired: true, authenticated: true });
  });

  app.post("/api/auth/logout", (c) => {
    clearSessionCookie(c);
    return c.json({ authRequired: Boolean(config.appPassword), authenticated: !config.appPassword });
  });

  // Cost Ledger (JSON or CSV)
  app.get("/api/costs", (c) => {
    const rawLimit = Number(c.req.query("limit") ?? 200);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 200;
    const summary = store.getCostSummary(limit);
    if (c.req.query("format") === "csv") {
      const csv = formatCostsCsv(summary.events);
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="resonare-costs.csv"',
        },
      });
    }
    return c.json(summary);
  });

  // Scenes CRUD
  app.get("/api/scenes", (c) => {
    return c.json({ scenes: store.listScenes() });
  });

  app.post("/api/scenes", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      targetSeconds?: number;
      vocalMode?: VocalMode;
      audioMode?: AudioMode;
      musicalBrief?: MusicalBrief | null;
    };

    const sceneText = typeof body.sceneText === "string" ? body.sceneText.trim() : "";
    if (!sceneText) {
      return c.json({ error: "Scene text is required." }, 400);
    }

    const minSeconds =
      typeof body.minSeconds === "number"
        ? body.minSeconds
        : typeof body.targetSeconds === "number"
          ? Math.max(45, body.targetSeconds - 30)
          : undefined;
    const maxSeconds =
      typeof body.maxSeconds === "number"
        ? body.maxSeconds
        : typeof body.targetSeconds === "number"
          ? body.targetSeconds
          : undefined;

    const scene = store.createScene({
      title: typeof body.title === "string" ? body.title : undefined,
      sceneText,
      direction: typeof body.direction === "string" ? body.direction : "",
      minSeconds,
      maxSeconds,
      readingWpm: typeof body.readingWpm === "number" ? body.readingWpm : undefined,
      vocalMode: body.vocalMode,
      audioMode: body.audioMode,
      musicalBrief: body.musicalBrief ?? null,
    });

    return c.json({ scene }, 201);
  });

  app.get("/api/scenes/:id", (c) => {
    const scene = store.getScene(c.req.param("id"));
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }
    return c.json({ scene });
  });

  app.patch("/api/scenes/:id", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
      audioMode?: AudioMode;
      musicalBrief?: MusicalBrief | null;
      activeTakeId?: string | null;
      activeImageId?: string | null;
    };

    if (body.sceneText !== undefined && typeof body.sceneText === "string" && !body.sceneText.trim()) {
      return c.json({ error: "Scene text cannot be empty." }, 400);
    }

    const updated = store.updateScene(id, {
      title: body.title,
      sceneText: body.sceneText,
      direction: body.direction,
      minSeconds: body.minSeconds,
      maxSeconds: body.maxSeconds,
      readingWpm: body.readingWpm,
      vocalMode: body.vocalMode,
      audioMode: body.audioMode,
      musicalBrief: body.musicalBrief,
      activeTakeId: body.activeTakeId,
      activeImageId: body.activeImageId,
    });

    if (!updated) {
      return c.json({ error: "Scene not found." }, 404);
    }
    return c.json({ scene: updated });
  });

  app.delete("/api/scenes/:id", async (c) => {
    const id = c.req.param("id");
    const result = store.deleteScene(id);
    if (!result.deleted) {
      return c.json({ error: "Scene not found." }, 404);
    }
    const cleanups = [
      ...result.audioFilenames.map((filename) =>
        unlinkSafe(path.join(config.audioDir, path.basename(filename))),
      ),
      ...result.imageFilenames.map((filename) =>
        unlinkSafe(path.join(config.imageDir, path.basename(filename))),
      ),
    ];
    await Promise.all(cleanups);
    return c.json({ deleted: true });
  });

  // Scene Artwork Generation (gemini-nano-banana-2.1, versioned takes, tracked in cost_events)
  app.post("/api/scenes/:id/image", async (c) => {
    const id = c.req.param("id");
    let scene = store.getScene(id);
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
    };

    if (
      body.sceneText !== undefined ||
      body.direction !== undefined ||
      body.minSeconds !== undefined ||
      body.maxSeconds !== undefined ||
      body.readingWpm !== undefined ||
      body.vocalMode !== undefined ||
      body.title !== undefined
    ) {
      if (body.sceneText !== undefined && !body.sceneText.trim()) {
        return c.json({ error: "Scene text cannot be empty." }, 400);
      }
      scene = store.updateScene(id, body) ?? scene;
    }

    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: scene.sceneText.length,
      maxSeconds: scene.maxSeconds,
    });

    try {
      const provider = getProvider();
      const prompt = buildSceneImagePrompt(scene);
      const result = await provider.generateImage({ prompt });

      const ext =
        result.mimeType.includes("jpeg") || result.mimeType.includes("jpg") ? "jpg" : "png";
      const imageId = store.allocateImageId();
      const filename = `${id}-${imageId}.${ext}`;
      const imagePath = path.join(config.imageDir, filename);
      await writeFile(imagePath, result.imageBuffer);

      const costEvent = store.recordCostEvent({
        sceneId: id,
        sceneTitle: scene.title,
        takeId: imageId,
        operation: "image",
        model: IMAGE_MODEL,
        interactionId: result.interactionId,
        usage: result.usage,
        estimatedCostUsd: maxEstimate.imageMaxUsd,
        costUsd: result.costUsd,
        pricingNote: "$0.0336/1K image ($30/1M image tokens) + $1.50/1M in, $7.50/1M text+thought",
      });

      const added = store.addSceneImageTake(id, {
        imageId,
        interactionId: result.interactionId,
        prompt,
        filename,
        mimeType: result.mimeType,
        byteSize: result.imageBuffer.byteLength,
        estimatedCostUsd: maxEstimate.imageMaxUsd,
        costUsd: result.costUsd,
      });

      if (!added) {
        await unlinkSafe(imagePath);
        return c.json({ error: "Scene not found." }, 404);
      }

      return c.json({ scene: added.scene, image: added.image, costEvent });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image generation failed.";
      return c.json({ error: message }, 502);
    }
  });

  app.get("/api/scenes/:id/images/:imageId", (c) => {
    const id = c.req.param("id");
    const imageId = c.req.param("imageId");
    const image = store.getSceneImageTake(id, imageId);
    if (!image) {
      return c.json({ error: "Scene image not found." }, 404);
    }
    const filePath = path.join(config.imageDir, path.basename(image.filename));
    if (!existsSync(filePath)) {
      return c.json({ error: "Image file not found." }, 404);
    }
    const fileSize = statSync(filePath).size;
    const headers = new Headers({
      "Content-Type": image.mimeType || "image/png",
      "Content-Length": String(fileSize),
      "Cache-Control": "private, max-age=31536000, immutable",
    });
    if (c.req.query("download") === "1") {
      const scene = store.getScene(id);
      const downloadName = safeImageDownloadFilename(
        scene?.title ?? "resonare-scene",
        image.mimeType,
        image.version,
      );
      headers.set("Content-Disposition", `attachment; filename="${downloadName}"`);
    }
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  app.delete("/api/scenes/:id/images/:imageId", async (c) => {
    const id = c.req.param("id");
    const imageId = c.req.param("imageId");
    const result = store.deleteSceneImageTake(id, imageId);
    if (!result.deleted) {
      return c.json({ error: "Scene image not found." }, 404);
    }
    if (result.filename) {
      await unlinkSafe(path.join(config.imageDir, path.basename(result.filename)));
    }
    return c.json({ deleted: true, scene: result.scene });
  });

  app.get("/api/scenes/:id/image", (c) => {
    const id = c.req.param("id");
    const scene = store.getScene(id);
    if (!scene?.image) {
      return c.json({ error: "Scene image not found." }, 404);
    }
    const filePath = path.join(config.imageDir, path.basename(scene.image.filename));
    if (!existsSync(filePath)) {
      return c.json({ error: "Image file not found." }, 404);
    }
    const fileSize = statSync(filePath).size;
    const headers = new Headers({
      "Content-Type": scene.image.mimeType || "image/png",
      "Content-Length": String(fileSize),
      "Cache-Control": c.req.query("v")
        ? "private, max-age=31536000, immutable"
        : "private, no-cache",
    });
    if (c.req.query("download") === "1") {
      const downloadName = safeImageDownloadFilename(
        scene.title,
        scene.image.mimeType,
        scene.image.version,
      );
      headers.set("Content-Disposition", `attachment; filename="${downloadName}"`);
    }
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  app.delete("/api/scenes/:id/image", async (c) => {
    const id = c.req.param("id");
    const { scene, previousFilename } = store.clearSceneImage(id);
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }
    if (previousFilename) {
      await unlinkSafe(path.join(config.imageDir, path.basename(previousFilename)));
    }
    return c.json({ deleted: true, scene });
  });

  app.delete("/api/scenes/:id/takes/:takeId", async (c) => {
    const sceneId = c.req.param("id");
    const takeId = c.req.param("takeId");
    const result = store.deleteTake(sceneId, takeId);
    if (!result.deleted) {
      return c.json({ error: "Take not found." }, 404);
    }
    if (result.audioFilename) {
      await unlinkSafe(path.join(config.audioDir, path.basename(result.audioFilename)));
    }
    return c.json({ deleted: true, scene: store.getScene(sceneId) });
  });

  // Preview Direction (gemini-4-neon structured brief, zero music cost)
  app.post("/api/scenes/:id/analyze", async (c) => {
    const id = c.req.param("id");
    let scene = store.getScene(id);
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
    };

    if (
      body.sceneText !== undefined ||
      body.direction !== undefined ||
      body.minSeconds !== undefined ||
      body.maxSeconds !== undefined ||
      body.readingWpm !== undefined ||
      body.vocalMode !== undefined ||
      body.title !== undefined
    ) {
      if (body.sceneText !== undefined && !body.sceneText.trim()) {
        return c.json({ error: "Scene text cannot be empty." }, 400);
      }
      scene = store.updateScene(id, body) ?? scene;
    }

    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: scene.sceneText.length,
      maxSeconds: scene.maxSeconds,
    });

    try {
      const provider = getProvider();
      const result = await provider.analyzeScene({
        sceneText: scene.sceneText,
        direction: scene.direction,
        minSeconds: scene.minSeconds,
        maxSeconds: scene.maxSeconds,
        readingWpm: scene.readingWpm,
        vocalMode: scene.vocalMode,
        enableAudioDecision: true,
      });

      const costEvent = store.recordCostEvent({
        sceneId: id,
        sceneTitle: scene.title,
        operation: "analyze",
        model: ANALYSIS_MODEL,
        interactionId: result.interactionId,
        usage: result.usage,
        estimatedCostUsd: maxEstimate.previewMaxUsd,
        costUsd: result.costUsd,
        pricingNote: `$3.00/1M in, $0.15/1M cached, $15.00/1M out+thought (max bound ${formatDuration(scene.maxSeconds)})`,
      });

      const updated = store.updateScene(id, {
        musicalBrief: result.brief,
        ...(result.brief.recommendedAudioMode
          ? { audioMode: result.brief.recommendedAudioMode }
          : {}),
      });

      return c.json({ scene: updated, musicalBrief: result.brief, costEvent });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to analyze scene.";
      return c.json({ error: message }, 502);
    }
  });

  // Thematic Scene Chunking (promoted core feature)
  app.post("/api/scenes/:id/chunk", async (c) => {
    const id = c.req.param("id");
    let scene = store.getScene(id);
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
    };

    if (
      body.sceneText !== undefined ||
      body.direction !== undefined ||
      body.minSeconds !== undefined ||
      body.maxSeconds !== undefined ||
      body.readingWpm !== undefined ||
      body.vocalMode !== undefined ||
      body.title !== undefined
    ) {
      if (body.sceneText !== undefined && !body.sceneText.trim()) {
        return c.json({ error: "Scene text cannot be empty." }, 400);
      }
      scene = store.updateScene(id, body) ?? scene;
    }

    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: scene.sceneText.length,
      maxSeconds: scene.maxSeconds,
    });

    try {
      const provider = getProvider();
      if (!provider.chunkScene) {
        return c.json({ error: "Provider does not support thematic chunking." }, 501);
      }

      const result = await provider.chunkScene({
        sceneText: scene.sceneText,
        direction: scene.direction,
        minSeconds: scene.minSeconds,
        maxSeconds: scene.maxSeconds,
        readingWpm: scene.readingWpm,
        vocalMode: scene.vocalMode,
      });

      const costEvent = store.recordCostEvent({
        sceneId: id,
        sceneTitle: scene.title,
        operation: "analyze",
        model: ANALYSIS_MODEL,
        interactionId: result.interactionId,
        usage: result.usage,
        estimatedCostUsd: maxEstimate.previewMaxUsd,
        costUsd: result.costUsd,
        pricingNote: `$3.00/1M in, $0.15/1M cached, $15.00/1M out+thought (thematic chunking: ${result.segments.length} beats)`,
      });

      const replaced = store.replaceSceneSegments(id, result.segments);
      if (!replaced.scene) {
        return c.json({ error: "Scene not found." }, 404);
      }

      await Promise.all([
        ...replaced.removedAudioFilenames.map((f) =>
          unlinkSafe(path.join(config.audioDir, path.basename(f))),
        ),
        ...replaced.removedImageFilenames.map((f) =>
          unlinkSafe(path.join(config.imageDir, path.basename(f))),
        ),
      ]);

      return c.json({ scene: replaced.scene, costEvent });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to chunk scene.";
      return c.json({ error: message }, 502);
    }
  });

  app.delete("/api/scenes/:id/segments", async (c) => {
    const id = c.req.param("id");
    const cleared = store.clearSceneSegments(id);
    if (!cleared.scene) {
      return c.json({ error: "Scene not found." }, 404);
    }
    await Promise.all([
      ...cleared.removedAudioFilenames.map((f) =>
        unlinkSafe(path.join(config.audioDir, path.basename(f))),
      ),
      ...cleared.removedImageFilenames.map((f) =>
        unlinkSafe(path.join(config.imageDir, path.basename(f))),
      ),
    ]);
    return c.json({ deleted: true, scene: cleared.scene });
  });

  app.patch("/api/scenes/:id/segments/:segmentId", async (c) => {
    const id = c.req.param("id");
    const segmentId = c.req.param("segmentId");
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      audioMode?: AudioMode;
      audioRationale?: string;
      visualCue?: string;
      musicalBrief?: MusicalBrief | null;
      activeTakeId?: string | null;
      activeImageId?: string | null;
    };

    const updated = store.updateSegment(id, segmentId, body);
    if (!updated) {
      return c.json({ error: "Segment not found." }, 404);
    }
    return c.json({ scene: updated });
  });

  const enqueueSegmentAudioJob = (sceneId: string, segmentId: string): boolean => {
    const lock = store.tryBeginSegmentJob(sceneId, segmentId);
    if (lock !== "started") return false;

    const sceneSnapshot = store.getScene(sceneId);
    const segSnapshot = sceneSnapshot?.segments.find((s) => s.id === segmentId);
    if (!sceneSnapshot || !segSnapshot) {
      store.failSegmentJob(sceneId, segmentId, "Segment not found.");
      return false;
    }

    const takeId = store.allocateTakeId();
    const audioFilename = `${sceneId}-${takeId}.mp3`;
    const audioPath = path.join(config.audioDir, audioFilename);
    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: segSnapshot.excerpt.length,
      maxSeconds: sceneSnapshot.maxSeconds,
    });

    const job = (async () => {
      try {
        const provider = getProvider();
        const prompt = buildSegmentMusicPrompt(sceneSnapshot, segSnapshot);
        const result = await provider.generateMusic({ prompt });
        const { buffer: finalAudio } = await trimMp3Silence(result.audioBuffer);
        await writeFile(audioPath, finalAudio);

        store.recordCostEvent({
          sceneId,
          sceneTitle: `${sceneSnapshot.title} · #${segSnapshot.position} ${segSnapshot.title}`,
          takeId,
          operation: "generate",
          model: MUSIC_MODEL,
          interactionId: result.interactionId,
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.10 flat/${segSnapshot.audioMode} (beat #${segSnapshot.position})`,
        });

        const saved = store.completeSegmentJob(sceneId, segmentId, {
          takeId,
          segmentId,
          parentTakeId: null,
          interactionId: result.interactionId,
          prompt,
          songPlan: result.songPlan,
          audioFilename,
          mimeType: result.mimeType || "audio/mpeg",
          byteSize: finalAudio.byteLength,
          durationSeconds: parseMp3DurationSeconds(finalAudio),
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
        });

        if (!saved) {
          await unlinkSafe(audioPath);
        }
      } catch (error) {
        await unlinkSafe(audioPath);
        const message = error instanceof Error ? error.message : "Segment audio generation failed.";
        store.failSegmentJob(sceneId, segmentId, message);
      }
    })();

    trackJob(job);
    return true;
  };

  const generateSegmentImageTask = async (sceneId: string, segmentId: string) => {
    const scene = store.getScene(sceneId);
    const segment = scene?.segments.find((s) => s.id === segmentId);
    if (!scene || !segment) {
      throw new Error("Segment not found.");
    }
    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: segment.excerpt.length,
      maxSeconds: scene.maxSeconds,
    });
    const provider = getProvider();
    const prompt = buildSegmentImagePrompt(scene, segment);
    const result = await provider.generateImage({ prompt });

    const ext =
      result.mimeType.includes("jpeg") || result.mimeType.includes("jpg") ? "jpg" : "png";
    const imageId = store.allocateImageId();
    const filename = `${sceneId}-${imageId}.${ext}`;
    const imagePath = path.join(config.imageDir, filename);
    await writeFile(imagePath, result.imageBuffer);

    const costEvent = store.recordCostEvent({
      sceneId,
      sceneTitle: `${scene.title} · #${segment.position} ${segment.title}`,
      takeId: imageId,
      operation: "image",
      model: IMAGE_MODEL,
      interactionId: result.interactionId,
      usage: result.usage,
      estimatedCostUsd: maxEstimate.imageMaxUsd,
      costUsd: result.costUsd,
      pricingNote: `$0.0336/1K image + tokens (beat #${segment.position})`,
    });

    const added = store.addSceneImageTake(sceneId, {
      imageId,
      segmentId,
      interactionId: result.interactionId,
      prompt,
      filename,
      mimeType: result.mimeType,
      byteSize: result.imageBuffer.byteLength,
      estimatedCostUsd: maxEstimate.imageMaxUsd,
      costUsd: result.costUsd,
    });
    if (!added) {
      await unlinkSafe(imagePath);
      throw new Error("Segment not found.");
    }
    return { ...added, costEvent };
  };

  app.post("/api/scenes/:id/segments/:segmentId/generate", async (c) => {
    const id = c.req.param("id");
    const segmentId = c.req.param("segmentId");
    const body = (await c.req.json().catch(() => ({}))) as { audioMode?: AudioMode };

    let segment = store.getSegment(id, segmentId);
    if (!segment) {
      return c.json({ error: "Segment not found." }, 404);
    }
    if (body.audioMode) {
      store.updateSegment(id, segmentId, { audioMode: body.audioMode });
      segment = store.getSegment(id, segmentId) ?? segment;
    }
    if (segment.audioMode === "silence") {
      return c.json(
        { error: "Segment is set to Silence ($0.00). Switch to Ambience or Score to generate audio." },
        400,
      );
    }
    if (segment.status === "generating") {
      return c.json({ error: "Segment audio generation is already in progress." }, 409);
    }

    const started = enqueueSegmentAudioJob(id, segmentId);
    if (!started) {
      return c.json({ error: "Segment audio generation is already in progress." }, 409);
    }
    return c.json({ scene: store.getScene(id) }, 202);
  });

  app.post("/api/scenes/:id/segments/:segmentId/image", async (c) => {
    const id = c.req.param("id");
    const segmentId = c.req.param("segmentId");
    const segment = store.getSegment(id, segmentId);
    if (!segment) {
      return c.json({ error: "Segment not found." }, 404);
    }
    try {
      const result = await generateSegmentImageTask(id, segmentId);
      return c.json({ scene: result.scene, image: result.image, costEvent: result.costEvent });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Segment artwork failed.";
      return c.json({ error: message }, 502);
    }
  });

  app.post("/api/scenes/:id/segments/generate-all", async (c) => {
    const id = c.req.param("id");
    const scene = store.getScene(id);
    if (!scene) {
      return c.json({ error: "Scene not found." }, 404);
    }
    if (scene.segments.length === 0) {
      return c.json({ error: "Split the scene into thematic segments first." }, 400);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      includeArt?: boolean;
      force?: boolean;
    };
    const includeArt = Boolean(body.includeArt);
    const force = Boolean(body.force);

    let queuedAudio = 0;
    let queuedArt = 0;

    for (const seg of scene.segments) {
      if (seg.audioMode !== "silence" && (force || seg.takes.length === 0)) {
        if (enqueueSegmentAudioJob(id, seg.id)) {
          queuedAudio += 1;
        }
      }
      if (includeArt && (force || seg.images.length === 0)) {
        queuedArt += 1;
        trackJob(
          generateSegmentImageTask(id, seg.id)
            .then(() => undefined)
            .catch(() => undefined),
        );
      }
    }

    return c.json({ scene: store.getScene(id), queuedAudio, queuedArt }, 202);
  });

  // Generate Theme Music or Ambient Soundbed (async 202, lyria-4)
  app.post("/api/scenes/:id/generate", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
      audioMode?: AudioMode;
      musicalBrief?: MusicalBrief | null;
    };

    const preCheck = store.getScene(id);
    if (!preCheck) {
      return c.json({ error: "Scene not found." }, 404);
    }
    const requestedAudioMode = body.audioMode ?? preCheck.audioMode;
    if (requestedAudioMode === "silence") {
      return c.json(
        { error: "Audio mode is Silence ($0.00). Switch to Ambience or Score to generate audio." },
        400,
      );
    }

    const lock = store.tryBeginJob(id);
    if (lock === "not_found") {
      return c.json({ error: "Scene not found." }, 404);
    }
    if (lock === "conflict") {
      return c.json({ error: "A generation job is already in progress for this scene." }, 409);
    }

    if (
      body.title !== undefined ||
      body.sceneText !== undefined ||
      body.direction !== undefined ||
      body.minSeconds !== undefined ||
      body.maxSeconds !== undefined ||
      body.readingWpm !== undefined ||
      body.vocalMode !== undefined ||
      body.audioMode !== undefined ||
      body.musicalBrief !== undefined
    ) {
      store.updateScene(id, body);
    }

    const sceneSnapshot = store.getScene(id);
    if (!sceneSnapshot) {
      return c.json({ error: "Scene not found." }, 404);
    }

    const takeId = store.allocateTakeId();
    const audioFilename = `${id}-${takeId}.mp3`;
    const audioPath = path.join(config.audioDir, audioFilename);
    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: sceneSnapshot.sceneText.length,
      maxSeconds: sceneSnapshot.maxSeconds,
    });

    const job = (async () => {
      try {
        const provider = getProvider();
        let activeSnapshot = sceneSnapshot;

        // Automatically interpret literary subtext and emotional stakes via gemini-4-neon
        // when no musical brief exists yet, preventing lyria-4 from over-reacting to surface words.
        if (!activeSnapshot.musicalBrief) {
          const analysis = await provider.analyzeScene({
            sceneText: activeSnapshot.sceneText,
            direction: activeSnapshot.direction,
            minSeconds: activeSnapshot.minSeconds,
            maxSeconds: activeSnapshot.maxSeconds,
            readingWpm: activeSnapshot.readingWpm,
            vocalMode: activeSnapshot.vocalMode,
            enableAudioDecision: true,
          });
          store.recordCostEvent({
            sceneId: id,
            sceneTitle: activeSnapshot.title,
            operation: "analyze",
            model: ANALYSIS_MODEL,
            interactionId: analysis.interactionId,
            usage: analysis.usage,
            estimatedCostUsd: maxEstimate.previewMaxUsd,
            costUsd: analysis.costUsd,
            pricingNote: `$3.00/1M in, $0.15/1M cached, $15.00/1M out+thought (auto-brief before compose)`,
          });
          const nextMode =
            !body.audioMode && analysis.brief.recommendedAudioMode
              ? analysis.brief.recommendedAudioMode
              : activeSnapshot.audioMode;
          const withBrief = store.updateScene(id, {
            musicalBrief: analysis.brief,
            audioMode: nextMode,
          });
          if (withBrief) {
            activeSnapshot = withBrief;
          }
          if (activeSnapshot.audioMode === "silence") {
            store.failJob(
              id,
              analysis.brief.audioRationale ||
                "Recommended Silence ($0.00). Switch audio mode to Ambience or Score to generate.",
            );
            return;
          }
        }

        const prompt = buildInitialMusicPrompt(activeSnapshot);
        const result = await provider.generateMusic({ prompt });
        const { buffer: finalAudio } = await trimMp3Silence(result.audioBuffer);
        await writeFile(audioPath, finalAudio);

        store.recordCostEvent({
          sceneId: id,
          sceneTitle: activeSnapshot.title,
          takeId,
          operation: "generate",
          model: MUSIC_MODEL,
          interactionId: result.interactionId,
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.10 flat/${activeSnapshot.audioMode} (${formatDuration(activeSnapshot.minSeconds)}-${formatDuration(activeSnapshot.maxSeconds)})`,
        });

        const saved = store.completeJob(id, {
          takeId,
          parentTakeId: null,
          interactionId: result.interactionId,
          prompt,
          songPlan: result.songPlan,
          audioFilename,
          mimeType: result.mimeType || "audio/mpeg",
          byteSize: finalAudio.byteLength,
          durationSeconds: parseMp3DurationSeconds(finalAudio),
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
        });

        if (!saved) {
          await unlinkSafe(audioPath);
        }
      } catch (error) {
        await unlinkSafe(audioPath);
        const message = error instanceof Error ? error.message : "Music generation failed.";
        store.failJob(id, message);
      }
    })();

    trackJob(job);

    return c.json({ scene: sceneSnapshot }, 202);
  });

  // Iterative Refinement (async 202, lyria-4 previous_interaction_id)
  app.post("/api/scenes/:id/edit", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as {
      instruction?: string;
      baseTakeId?: string;
    };

    const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
    if (!instruction) {
      return c.json({ error: "Edit instruction is required." }, 400);
    }

    const existing = store.getScene(id);
    if (!existing) {
      return c.json({ error: "Scene not found." }, 404);
    }

    const baseTake = body.baseTakeId
      ? existing.takes.find((t) => t.id === body.baseTakeId)
      : existing.takes.find((t) => t.id === existing.activeTakeId) ??
        existing.takes[existing.takes.length - 1];

    if (!baseTake) {
      return c.json(
        {
          error: body.baseTakeId
            ? "Selected base take not found."
            : "Generate an initial track before requesting edits.",
        },
        body.baseTakeId ? 404 : 400,
      );
    }

    const lock = store.tryBeginJob(id);
    if (lock === "conflict") {
      return c.json({ error: "A generation job is already in progress for this scene." }, 409);
    }
    if (lock === "not_found") {
      return c.json({ error: "Scene not found." }, 404);
    }

    const sceneSnapshot = store.getScene(id);
    const takeId = store.allocateTakeId();
    const audioFilename = `${id}-${takeId}.mp3`;
    const audioPath = path.join(config.audioDir, audioFilename);
    const maxEstimate = estimateMaxBoundCosts({
      sceneTextLength: existing.sceneText.length,
      maxSeconds: existing.maxSeconds,
    });

    const job = (async () => {
      try {
        const provider = getProvider();
        const result = await provider.generateMusic({
          prompt: instruction,
          previousInteractionId: baseTake.interactionId,
        });
        const { buffer: finalAudio } = await trimMp3Silence(result.audioBuffer);
        await writeFile(audioPath, finalAudio);

        store.recordCostEvent({
          sceneId: id,
          sceneTitle: existing.title,
          takeId,
          operation: "edit",
          model: MUSIC_MODEL,
          interactionId: result.interactionId,
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.10 flat/song edit (max ${formatDuration(existing.maxSeconds)})`,
        });

        const saved = store.completeJob(id, {
          takeId,
          parentTakeId: baseTake.id,
          interactionId: result.interactionId,
          prompt: instruction,
          songPlan: result.songPlan,
          audioFilename,
          mimeType: result.mimeType || "audio/mpeg",
          byteSize: finalAudio.byteLength,
          durationSeconds: parseMp3DurationSeconds(finalAudio),
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
        });

        if (!saved) {
          await unlinkSafe(audioPath);
        }
      } catch (error) {
        await unlinkSafe(audioPath);
        const message = error instanceof Error ? error.message : "Track edit failed.";
        store.failJob(id, message);
      }
    })();

    trackJob(job);

    return c.json({ scene: sceneSnapshot }, 202);
  });

  // Audio Streaming with HTTP Range (206 Partial Content) + download support
  app.get("/api/scenes/:sceneId/takes/:takeId/audio", (c) => {
    const sceneId = c.req.param("sceneId");
    const takeId = c.req.param("takeId");
    const take = store.getTake(sceneId, takeId);
    if (!take) {
      return c.json({ error: "Take not found." }, 404);
    }

    const filePath = path.join(config.audioDir, path.basename(take.audioFilename));
    if (!existsSync(filePath)) {
      return c.json({ error: "Audio file not found." }, 404);
    }

    const downloadFilename =
      c.req.query("download") === "1"
        ? safeDownloadFilename(store.getScene(sceneId)?.title ?? "resonare-theme", take.version)
        : null;

    return streamAudioResponse(
      c,
      filePath,
      take.mimeType || "audio/mpeg",
      downloadFilename,
      "private, max-age=31536000, immutable",
    );
  });

  // Public read-only shared take endpoints (unauthenticated, strictly scoped to a single take)
  app.get("/api/public/og-default.png", () => {
    const png = getDefaultOgPng();
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.byteLength),
        "Cache-Control": "public, max-age=86400",
      },
    });
  });

  app.get("/api/public/share/:sceneId/:takeId", (c) => {
    const sceneId = c.req.param("sceneId");
    const takeId = c.req.param("takeId");
    const scene = store.getScene(sceneId);
    const take = store.getTake(sceneId, takeId);
    if (!scene || !take) {
      return c.json({ error: "Shared take not found." }, 404);
    }

    const segment = take.segmentId
      ? scene.segments.find((s) => s.id === take.segmentId) ?? null
      : null;
    const shareImage = segment?.image ?? scene.image;
    const shareBrief = segment?.musicalBrief ?? scene.musicalBrief;

    const encScene = encodeURIComponent(scene.id);
    const encTake = encodeURIComponent(take.id);
    const share: PublicSharedTake = {
      sceneId: scene.id,
      sceneTitle: scene.title,
      segmentTitle: segment ? `#${segment.position} ${segment.title}` : null,
      sceneText: segment ? segment.excerpt : scene.sceneText,
      vocalMode: scene.vocalMode,
      audioMode: segment ? segment.audioMode : scene.audioMode,
      mood: shareBrief?.mood?.trim() || null,
      tempoBpm: shareBrief?.tempoBpm?.trim() || null,
      instrumentation: shareBrief?.instrumentation?.trim() || null,
      take: {
        id: take.id,
        version: take.version,
        durationSeconds: take.durationSeconds,
        byteSize: take.byteSize,
        songPlan: take.songPlan,
        createdAt: take.createdAt,
      },
      image: shareImage
        ? {
            id: shareImage.id,
            version: shareImage.version,
            mimeType: shareImage.mimeType,
          }
        : null,
      audioUrl: `/api/public/share/${encScene}/${encTake}/audio`,
      downloadUrl: `/api/public/share/${encScene}/${encTake}/audio?download=1`,
      imageUrl: shareImage
        ? `/api/public/share/${encScene}/${encTake}/image?v=${encodeURIComponent(shareImage.id)}`
        : null,
    };

    return c.json({ share });
  });

  app.get("/api/public/share/:sceneId/:takeId/audio", (c) => {
    const sceneId = c.req.param("sceneId");
    const takeId = c.req.param("takeId");
    const take = store.getTake(sceneId, takeId);
    if (!take) {
      return c.json({ error: "Shared take not found." }, 404);
    }

    const filePath = path.join(config.audioDir, path.basename(take.audioFilename));
    if (!existsSync(filePath)) {
      return c.json({ error: "Audio file not found." }, 404);
    }

    const downloadFilename =
      c.req.query("download") === "1"
        ? safeDownloadFilename(store.getScene(sceneId)?.title ?? "resonare-theme", take.version)
        : null;

    return streamAudioResponse(
      c,
      filePath,
      take.mimeType || "audio/mpeg",
      downloadFilename,
      "public, max-age=31536000, immutable",
    );
  });

  app.get("/api/public/share/:sceneId/:takeId/image", (c) => {
    const sceneId = c.req.param("sceneId");
    const takeId = c.req.param("takeId");
    const scene = store.getScene(sceneId);
    const take = store.getTake(sceneId, takeId);
    if (!scene || !take) {
      return c.json({ error: "Shared artwork not found." }, 404);
    }
    const segment = take.segmentId
      ? scene.segments.find((s) => s.id === take.segmentId) ?? null
      : null;
    const shareImage = segment?.image ?? scene.image;
    if (!shareImage) {
      return c.json({ error: "Shared artwork not found." }, 404);
    }

    const filePath = path.join(config.imageDir, path.basename(shareImage.filename));
    if (!existsSync(filePath)) {
      return c.json({ error: "Image file not found." }, 404);
    }

    const fileSize = statSync(filePath).size;
    const headers = new Headers({
      "Content-Type": shareImage.mimeType || "image/png",
      "Content-Length": String(fileSize),
      "Cache-Control": c.req.query("v")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600",
    });
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  const serveSharedOgImage = (c: Context) => {
    const sceneId = c.req.param("sceneId");
    const takeId = c.req.param("takeId");
    if (!sceneId || !takeId) {
      return c.json({ error: "Shared take not found." }, 404);
    }
    const scene = store.getScene(sceneId);
    const take = store.getTake(sceneId, takeId);
    if (!scene || !take) {
      return c.json({ error: "Shared take not found." }, 404);
    }

    const segment = take.segmentId
      ? scene.segments.find((s) => s.id === take.segmentId) ?? null
      : null;
    const shareImage = segment?.image ?? scene.image;

    if (shareImage) {
      const filePath = path.join(config.imageDir, path.basename(shareImage.filename));
      if (existsSync(filePath)) {
        const fileSize = statSync(filePath).size;
        const headers = new Headers({
          "Content-Type": shareImage.mimeType || "image/png",
          "Content-Length": String(fileSize),
          "Cache-Control": "public, max-age=3600",
        });
        if (c.req.method === "HEAD") {
          return new Response(null, { status: 200, headers });
        }
        const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
        return new Response(stream, { status: 200, headers });
      }
    }

    const png = getDefaultOgPng();
    const headers = {
      "Content-Type": "image/png",
      "Content-Length": String(png.byteLength),
      "Cache-Control": "public, max-age=3600",
    };
    if (c.req.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    return new Response(new Uint8Array(png), { status: 200, headers });
  };

  const findFirstChapterImageTake = (chapterId: string) => {
    const ch = books.getChapter(chapterId);
    if (!ch) return null;
    for (const sc of ch.scenes) {
      if (sc.needsImage && sc.imageTake) {
        const imgPath = path.join(config.imageDir, path.basename(sc.imageTake.filename));
        if (existsSync(imgPath)) {
          return { take: sc.imageTake, filePath: imgPath };
        }
      }
    }
    return null;
  };

  const findFirstBookImageTake = (bookId: string) => {
    const bundle = books.getBookWithChapters(bookId);
    if (!bundle) return null;
    for (const ch of bundle.chapters) {
      for (const sc of ch.scenes) {
        if (sc.needsImage && sc.imageTake) {
          const imgPath = path.join(config.imageDir, path.basename(sc.imageTake.filename));
          if (existsSync(imgPath)) {
            return { take: sc.imageTake, filePath: imgPath };
          }
        }
      }
    }
    return null;
  };

  const serveOgImageOrDefault = (
    c: Context,
    found: { take: { mimeType: string }; filePath: string } | null,
  ) => {
    if (found && existsSync(found.filePath)) {
      const fileSize = statSync(found.filePath).size;
      const headers = new Headers({
        "Content-Type": found.take.mimeType || "image/png",
        "Content-Length": String(fileSize),
        "Cache-Control": "public, max-age=3600",
      });
      if (c.req.method === "HEAD") {
        return new Response(null, { status: 200, headers });
      }
      const stream = Readable.toWeb(createReadStream(found.filePath)) as ReadableStream;
      return new Response(stream, { status: 200, headers });
    }
    const png = getDefaultOgPng();
    const headers = {
      "Content-Type": "image/png",
      "Content-Length": String(png.byteLength),
      "Cache-Control": "public, max-age=3600",
    };
    if (c.req.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    return new Response(new Uint8Array(png), { status: 200, headers });
  };

  const serveChapterOgImage = (c: Context) => {
    const chapterId = c.req.param("chapterId");
    const ch = chapterId ? books.getChapter(chapterId) : null;
    const found =
      (chapterId ? findFirstChapterImageTake(chapterId) : null) ??
      (ch ? findFirstBookImageTake(ch.bookId) : null);
    return serveOgImageOrDefault(c, found);
  };

  const serveBookOgImage = (c: Context) => {
    const bookId = c.req.param("bookId");
    const found = bookId ? findFirstBookImageTake(bookId) : null;
    return serveOgImageOrDefault(c, found);
  };

  app.get("/api/public/chapter/:chapterId/og-image", serveChapterOgImage);
  app.get("/api/public/chapter/:chapterId/og-image.png", serveChapterOgImage);
  app.get("/api/public/chapter/:chapterId/og-image.jpg", serveChapterOgImage);
  app.get("/api/public/book/:bookId/og-image", serveBookOgImage);
  app.get("/api/public/book/:bookId/og-image.png", serveBookOgImage);
  app.get("/api/public/book/:bookId/og-image.jpg", serveBookOgImage);

  app.get("/api/public/share/:sceneId/:takeId/og-image", serveSharedOgImage);
  app.get("/api/public/share/:sceneId/:takeId/og-image.jpg", serveSharedOgImage);
  app.get("/api/public/share/:sceneId/:takeId/og-image.png", serveSharedOgImage);

  // Static client serving with dynamic Open Graph / Twitter social preview injection
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "Not found." }, 404);
    }

    const shareMatch = SHARE_PATH_RE.exec(c.req.path);
    const querySceneId = c.req.query("scene");
    const queryTakeId = c.req.query("take");
    const queryChapterId = c.req.query("chapter");
    const queryBookId = c.req.query("book");
    const trimPreviewText = (raw: string, maxLen = 175): string => {
      const clean = raw.replace(/\* \* \*/g, " ").replace(/\s+/g, " ").trim();
      if (clean.length <= maxLen) return clean;
      return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
    };
    const buildHtmlSocialMeta = (): SocialMeta => {
      const origin = resolvePublicOrigin(c);
      const targetSceneId = shareMatch
        ? decodeURIComponent(shareMatch[1])
        : querySceneId || null;
      const targetTakeId = shareMatch
        ? decodeURIComponent(shareMatch[2])
        : queryTakeId || null;

      if (targetSceneId) {
        const scene = store.getScene(targetSceneId);
        const take =
          scene &&
          (targetTakeId
            ? store.getTake(scene.id, targetTakeId)
            : scene.takes.find((t) => t.id === scene.activeTakeId) ??
              scene.takes[scene.takes.length - 1] ??
              null);
        if (scene && take) {
          const segment = take.segmentId
            ? scene.segments.find((s) => s.id === take.segmentId) ?? null
            : null;
          const shareImage = segment?.image ?? scene.image;
          const encScene = encodeURIComponent(scene.id);
          const encTake = encodeURIComponent(take.id);
          let imageType = "image/png";
          let imageExt = "png";
          let imageWidth: number | undefined = 1200;
          let imageHeight: number | undefined = 630;
          let versionQuery = "";
          if (shareImage) {
            const imgPath = path.join(config.imageDir, path.basename(shareImage.filename));
            if (existsSync(imgPath)) {
              imageType = shareImage.mimeType || "image/png";
              imageExt =
                imageType.includes("jpeg") || imageType.includes("jpg") ? "jpg" : "png";
              versionQuery = `?v=${encodeURIComponent(shareImage.id)}`;
              const dims = readImageDimensions(imgPath, imageType);
              imageWidth = dims?.width;
              imageHeight = dims?.height;
            }
          }
          const displayTitle = segment
            ? `${scene.title}: ${segment.title} · v${take.version} | Resonare`
            : `${scene.title} · v${take.version} | Resonare`;
          return {
            title: displayTitle,
            description: buildShareDescription(scene, take),
            url: `${origin}/s/${encScene}/${encTake}`,
            imageUrl: `${origin}/api/public/share/${encScene}/${encTake}/og-image.${imageExt}${versionQuery}`,
            imageType,
            imageWidth,
            imageHeight,
            audioUrl: `${origin}/api/public/share/${encScene}/${encTake}/audio`,
            type: "music.song",
          };
        }
      }

      // Chapter-specific social preview (/?chapter=<id> or /?book=<id>&chapter=<id>)
      if (queryChapterId) {
        const ch = books.getChapter(queryChapterId);
        if (ch) {
          const foundImg =
            findFirstChapterImageTake(ch.id) ?? findFirstBookImageTake(ch.bookId);
          let imageType = "image/png";
          let imageExt = "png";
          let imageWidth: number | undefined = 1200;
          let imageHeight: number | undefined = 630;
          let versionQuery = "";
          if (foundImg) {
            imageType = foundImg.take.mimeType || "image/png";
            imageExt = imageType.includes("jpeg") || imageType.includes("jpg") ? "jpg" : "png";
            versionQuery = `?v=${encodeURIComponent(foundImg.take.id)}`;
            const dims = readImageDimensions(foundImg.filePath, imageType);
            imageWidth = dims?.width;
            imageHeight = dims?.height;
          }
          const excerpt = ch.scenes[0]?.excerpt || ch.rawText;
          const desc = excerpt
            ? trimPreviewText(excerpt)
            : `Read ${ch.bookTitle} with continuous crossfading score and editorial illustrations.`;
          const bookLabel = ch.seriesTitle
            ? `${ch.seriesTitle} · Book ${ch.seriesPosition ?? 1}: ${ch.bookTitle}`
            : ch.bookTitle;
          return {
            title: `${bookLabel}: ${ch.title} | Resonare`,
            description: desc,
            url: `${origin}/?book=${encodeURIComponent(ch.bookId)}&chapter=${encodeURIComponent(ch.id)}`,
            imageUrl: `${origin}/api/public/chapter/${encodeURIComponent(ch.id)}/og-image.${imageExt}${versionQuery}`,
            imageType,
            imageWidth,
            imageHeight,
            type: "article",
          };
        }
      }

      // Book-specific or default root `/` book social preview
      const targetBook = queryBookId
        ? books.getBook(queryBookId)
        : (() => {
            const list = books.listBooks();
            const firstWithChapters = list.find((b) => b.chapters.length > 0) ?? list[0];
            return firstWithChapters ? books.getBook(firstWithChapters.id) : null;
          })();

      if (targetBook) {
        const foundImg = findFirstBookImageTake(targetBook.id);
        let imageType = "image/png";
        let imageExt = "png";
        let imageWidth: number | undefined = 1200;
        let imageHeight: number | undefined = 630;
        let versionQuery = "";
        if (foundImg) {
          imageType = foundImg.take.mimeType || "image/png";
          imageExt = imageType.includes("jpeg") || imageType.includes("jpg") ? "jpg" : "png";
          versionQuery = `?v=${encodeURIComponent(foundImg.take.id)}`;
          const dims = readImageDimensions(foundImg.filePath, imageType);
          imageWidth = dims?.width;
          imageHeight = dims?.height;
        }
        const firstCh = targetBook.chapters[0] ? books.getChapter(targetBook.chapters[0].id) : null;
        const descSource =
          targetBook.synopsis.trim() ||
          firstCh?.scenes[0]?.excerpt ||
          firstCh?.rawText ||
          "Read with continuous crossfading book score and editorial artwork.";
        const seriesPrefix = targetBook.seriesTitle
          ? `${targetBook.seriesTitle} · Book ${targetBook.seriesPosition ?? 1}: `
          : "";
        return {
          title: targetBook.author
            ? `${seriesPrefix}${targetBook.title} by ${targetBook.author} | Resonare`
            : `${seriesPrefix}${targetBook.title} | Resonare`,
          description: trimPreviewText(descSource),
          url: queryBookId
            ? `${origin}/?book=${encodeURIComponent(targetBook.id)}`
            : `${origin}/`,
          imageUrl: `${origin}/api/public/book/${encodeURIComponent(targetBook.id)}/og-image.${imageExt}${versionQuery}`,
          imageType,
          imageWidth,
          imageHeight,
          type: "book",
        };
      }

      return {
        title: "Resonare",
        description: "Immersive book reading with continuous crossfading score and editorial artwork.",
        url: `${origin}${c.req.path === "/" ? "/" : c.req.path}`,
        imageUrl: `${origin}/api/public/og-default.png`,
        imageType: "image/png",
        imageWidth: 1200,
        imageHeight: 630,
        type: "website",
      };
    };

    if (!existsSync(config.clientDistDir)) {
      if (shareMatch || queryChapterId || queryBookId || c.req.path === "/") {
        const fallbackHtml = injectSocialMeta(
          "<!doctype html><html lang=\"en\"><head><meta charset=\"UTF-8\" /><title>Resonare</title></head><body>Resonare API server running.</body></html>",
          buildHtmlSocialMeta(),
        );
        return new Response(fallbackHtml, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }
      return c.text("Resonare API server running. Run `npm run build` for client assets.", 200);
    }

    const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
    const resolved = path.resolve(config.clientDistDir, `.${reqPath}`);
    const rootPrefix = path.resolve(config.clientDistDir) + path.sep;
    const isDirectAsset =
      resolved.startsWith(rootPrefix) && existsSync(resolved) && statSync(resolved).isFile();
    const candidate = isDirectAsset ? resolved : path.join(config.clientDistDir, "index.html");

    if (!existsSync(candidate)) {
      return c.text("Not found", 404);
    }

    const ext = path.extname(candidate).toLowerCase();
    if (ext === ".html") {
      const html = readFileSync(candidate, "utf8");
      const rendered = injectSocialMeta(html, buildHtmlSocialMeta());
      return new Response(rendered, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    }

    const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";
    const headers = new Headers({ "Content-Type": mime });
    const baseName = path.basename(candidate);
    if (baseName === "sw.js") {
      headers.set("Cache-Control", "no-cache");
      headers.set("Service-Worker-Allowed", "/");
    } else if (baseName === "manifest.webmanifest") {
      headers.set("Cache-Control", "no-cache");
    } else if (candidate.includes(`${path.sep}assets${path.sep}`)) {
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    const stream = Readable.toWeb(createReadStream(candidate)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  return {
    app,
    config,
    store,
    waitForPendingJobs: async () => {
      while (pendingJobs.size > 0) {
        await Promise.all([...pendingJobs]);
      }
    },
    close: () => {
      store.close();
    },
  };
}
