import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Hono, type Context } from "hono";
import {
  estimateMaxBoundCosts,
  formatDuration,
  type CostEvent,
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
import { loadConfig, type AppConfig } from "./config.ts";
import { decryptSecret, encryptSecret, maskApiKey } from "./crypto.ts";
import { ResonareStore } from "./db.ts";
import {
  ANALYSIS_MODEL,
  IMAGE_MODEL,
  MUSIC_MODEL,
  buildInitialMusicPrompt,
  buildSceneImagePrompt,
  LiveGeminiProvider,
  type GeminiProvider,
} from "./gemini.ts";
import { parseMp3DurationSeconds } from "./mp3.ts";
import {
  buildShareDescription,
  getDefaultOgPng,
  injectSocialMeta,
  readImageDimensions,
  type SocialMeta,
} from "./og.ts";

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

  app.use("/api/*", createAuthMiddleware(config.appPassword));

  // Health
  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      version: APP_VERSION,
      authRequired: Boolean(config.appPassword),
      hasApiKey: Boolean(options.provider || resolveApiKey().key),
    });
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
      });

      return c.json({ scene: updated, musicalBrief: result.brief, costEvent });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to analyze scene.";
      return c.json({ error: message }, 502);
    }
  });

  // Generate Theme Music (async 202, lyria-4)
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
      musicalBrief?: MusicalBrief | null;
    };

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
          const withBrief = store.updateScene(id, { musicalBrief: analysis.brief });
          if (withBrief) {
            activeSnapshot = withBrief;
          }
        }

        const prompt = buildInitialMusicPrompt(activeSnapshot);
        const result = await provider.generateMusic({ prompt });
        await writeFile(audioPath, result.audioBuffer);

        store.recordCostEvent({
          sceneId: id,
          sceneTitle: activeSnapshot.title,
          takeId,
          operation: "generate",
          model: MUSIC_MODEL,
          interactionId: result.interactionId,
          estimatedCostUsd: maxEstimate.musicMaxUsd,
          costUsd: result.costUsd,
          pricingNote: `$0.10 flat/song (${formatDuration(activeSnapshot.minSeconds)}-${formatDuration(activeSnapshot.maxSeconds)})`,
        });

        const saved = store.completeJob(id, {
          takeId,
          parentTakeId: null,
          interactionId: result.interactionId,
          prompt,
          songPlan: result.songPlan,
          audioFilename,
          mimeType: result.mimeType || "audio/mpeg",
          byteSize: result.audioBuffer.byteLength,
          durationSeconds: parseMp3DurationSeconds(result.audioBuffer),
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
        await writeFile(audioPath, result.audioBuffer);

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
          byteSize: result.audioBuffer.byteLength,
          durationSeconds: parseMp3DurationSeconds(result.audioBuffer),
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

    const encScene = encodeURIComponent(scene.id);
    const encTake = encodeURIComponent(take.id);
    const share: PublicSharedTake = {
      sceneId: scene.id,
      sceneTitle: scene.title,
      sceneText: scene.sceneText,
      vocalMode: scene.vocalMode,
      mood: scene.musicalBrief?.mood?.trim() || null,
      tempoBpm: scene.musicalBrief?.tempoBpm?.trim() || null,
      instrumentation: scene.musicalBrief?.instrumentation?.trim() || null,
      take: {
        id: take.id,
        version: take.version,
        durationSeconds: take.durationSeconds,
        byteSize: take.byteSize,
        songPlan: take.songPlan,
        createdAt: take.createdAt,
      },
      image: scene.image
        ? {
            id: scene.image.id,
            version: scene.image.version,
            mimeType: scene.image.mimeType,
          }
        : null,
      audioUrl: `/api/public/share/${encScene}/${encTake}/audio`,
      downloadUrl: `/api/public/share/${encScene}/${encTake}/audio?download=1`,
      imageUrl: scene.image
        ? `/api/public/share/${encScene}/${encTake}/image?v=${encodeURIComponent(scene.image.id)}`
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
    if (!scene || !take || !scene.image) {
      return c.json({ error: "Shared artwork not found." }, 404);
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

    if (scene.image) {
      const filePath = path.join(config.imageDir, path.basename(scene.image.filename));
      if (existsSync(filePath)) {
        const fileSize = statSync(filePath).size;
        const headers = new Headers({
          "Content-Type": scene.image.mimeType || "image/png",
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
          const encScene = encodeURIComponent(scene.id);
          const encTake = encodeURIComponent(take.id);
          let imageType = "image/png";
          let imageExt = "png";
          let imageWidth: number | undefined = 1200;
          let imageHeight: number | undefined = 630;
          let versionQuery = "";
          if (scene.image) {
            const imgPath = path.join(config.imageDir, path.basename(scene.image.filename));
            if (existsSync(imgPath)) {
              imageType = scene.image.mimeType || "image/png";
              imageExt =
                imageType.includes("jpeg") || imageType.includes("jpg") ? "jpg" : "png";
              versionQuery = `?v=${encodeURIComponent(scene.image.id)}`;
              const dims = readImageDimensions(imgPath, imageType);
              imageWidth = dims?.width;
              imageHeight = dims?.height;
            }
          }
          return {
            title: `${scene.title} · v${take.version} | Resonare`,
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
      return {
        title: "Resonare",
        description: "Convert book scenes and chapters into custom theme music and artwork.",
        url: `${origin}${c.req.path === "/" ? "/" : c.req.path}`,
        imageUrl: `${origin}/api/public/og-default.png`,
        imageType: "image/png",
        imageWidth: 1200,
        imageHeight: 630,
        type: "website",
      };
    };

    if (!existsSync(config.clientDistDir)) {
      if (shareMatch) {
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
    if (candidate.includes(`${path.sep}assets${path.sep}`)) {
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
