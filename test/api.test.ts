import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { handleRpcRequest } from "../scripts/resonare-mcp.ts";
import { createApp } from "../src/server/app.ts";
import { ResonareStore } from "../src/server/db.ts";
import type {
  AnalyzeSceneParams,
  AnalyzeSceneResult,
  ChunkSceneParams,
  ChunkSceneResult,
  GeminiProvider,
  GenerateImageParams,
  GenerateMusicParams,
  GeneratedImageResult,
  GeneratedMusicResult,
} from "../src/server/gemini.ts";
import {
  calculateAnalysisCostUsd,
  calculateImageCostUsd,
  calculateLyriaCostUsd,
} from "../src/server/pricing.ts";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: Error) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class MockGeminiProvider implements GeminiProvider {
  readonly analyzeCalls: AnalyzeSceneParams[] = [];
  readonly chunkCalls: ChunkSceneParams[] = [];
  readonly musicCalls: GenerateMusicParams[] = [];
  readonly imageCalls: GenerateImageParams[] = [];
  nextGate: Deferred<void> | null = null;
  failNextMusicWith: string | null = null;
  nextRecommendedAudioMode: "score" | "ambience" | "silence" = "score";
  private counter = 0;

  async analyzeScene(params: AnalyzeSceneParams): Promise<AnalyzeSceneResult> {
    this.analyzeCalls.push(params);
    const usage = {
      inputTokens: 12_000,
      cachedTokens: 0,
      outputTokens: 600,
      thoughtTokens: 400,
    };
    const mode = this.nextRecommendedAudioMode;
    return {
      brief: {
        title: "Glass Lantern Waltz",
        recommendedAudioMode: mode,
        audioRationale:
          mode === "ambience"
            ? "Grounded helicopter setting works best with subtle rotor ambience."
            : mode === "silence"
              ? "Stark dialogue hits hardest in quiet stillness."
              : "Emotional arc benefits from restrained chamber score.",
        ambienceCue: "Subtle muted helicopter rotor thrum and humid cabin airflow.",
        authorTone: "Dry understated reflection",
        intensity: "2/5 - Restrained chamber groove",
        mood: "Quiet melancholy turning resolute",
        tempoBpm: "72 BPM, gentle 3/4",
        instrumentation: "Felt piano, solo cello, soft bowed bass",
        avoid: "Avoid trailer brass or combat percussion",
        recommendedSeconds: 120,
        narrativeArc: [
          { timestamp: "0:00-0:30", cue: "Solo felt piano motif" },
          { timestamp: "0:30-1:30", cue: "Cello enters with warm swell" },
        ],
        promptBrief: "72 BPM nocturnal chamber piece for felt piano and solo cello.",
      },
      interactionId: `int_neon_${++this.counter}`,
      usage,
      costUsd: calculateAnalysisCostUsd(usage),
    };
  }

  async chunkScene(params: ChunkSceneParams): Promise<ChunkSceneResult> {
    this.chunkCalls.push(params);
    const usage = {
      inputTokens: 15_000,
      cachedTokens: 0,
      outputTokens: 1_200,
      thoughtTokens: 800,
    };
    return {
      artStyle:
        params.existingArtStyle ||
        "Painterly atmospheric realism in warm oil-and-gouache brushwork, natural alpine light, grounded proportions.",
      musicalPalette:
        params.existingMusicalPalette ||
        "Intimate European chamber strings, muted solo cello, sparse felt piano, dry natural room acoustics (max 3/5 intensity).",
      chapterMusicSuite: {
        homeKey: "D minor (closely related: F major / A minor)",
        tempoBand: "72-84 BPM, steady chamber pulse",
        sharedMotif: "Soft bowed cello D-A fifth drone and felt piano three-note turn",
        roomAcoustic: "Intimate timber-and-stone studio room with warm natural decay",
        arcSummary: "Opens in sparse alpine D-minor stillness, warms into relative F-major hearth strings, and drops into hushed silence.",
      },
      chapterSummary:
        "Cassian works the mountain timberline before Corporal Rygar arrives with news of dry ward-stones.",
      endingTone: "Somber, hollow unease as twilight settles over the silent square.",
      newCharacters: [
        {
          name: "Cassian Graves",
          aliases: ["Cassian"],
          visualProfile:
            "Fifteen-year-old mountain youth, lean wiry build, wind-chapped fair skin, tousled dark brown hair, intense grey-green eyes, patched wool tunic and scarred leather vest.",
        },
        {
          name: "Corporal Rygar",
          aliases: ["Rygar"],
          visualProfile:
            "Weathered forty-year-old Imperial Ranger, angular jaw with short iron-grey stubble, cold hazel eyes, travel-stained dark slate cloak with tarnished brass clasp.",
        },
      ],
      segments: [
        {
          title: "Dawn Logging Camp",
          excerpt: "Dawn at the base of the soaring mountains was a blade of cold air.",
          shiftReason: "Quiet mountain morning work and daydreaming",
          wordCount: 13,
          targetSeconds: 60,
          audioMode: "ambience",
          audioRationale: "Whisper-quiet minimal acoustic atmosphere evokes cold morning stillness.",
          needsImage: true,
          imageFocus: "environment",
          imageRationale: "Opening alpine timberline establishes the world visually without people close-ups.",
          visualCue: "Pre-dawn misty pine logging camp on a windswept mountain ridge with an axe buried in a fresh stump.",
          characterNames: [],
          characterStates: [
            {
              name: "Cassian Graves",
              stateLabel: "Dawn Logging Yard",
              appearanceDelta: "Clean patched wool tunic, fresh sawdust on sleeves, untouched hands.",
            },
          ],
          musicalBrief: {
            title: "Mountain Dawn Wind",
            recommendedAudioMode: "ambience",
            audioRationale: "Quiet minimal acoustic atmosphere.",
            ambienceCue: "Airy sustained cello harmonics and sparse felt piano over alpine dawn stillness.",
            mood: "Crisp solitude",
            musicalKey: "D minor",
            tempoBpm: "Free-form ambience anchored on D",
            instrumentation: "Sustained solo cello harmonic, sparse felt piano",
            recommendedSeconds: 60,
            entryBridge: "Begin immediately on a quiet low D cello harmonic with soft felt piano shimmer.",
            exitBridge: "Hold a warm D-A fifth cello pedal for the final 12 seconds to welcome F major.",
            chapterMotifRole: "Introduces the D-A fifth drone softly.",
            chapterSuite: {
              homeKey: "D minor (closely related: F major / A minor)",
              tempoBand: "72-84 BPM, steady chamber pulse",
              sharedMotif: "Soft bowed cello D-A fifth drone and felt piano three-note turn",
              roomAcoustic: "Intimate timber-and-stone studio room with warm natural decay",
              arcSummary: "Opens in sparse alpine D-minor stillness, warms into relative F-major hearth strings, and drops into hushed silence.",
            },
            narrativeArc: [{ timestamp: "0:00-1:00", cue: "Open airy cello harmonic" }],
            promptBrief: "Ultra-minimal airy felt piano and cello harmonic.",
          },
        },
        {
          title: "Lanterns in the Square",
          excerpt: "Dusk settled, and the village square came alive with swaying lanterns.",
          shiftReason: "Warm family gathering at dusk",
          wordCount: 11,
          targetSeconds: 75,
          audioMode: "score",
          audioRationale: "Warm acoustic hearth motif elevates family affection.",
          needsImage: false,
          imageFocus: "moment",
          imageRationale: "Dialogue-driven dinner scene flows best without visual interruption.",
          visualCue: "Golden lantern-lit mountain village square with children and stew pot.",
          characterNames: ["Cassian Graves"],
          characterStates: [
            {
              name: "Cassian Graves",
              stateLabel: "Evening Hearth",
              appearanceDelta: "Warm firelight on face, pitch wiped off cheek, carrying leather tally book.",
            },
          ],
          musicalBrief: {
            title: "Lantern Hearth",
            recommendedAudioMode: "score",
            audioRationale: "Warm acoustic motif.",
            ambienceCue: "Soft fire crackle and distant village murmur.",
            mood: "Tender domestic warmth",
            musicalKey: "F major",
            tempoBpm: "84 BPM",
            instrumentation: "Acoustic guitar, warm cello",
            recommendedSeconds: 75,
            entryBridge: "Pick up the closing D-A cello fifth from Scene 1 and lift smoothly into warm F major.",
            exitBridge: "Thin guitar arpeggios down to a single held cello note over the final 12 seconds before stillness.",
            chapterMotifRole: "Warms the felt-piano turn into an intimate hearth theme.",
            chapterSuite: {
              homeKey: "D minor (closely related: F major / A minor)",
              tempoBand: "72-84 BPM, steady chamber pulse",
              sharedMotif: "Soft bowed cello D-A fifth drone and felt piano three-note turn",
              roomAcoustic: "Intimate timber-and-stone studio room with warm natural decay",
              arcSummary: "Opens in sparse alpine D-minor stillness, warms into relative F-major hearth strings, and drops into hushed silence.",
            },
            narrativeArc: [{ timestamp: "0:00-1:15", cue: "Gentle acoustic melody" }],
            promptBrief: "Warm restrained acoustic guitar and cello theme.",
          },
        },
        {
          title: "Rygar's Warning",
          excerpt: "Laughter died in throats as Corporal Rygar emerged from the twilight.",
          shiftReason: "Sudden hush and unspoken dread",
          wordCount: 11,
          targetSeconds: 45,
          audioMode: "silence",
          audioRationale: "Sudden silence mirrors the square falling dead quiet.",
          needsImage: true,
          imageFocus: "character",
          imageRationale: "Striking visual entrance of the Ranger out of twilight fog.",
          visualCue: "Grey-cloaked Ranger emerging from twilight fog as villagers freeze.",
          characterNames: ["Cassian Graves", "Corporal Rygar"],
          characterStates: [
            {
              name: "Corporal Rygar",
              stateLabel: "Arrival at the Well",
              appearanceDelta: "Pale road dust crusted up to the knees, dull iron Ranger badge on grey wool coat.",
            },
          ],
          musicalBrief: {
            title: "Hushed Warning",
            recommendedAudioMode: "silence",
            audioRationale: "Silence mirrors the hush.",
            ambienceCue: "Quiet night air",
            mood: "Hushed tension",
            tempoBpm: "None",
            instrumentation: "None",
            recommendedSeconds: 45,
            narrativeArc: [],
            promptBrief: "Silence.",
          },
        },
      ],
      interactionId: `int_chunk_${++this.counter}`,
      usage,
      costUsd: calculateAnalysisCostUsd(usage),
    };
  }

  async generateMusic(params: GenerateMusicParams): Promise<GeneratedMusicResult> {
    this.musicCalls.push(params);
    if (this.nextGate) {
      const gate = this.nextGate;
      this.nextGate = null;
      await gate.promise;
    }
    if (this.failNextMusicWith) {
      const msg = this.failNextMusicWith;
      this.failNextMusicWith = null;
      throw new Error(msg);
    }
    const id = ++this.counter;
    const payload = Buffer.from(
      `ID3-MOCK-MP3-TAKE-${id}-${"0123456789ABCDEF".repeat(4)}`,
      "utf8",
    );
    return {
      interactionId: `int_lyria_${id}`,
      audioBuffer: payload,
      mimeType: "audio/mpeg",
      songPlan: `[0:00-0:30] Intro\n[0:30-1:30] Theme #${id}`,
      costUsd: calculateLyriaCostUsd(),
    };
  }

  async generateImage(params: GenerateImageParams): Promise<GeneratedImageResult> {
    this.imageCalls.push(params);
    const id = ++this.counter;
    const usage = {
      inputTokens: 2000,
      cachedTokens: 0,
      outputTokens: 1120,
      thoughtTokens: 200,
      imageOutputTokens: 1120,
    };
    return {
      interactionId: `int_img_${id}`,
      imageBuffer: Buffer.from(`PNG-MOCK-IMAGE-${id}`, "utf8"),
      mimeType: "image/png",
      usage,
      costUsd: calculateImageCostUsd(usage),
    };
  }
}

function makeTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "resonare-test-"));
}

test("API workflow: analyze, async 202 generate, 409 lock, multi-turn chaining, branching, range streaming, delete cleanup, and persistent cost ledger", async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: null, geminiApiKey: "mock-key" },
    provider,
  });
  t.after(() => resonare.close());

  // 1. Create scene
  const longChapter = (
    "Chapter One: " + "Rain drummed against the observatory glass. ".repeat(120)
  ).trim();
  const createRes = await resonare.app.request("/api/scenes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Observatory Rain",
      sceneText: longChapter,
      direction: "Nocturnal strings",
      minSeconds: 60,
      maxSeconds: 210,
      vocalMode: "instrumental",
    }),
  });
  assert.equal(createRes.status, 201);
  const { scene: created } = (await createRes.json()) as { scene: { id: string; title: string } };

  // 2. Preview Direction (gemini-helium receives full chapter unsliced)
  const analyzeRes = await resonare.app.request(`/api/scenes/${created.id}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(analyzeRes.status, 200);
  assert.equal(provider.analyzeCalls.length, 1);
  assert.equal(provider.analyzeCalls[0].sceneText, longChapter);

  // 3. Async Generate (returns 202 immediately, rejects concurrent duplicate with 409)
  const gate = createDeferred<void>();
  provider.nextGate = gate;

  const genRes = await resonare.app.request(`/api/scenes/${created.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(genRes.status, 202);
  const genBody = (await genRes.json()) as { scene: { status: string } };
  assert.equal(genBody.scene.status, "generating");

  // Concurrent duplicate generate rejected with 409, while parallel artwork call succeeds!
  const dupRes = await resonare.app.request(`/api/scenes/${created.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(dupRes.status, 409);

  // Parallel artwork generation while music generation is still in flight (v1)
  const imgGenRes = await resonare.app.request(`/api/scenes/${created.id}/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(imgGenRes.status, 200);
  const { scene: sceneWithImg, image: imgV1 } = (await imgGenRes.json()) as {
    scene: {
      status: string;
      image: { id: string; version: number; filename: string; costUsd: number } | null;
      images: Array<{ id: string; version: number; filename: string; costUsd: number }>;
    };
    image: { id: string; version: number; filename: string; costUsd: number };
  };
  assert.equal(sceneWithImg.status, "generating");
  assert.ok(sceneWithImg.image);
  assert.equal(imgV1.version, 1);
  assert.equal(sceneWithImg.images.length, 1);
  assert.equal(sceneWithImg.image.costUsd, 0.0381);
  const imgV1DiskPath = path.join(dir, "images", imgV1.filename);
  assert.equal(existsSync(imgV1DiskPath), true);

  // Generate second artwork take (v2) — must preserve v1 in history and on disk
  const imgGen2Res = await resonare.app.request(`/api/scenes/${created.id}/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(imgGen2Res.status, 200);
  const { scene: sceneWith2Imgs, image: imgV2 } = (await imgGen2Res.json()) as {
    scene: {
      activeImageId: string | null;
      images: Array<{ id: string; version: number; filename: string }>;
    };
    image: { id: string; version: number; filename: string };
  };
  assert.equal(imgV2.version, 2);
  assert.equal(sceneWith2Imgs.activeImageId, imgV2.id);
  assert.equal(sceneWith2Imgs.images.length, 2);
  const imgV2DiskPath = path.join(dir, "images", imgV2.filename);
  assert.equal(existsSync(imgV1DiskPath), true);
  assert.equal(existsSync(imgV2DiskPath), true);

  // Finish take v1
  gate.resolve();
  await resonare.waitForPendingJobs();

  const afterV1Res = await resonare.app.request(`/api/scenes/${created.id}`);
  const { scene: afterV1 } = (await afterV1Res.json()) as {
    scene: {
      status: string;
      takes: Array<{
        id: string;
        version: number;
        parentTakeId: string | null;
        interactionId: string;
        audioFilename: string;
        costUsd: number;
      }>;
    };
  };
  assert.equal(afterV1.status, "idle");
  assert.equal(afterV1.takes.length, 1);
  const v1 = afterV1.takes[0];
  assert.equal(v1.version, 1);
  assert.equal(v1.parentTakeId, null);
  assert.equal(v1.audioFilename, `${created.id}-${v1.id}.mp3`);
  assert.equal(v1.costUsd, 0.1);
  assert.equal(existsSync(path.join(dir, "audio", v1.audioFilename)), true);

  // 4. Multi-turn iterative edit (v1 -> v2 via previous_interaction_id)
  const editV2Res = await resonare.app.request(`/api/scenes/${created.id}/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      instruction: "From 0:45 to 1:10, drop percussion and bring in solo cello",
    }),
  });
  assert.equal(editV2Res.status, 202);
  await resonare.waitForPendingJobs();

  assert.equal(provider.musicCalls.length, 2);
  assert.equal(provider.musicCalls[1].previousInteractionId, v1.interactionId);

  const afterV2Res = await resonare.app.request(`/api/scenes/${created.id}`);
  const { scene: afterV2 } = (await afterV2Res.json()) as {
    scene: {
      takes: Array<{ id: string; version: number; parentTakeId: string | null; interactionId: string }>;
    };
  };
  assert.equal(afterV2.takes.length, 2);
  const v2 = afterV2.takes[1];
  assert.equal(v2.version, 2);
  assert.equal(v2.parentTakeId, v1.id);

  // 5. Branching edit directly from v1 (instead of v2)
  const branchV3Res = await resonare.app.request(`/api/scenes/${created.id}/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      instruction: "Keep the piano solo throughout the bridge",
      baseTakeId: v1.id,
    }),
  });
  assert.equal(branchV3Res.status, 202);
  await resonare.waitForPendingJobs();

  assert.equal(provider.musicCalls.length, 3);
  assert.equal(provider.musicCalls[2].previousInteractionId, v1.interactionId);

  const afterV3Res = await resonare.app.request(`/api/scenes/${created.id}`);
  const { scene: afterV3 } = (await afterV3Res.json()) as {
    scene: {
      takes: Array<{
        id: string;
        version: number;
        parentTakeId: string | null;
        audioFilename: string;
      }>;
    };
  };
  assert.equal(afterV3.takes.length, 3);
  assert.equal(afterV3.takes[2].version, 3);
  assert.equal(afterV3.takes[2].parentTakeId, v1.id);

  // 6. Byte-range streaming (200, 206 Partial Content, suffix range, 416, download)
  const audioUrl = `/api/scenes/${created.id}/takes/${v1.id}/audio`;
  const fullRes = await resonare.app.request(audioUrl);
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get("accept-ranges"), "bytes");
  assert.equal(fullRes.headers.get("content-type"), "audio/mpeg");
  const fullText = await fullRes.text();
  assert.ok(fullText.startsWith("ID3-MOCK-MP3-TAKE-"));

  const partialRes = await resonare.app.request(audioUrl, {
    headers: { Range: "bytes=0-11" },
  });
  assert.equal(partialRes.status, 206);
  assert.equal(partialRes.headers.get("content-range"), `bytes 0-11/${fullText.length}`);
  assert.equal(partialRes.headers.get("content-length"), "12");
  assert.equal(await partialRes.text(), fullText.slice(0, 12));

  const suffixRes = await resonare.app.request(audioUrl, {
    headers: { Range: "bytes=-6" },
  });
  assert.equal(suffixRes.status, 206);
  assert.equal(await suffixRes.text(), fullText.slice(-6));

  const badRangeRes = await resonare.app.request(audioUrl, {
    headers: { Range: "bytes=999999-" },
  });
  assert.equal(badRangeRes.status, 416);

  const dlRes = await resonare.app.request(`${audioUrl}?download=1`);
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers.get("content-disposition") ?? "", /attachment; filename="observatory-rain-v1\.mp3"/);

  // 6b. Versioned scene artwork serving & per-take deletion
  const imgFetchV1Res = await resonare.app.request(`/api/scenes/${created.id}/images/${imgV1.id}`);
  assert.equal(imgFetchV1Res.status, 200);
  assert.equal(imgFetchV1Res.headers.get("content-type"), "image/png");
  assert.match(await imgFetchV1Res.text(), /^PNG-MOCK-IMAGE-/);

  const imgFetchV2Dl = await resonare.app.request(
    `/api/scenes/${created.id}/images/${imgV2.id}?download=1`,
  );
  assert.equal(imgFetchV2Dl.status, 200);
  assert.match(
    imgFetchV2Dl.headers.get("content-disposition") ?? "",
    /attachment; filename="observatory-rain-art-v2\.png"/,
  );

  // Delete artwork v1 -> v1 unlinked, v2 remains active
  const delImgV1Res = await resonare.app.request(`/api/scenes/${created.id}/images/${imgV1.id}`, {
    method: "DELETE",
  });
  assert.equal(delImgV1Res.status, 200);
  assert.equal(existsSync(imgV1DiskPath), false);
  assert.equal(existsSync(imgV2DiskPath), true);
  const imgActiveRes = await resonare.app.request(`/api/scenes/${created.id}/image`);
  assert.equal(imgActiveRes.status, 200);

  // 7. Cost Ledger check before and after deleting scene (both estimated max and real cost)
  const costsBeforeRes = await resonare.app.request("/api/costs");
  assert.equal(costsBeforeRes.status, 200);
  const costsBefore = (await costsBeforeRes.json()) as {
    totalEstimatedCostUsd: number;
    totalCostUsd: number;
    totalCalls: number;
    byModel: Array<{ model: string; calls: number; estimatedCostUsd: number; costUsd: number }>;
    byScene: Array<{ sceneId: string | null; deleted: boolean; costUsd: number }>;
  };
  // 1 gemini-4-neon analyze ($0.051) + 3 lyria songs ($0.30) + 2 images ($0.0762) = $0.4272
  assert.equal(costsBefore.totalCalls, 6);
  assert.equal(costsBefore.totalCostUsd, 0.4272);
  assert.ok(costsBefore.totalEstimatedCostUsd > 0.37);

  const csvRes = await resonare.app.request("/api/costs?format=csv");
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/);
  const csvBody = await csvRes.text();
  assert.match(csvBody, /estimated_cost_usd,cost_usd/);
  assert.match(csvBody, /lyria-4/);
  assert.match(csvBody, /gemini-4-neon/);
  assert.match(csvBody, /gemini-nano-banana-2\.1/);

  // 8. Delete scene -> audio & remaining image files cleaned up on disk, cost history preserved!
  const v1Path = path.join(dir, "audio", v1.audioFilename);
  const v3Path = path.join(dir, "audio", afterV3.takes[2].audioFilename);
  const delRes = await resonare.app.request(`/api/scenes/${created.id}`, { method: "DELETE" });
  assert.equal(delRes.status, 200);
  assert.equal(existsSync(v1Path), false);
  assert.equal(existsSync(v3Path), false);
  assert.equal(existsSync(imgV2DiskPath), false);

  const costsAfterRes = await resonare.app.request("/api/costs");
  const costsAfter = (await costsAfterRes.json()) as {
    totalCostUsd: number;
    byScene: Array<{ deleted: boolean; sceneTitle: string }>;
  };
  assert.equal(costsAfter.totalCostUsd, 0.4272);
  assert.equal(costsAfter.byScene[0].deleted, true);
  assert.equal(costsAfter.byScene[0].sceneTitle, "Observatory Rain");
});

test("restart recovery: marks in-flight generating scenes as failed when server restarts", (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const dbPath = path.join(dir, "resonare.db");
  const audioDir = path.join(dir, "audio");

  const store1 = new ResonareStore(dbPath, audioDir);
  const scene = store1.createScene({ sceneText: "A lighthouse flickered across the reef." });
  assert.equal(store1.tryBeginJob(scene.id), "started");
  assert.equal(store1.getScene(scene.id)?.status, "generating");
  store1.close();

  // Simulate server restart opening the same SQLite database
  const store2 = new ResonareStore(dbPath, audioDir);
  t.after(() => store2.close());
  const recovered = store2.getScene(scene.id);
  assert.equal(recovered?.status, "failed");
  assert.match(recovered?.lastError ?? "", /restart/i);
});

test("cookie auth: enforces APP_PASSWORD with HttpOnly SameSite=Lax cookie across API and audio streaming", async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: "my-studio-passphrase", geminiApiKey: "mock-key" },
    provider,
  });
  t.after(() => resonare.close());

  // Health & auth status are open (health includes app version)
  const healthRes = await resonare.app.request("/api/health");
  assert.equal(healthRes.status, 200);
  const healthBody = (await healthRes.json()) as { ok: boolean; version: string };
  assert.equal(healthBody.ok, true);
  assert.match(healthBody.version, /^\d+\.\d+\.\d+$/);
  const statusRes = await resonare.app.request("/api/auth/status");
  assert.deepEqual(await statusRes.json(), { authRequired: true, authenticated: false });

  // Unauthenticated API calls blocked
  const unauthScenes = await resonare.app.request("/api/scenes");
  assert.equal(unauthScenes.status, 401);
  const unauthCosts = await resonare.app.request("/api/costs");
  assert.equal(unauthCosts.status, 401);

  // Wrong password rejected
  const badLogin = await resonare.app.request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "wrong" }),
  });
  assert.equal(badLogin.status, 401);

  // Correct password sets HttpOnly; SameSite=Lax cookie
  const goodLogin = await resonare.app.request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "my-studio-passphrase" }),
  });
  assert.equal(goodLogin.status, 200);
  const setCookie = goodLogin.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /resonare_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const cookiePair = setCookie.split(";")[0];

  // Authenticated scene creation, generation, and audio streaming work with the cookie
  const createRes = await resonare.app.request("/api/scenes", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({ sceneText: "Snow fell quietly over the courtyard." }),
  });
  assert.equal(createRes.status, 201);
  const { scene } = (await createRes.json()) as { scene: { id: string } };

  const genRes = await resonare.app.request(`/api/scenes/${scene.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({}),
  });
  assert.equal(genRes.status, 202);
  await resonare.waitForPendingJobs();

  const fetched = (await (
    await resonare.app.request(`/api/scenes/${scene.id}`, {
      headers: { Cookie: cookiePair },
    })
  ).json()) as { scene: { takes: Array<{ id: string }> } };
  const takeId = fetched.scene.takes[0].id;

  // Audio endpoint blocks unauthenticated and allows cookie-authenticated range requests
  const unauthAudio = await resonare.app.request(`/api/scenes/${scene.id}/takes/${takeId}/audio`);
  assert.equal(unauthAudio.status, 401);

  const authAudio = await resonare.app.request(`/api/scenes/${scene.id}/takes/${takeId}/audio`, {
    headers: { Cookie: cookiePair, Range: "bytes=0-7" },
  });
  assert.equal(authAudio.status, 206);

  // Logout clears cookie
  const logoutRes = await resonare.app.request("/api/auth/logout", {
    method: "POST",
    headers: { Cookie: cookiePair },
  });
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get("set-cookie") ?? "", /Max-Age=0/i);
});

test("public take sharing & social previews: serves unauthenticated read-only take, range audio, OG meta tags, and PNG fallback while keeping studio routes gated", async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: "my-studio-passphrase", geminiApiKey: "mock-key" },
    provider,
  });
  t.after(() => resonare.close());

  const loginRes = await resonare.app.request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "my-studio-passphrase" }),
  });
  const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

  const createRes = await resonare.app.request("/api/scenes", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({
      title: "Midnight Courtyard",
      sceneText: "Snow fell quietly over the empty stone courtyard.",
      vocalMode: "instrumental",
    }),
  });
  const { scene } = (await createRes.json()) as { scene: { id: string } };

  await resonare.app.request(`/api/scenes/${scene.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({}),
  });
  await resonare.waitForPendingJobs();

  const detail = (await (
    await resonare.app.request(`/api/scenes/${scene.id}`, { headers: { Cookie: cookiePair } })
  ).json()) as { scene: { takes: Array<{ id: string; version: number }> } };
  const take = detail.scene.takes[0];

  // Unauthenticated public JSON endpoint exposes only safe fields
  const shareRes = await resonare.app.request(`/api/public/share/${scene.id}/${take.id}`);
  assert.equal(shareRes.status, 200);
  const { share } = (await shareRes.json()) as {
    share: Record<string, unknown> & {
      sceneTitle: string;
      take: Record<string, unknown> & { id: string; version: number };
      audioUrl: string;
      imageUrl: string | null;
    };
  };
  assert.equal(share.sceneTitle, "Midnight Courtyard");
  assert.equal(share.sceneText, "Snow fell quietly over the empty stone courtyard.");
  assert.equal(share.take.id, take.id);
  assert.equal(share.take.version, 1);
  assert.equal("totalCostUsd" in share, false);
  assert.equal("costUsd" in share.take, false);
  assert.equal("interactionId" in share.take, false);
  assert.equal(share.imageUrl, null);

  // Studio endpoints stay gated (401)
  assert.equal((await resonare.app.request("/api/scenes")).status, 401);
  assert.equal((await resonare.app.request(`/api/scenes/${scene.id}/takes/${take.id}/audio`)).status, 401);

  // Public audio streaming supports 206 byte ranges and download without auth
  const pubRange = await resonare.app.request(share.audioUrl, {
    headers: { Range: "bytes=0-9" },
  });
  assert.equal(pubRange.status, 206);
  assert.equal(pubRange.headers.get("content-length"), "10");

  // Default fallback OG image is a valid 1200x630 PNG before artwork exists (GET and HEAD both work unauthenticated)
  const fallbackOgHead = await resonare.app.request(
    `/api/public/share/${scene.id}/${take.id}/og-image.png`,
    { method: "HEAD" },
  );
  assert.equal(fallbackOgHead.status, 200);
  assert.equal(fallbackOgHead.headers.get("content-type"), "image/png");

  const fallbackOg = await resonare.app.request(
    `/api/public/share/${scene.id}/${take.id}/og-image.png`,
  );
  assert.equal(fallbackOg.status, 200);
  assert.equal(fallbackOg.headers.get("content-type"), "image/png");
  const ogBuf = Buffer.from(await fallbackOg.arrayBuffer());
  assert.equal(ogBuf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(ogBuf.readUInt32BE(16), 1200);
  assert.equal(ogBuf.readUInt32BE(20), 630);

  // Share page HTML injects dynamic Open Graph + Twitter Card tags with forwarded HTTPS origin
  const sharePage = await resonare.app.request(`/s/${scene.id}/${take.id}`, {
    headers: { "x-forwarded-proto": "https", host: "resonare.jawand.dev" },
  });
  assert.equal(sharePage.status, 200);
  const html = await sharePage.text();
  assert.match(html, /<title>Midnight Courtyard · v1 \| Resonare<\/title>/);
  assert.match(html, /property="og:type" content="music\.song"/);
  assert.match(html, /property="og:title" content="Midnight Courtyard · v1 \| Resonare"/);
  assert.match(
    html,
    new RegExp(
      `property="og:image" content="https://resonare\\.jawand\\.dev/api/public/share/${scene.id}/${take.id}/og-image\\.png"`,
    ),
  );
  assert.match(html, /property="og:image:secure_url"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);

  // Query-param studio URL also injects social preview meta tags
  const querySharePage = await resonare.app.request(`/?scene=${scene.id}&take=${take.id}`, {
    headers: { "x-forwarded-proto": "https", host: "resonare.jawand.dev" },
  });
  assert.equal(querySharePage.status, 200);
  assert.match(
    await querySharePage.text(),
    /property="og:title" content="Midnight Courtyard · v1 \| Resonare"/,
  );

  // Once artwork is generated, public og-image serves the scene artwork for both GET and HEAD
  const imgRes = await resonare.app.request(`/api/scenes/${scene.id}/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookiePair },
    body: JSON.stringify({}),
  });
  assert.equal(imgRes.status, 200);
  const artOgHead = await resonare.app.request(
    `/api/public/share/${scene.id}/${take.id}/og-image.png`,
    { method: "HEAD" },
  );
  assert.equal(artOgHead.status, 200);
  const artOg = await resonare.app.request(`/api/public/share/${scene.id}/${take.id}/og-image.png`);
  assert.equal(artOg.status, 200);
  assert.match(await artOg.text(), /^PNG-MOCK-IMAGE-/);

  // Unknown take returns 404
  assert.equal(
    (await resonare.app.request(`/api/public/share/${scene.id}/tk_nonexistent`)).status,
    404,
  );
});

test("phase 2 flags, audioMode decision (score/ambience/silence), and thematic chunking storyboard", async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: null, geminiApiKey: "mock-key" },
    provider,
  });
  t.after(() => resonare.close());

  // 1. Flags API defaults and runtime toggling
  const flagsRes = await resonare.app.request("/api/flags");
  assert.equal(flagsRes.status, 200);
  const flagsJson = (await flagsRes.json()) as {
    flags: { referenceStory: boolean };
  };
  assert.equal(flagsJson.flags.referenceStory, true);

  // Create scene
  const createRes = await resonare.app.request("/api/scenes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Zenith Empire Ch. 1",
      sceneText: "Dawn at the base of the soaring mountains...\n\n* * *\n\nDusk settled...",
    }),
  });
  const { scene } = (await createRes.json()) as { scene: { id: string } };

  // 2. Audio Decision: Ambience recommendation + non-musical soundbed prompt
  provider.nextRecommendedAudioMode = "ambience";
  const analyzeAmbRes = await resonare.app.request(`/api/scenes/${scene.id}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(analyzeAmbRes.status, 200);
  const { scene: ambScene } = (await analyzeAmbRes.json()) as { scene: { audioMode: string } };
  assert.equal(ambScene.audioMode, "ambience");

  const genAmbRes = await resonare.app.request(`/api/scenes/${scene.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(genAmbRes.status, 202);
  await resonare.waitForPendingJobs();
  assert.match(provider.musicCalls[0].prompt, /ultra-minimal, crystal-clear atmospheric instrumental underscore/i);
  assert.match(provider.musicCalls[0].prompt, /helicopter rotor thrum/);

  // 3. Audio Decision: Silence blocks $0.10 Lyria call cleanly (400)
  const silencePatch = await resonare.app.request(`/api/scenes/${scene.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audioMode: "silence" }),
  });
  assert.equal(silencePatch.status, 200);
  const silenceGen = await resonare.app.request(`/api/scenes/${scene.id}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(silenceGen.status, 400);
  assert.equal(provider.musicCalls.length, 1);

  // 4. Thematic Chunking splits into 3 beats (ambience, score, silence)
  const chunkRes = await resonare.app.request(`/api/scenes/${scene.id}/chunk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(chunkRes.status, 200);
  const { scene: chunked } = (await chunkRes.json()) as {
    scene: {
      segments: Array<{ id: string; title: string; audioMode: string; takes: Array<{ id: string }>; images: Array<{ id: string; filename: string }> }>;
    };
  };
  assert.equal(chunked.segments.length, 3);
  assert.equal(chunked.segments[0].audioMode, "ambience");
  assert.equal(chunked.segments[1].audioMode, "score");
  assert.equal(chunked.segments[2].audioMode, "silence");

  // Silent beat rejects audio generation (400)
  const silentBeatGen = await resonare.app.request(
    `/api/scenes/${scene.id}/segments/${chunked.segments[2].id}/generate`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
  );
  assert.equal(silentBeatGen.status, 400);

  // Generate All (with art) queues ONLY the 2 non-silent audio beats + all 3 beat artworks
  const genAllRes = await resonare.app.request(`/api/scenes/${scene.id}/segments/generate-all`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ includeArt: true }),
  });
  assert.equal(genAllRes.status, 202);
  const genAllBody = (await genAllRes.json()) as { queuedAudio: number; queuedArt: number };
  assert.equal(genAllBody.queuedAudio, 2);
  assert.equal(genAllBody.queuedArt, 3);
  await resonare.waitForPendingJobs();

  const afterAll = (await (await resonare.app.request(`/api/scenes/${scene.id}`)).json()) as {
    scene: {
      segments: Array<{
        id: string;
        title: string;
        takes: Array<{ id: string; audioFilename: string }>;
        images: Array<{ id: string; filename: string }>;
      }>;
    };
  };
  assert.equal(afterAll.scene.segments[0].takes.length, 1);
  assert.equal(afterAll.scene.segments[1].takes.length, 1);
  assert.equal(afterAll.scene.segments[2].takes.length, 0);
  assert.equal(afterAll.scene.segments[0].images.length, 1);
  assert.equal(afterAll.scene.segments[1].images.length, 1);
  assert.equal(afterAll.scene.segments[2].images.length, 1);

  // Beat take can be shared publicly with its own beat excerpt and artwork!
  const beatTake = afterAll.scene.segments[0].takes[0];
  const beatShareRes = await resonare.app.request(
    `/api/public/share/${scene.id}/${beatTake.id}`,
  );
  assert.equal(beatShareRes.status, 200);
  const { share: beatShare } = (await beatShareRes.json()) as {
    share: { segmentTitle: string; sceneText: string; audioMode: string; imageUrl: string | null };
  };
  assert.equal(beatShare.segmentTitle, "#1 Dawn Logging Camp");
  assert.match(beatShare.sceneText, /blade of cold air/);
  assert.equal(beatShare.audioMode, "ambience");
  assert.ok(beatShare.imageUrl);

  // Clearing segments removes segment audio & image files from disk cleanly
  const beatAudioPath = path.join(dir, "audio", beatTake.audioFilename);
  const beatImgPath = path.join(dir, "images", afterAll.scene.segments[0].images[0].filename);
  assert.equal(existsSync(beatAudioPath), true);
  assert.equal(existsSync(beatImgPath), true);

  const clearRes = await resonare.app.request(`/api/scenes/${scene.id}/segments`, {
    method: "DELETE",
  });
  assert.equal(clearRes.status, 200);
  assert.equal(existsSync(beatAudioPath), false);
  assert.equal(existsSync(beatImgPath), false);

  // 5. Reference story chapters (Cold Relay + Zenith Empire) import and flag gating
  const refListRes = await resonare.app.request("/api/reference-stories");
  assert.equal(refListRes.status, 200);
  const { chapters } = (await refListRes.json()) as {
    chapters: Array<{ slug: string; title: string; wordCount: number }>;
  };
  assert.equal(chapters.length, 3);
  assert.equal(chapters[0].slug, "cold-relay-ch-1");
  assert.ok(chapters[0].wordCount > 1000);

  const importRes = await resonare.app.request("/api/reference-stories/cold-relay-ch-1/import", {
    method: "POST",
  });
  assert.equal(importRes.status, 201);
  const { scene: imported } = (await importRes.json()) as {
    scene: { id: string; title: string; sceneText: string };
  };
  assert.match(imported.title, /Cold Relay: Chapter 1: Dead Cable/);
  assert.match(imported.sceneText, /Nora/);

  await resonare.app.request("/api/flags", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ referenceStory: false }),
  });
  assert.equal((await resonare.app.request("/api/reference-stories")).status, 404);
});

test("v2.0 Books -> Chapters -> Scenes automated pipeline, selective end-of-scene images, and Bearer management API", async (t) => {
  const dir = makeTempDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: "my-studio-passphrase", geminiApiKey: "mock-key" },
    provider,
  });
  t.after(() => resonare.close());

  const bearerHeaders = {
    "Content-Type": "application/json",
    Authorization: "Bearer my-studio-passphrase",
  };

  // Public read-only books listing is open without passphrase; writes & costs require auth (401)
  assert.equal((await resonare.app.request("/api/books")).status, 200);
  assert.equal(
    (
      await resonare.app.request("/api/books", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Unauthorized Book" }),
      })
    ).status,
    401,
  );
  assert.equal((await resonare.app.request("/api/costs")).status, 401);

  // Create book calibrated to 400 WPM via Bearer API
  const bookRes = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "Zenith Empire", author: "JawandS", readingWpm: 400 }),
  });
  assert.equal(bookRes.status, 201);
  const { book } = (await bookRes.json()) as { book: { id: string; readingWpm: number } };
  assert.equal(book.readingWpm, 400);

  // Add a full chapter -> returns 202 and runs full automated pipeline (split + audio + selective images)
  const chRes = await resonare.app.request(`/api/books/${book.id}/chapters`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "Chapter 1: Another Dawn",
      text: "Dawn on the ridge...\n\n* * *\n\nLanterns in the square...\n\n* * *\n\nRygar arrived.",
      kind: "chapter",
    }),
  });
  assert.equal(chRes.status, 202);
  const { chapter: queued } = (await chRes.json()) as { chapter: { id: string } };

  await resonare.waitForPendingJobs();

  const readyRes = await resonare.app.request(`/api/chapters/${queued.id}`, {
    headers: bearerHeaders,
  });
  assert.equal(readyRes.status, 200);
  const { chapter } = (await readyRes.json()) as {
    chapter: {
      status: string;
      scenes: Array<{
        id: string;
        audioMode: string;
        needsImage: boolean;
        audioStatus: string;
        imageStatus: string;
        audioTake: { id: string; audioFilename: string } | null;
        imageTake: { id: string; filename: string } | null;
      }>;
    };
  };

  assert.equal(chapter.status, "ready");
  assert.equal(chapter.scenes.length, 3);

  // Scene 1: ambience + needsImage=true -> both ready
  assert.equal(chapter.scenes[0].audioMode, "ambience");
  assert.equal(chapter.scenes[0].audioStatus, "ready");
  assert.equal(chapter.scenes[0].imageStatus, "ready");
  assert.ok(chapter.scenes[0].audioTake);
  assert.ok(chapter.scenes[0].imageTake);

  // Scene 2: score + needsImage=false -> audio ready, image skipped!
  assert.equal(chapter.scenes[1].audioMode, "score");
  assert.equal(chapter.scenes[1].audioStatus, "ready");
  assert.equal(chapter.scenes[1].imageStatus, "skipped");
  assert.equal(chapter.scenes[1].imageTake, null);

  // Scene 3: silence + needsImage=true -> audio skipped, image ready!
  assert.equal(chapter.scenes[2].audioMode, "silence");
  assert.equal(chapter.scenes[2].audioStatus, "skipped");
  assert.equal(chapter.scenes[2].audioTake, null);
  assert.equal(chapter.scenes[2].imageStatus, "ready");
  assert.ok(chapter.scenes[2].imageTake);

  // Book Art Style + Character Visual IDs + Chronological States were extracted & injected cleanly
  const charsRes = await resonare.app.request(`/api/books/${book.id}/characters`);
  assert.equal(charsRes.status, 200);
  const { characters } = (await charsRes.json()) as {
    characters: Array<{
      id: string;
      name: string;
      visualProfile: string;
      states: Array<{ stateLabel: string; appearanceDelta: string }>;
    }>;
  };
  assert.equal(characters.length, 2);
  const cassian = characters.find((c) => c.name === "Cassian Graves" && c.id.startsWith("chr_"));
  const rygar = characters.find((c) => c.name === "Corporal Rygar");
  assert.ok(cassian);
  assert.ok(rygar);
  assert.ok(cassian.states.length >= 2);
  assert.ok(provider.imageCalls.length >= 2);
  // Scene 1 (environment focus) uses atmospheric landscape framing instead of character close-up
  assert.match(provider.imageCalls[0].prompt, /MANDATORY BOOK ART STYLE/);
  assert.match(provider.imageCalls[0].prompt, /COMPOSITION FOCUS \(ENVIRONMENT \/ ATMOSPHERE\)/);
  // Scene 3 (character focus) includes both core identity and current story-time state
  assert.match(provider.imageCalls[1].prompt, /Corporal Rygar/);
  assert.match(provider.imageCalls[1].prompt, /Arrival at the Well/);

  // Public unauthenticated readers can read full infinite-scroll book bundle, chapters, audio (206), artwork (200), and OG previews
  const publicBookReadRes = await resonare.app.request(`/api/books/${book.id}/read`);
  assert.equal(publicBookReadRes.status, 200);
  const readBundle = (await publicBookReadRes.json()) as {
    book: { id: string; title: string };
    chapters: Array<{ id: string; scenes: Array<{ id: string }> }>;
  };
  assert.equal(readBundle.book.id, book.id);
  assert.equal(readBundle.chapters.length, 1);
  assert.equal(readBundle.chapters[0].scenes.length, 3);

  const chapterOgHtml = await (
    await resonare.app.request(`/?book=${book.id}&chapter=${queued.id}`, {
      headers: { "x-forwarded-proto": "https", host: "resonare.jawand.dev" },
    })
  ).text();
  assert.match(chapterOgHtml, /property="og:title" content="Zenith Empire: Chapter 1: Another Dawn \| Resonare"/);
  assert.match(chapterOgHtml, new RegExp(`/api/public/chapter/${queued.id}/og-image\\.png`));
  assert.match(chapterOgHtml, /name="twitter:card" content="summary_large_image"/);

  const rootOgHtml = await (
    await resonare.app.request("/", {
      headers: { "x-forwarded-proto": "https", host: "resonare.jawand.dev" },
    })
  ).text();
  assert.match(rootOgHtml, /property="og:title" content="Zenith Empire by JawandS \| Resonare"/);
  assert.match(rootOgHtml, new RegExp(`/api/public/book/${book.id}/og-image\\.png`));

  const chOgHead = await resonare.app.request(`/api/public/chapter/${queued.id}/og-image.png`, {
    method: "HEAD",
  });
  assert.equal(chOgHead.status, 200);
  const chOgGet = await resonare.app.request(`/api/public/chapter/${queued.id}/og-image.png`);
  assert.equal(chOgGet.status, 200);
  assert.match(await chOgGet.text(), /^PNG-MOCK-IMAGE-/);

  const publicChapterRes = await resonare.app.request(`/api/chapters/${queued.id}`);
  assert.equal(publicChapterRes.status, 200);

  const audioRange = await resonare.app.request(
    `/api/chapter-scenes/${chapter.scenes[0].id}/audio/${chapter.scenes[0].audioTake!.id}`,
    { headers: { Range: "bytes=0-7" } },
  );
  assert.equal(audioRange.status, 206);
  assert.equal(audioRange.headers.get("content-length"), "8");

  const imgServe = await resonare.app.request(
    `/api/chapter-scenes/${chapter.scenes[0].id}/image/${chapter.scenes[0].imageTake!.id}`,
  );
  assert.equal(imgServe.status, 200);

  // Book category supports promoted vs test shelf organization
  const catPatch = await resonare.app.request(`/api/books/${book.id}`, {
    method: "PATCH",
    headers: bearerHeaders,
    body: JSON.stringify({ category: "test" }),
  });
  assert.equal(catPatch.status, 200);
  const { book: testBook } = (await catPatch.json()) as { book: { category: string } };
  assert.equal(testBook.category, "test");

  // Reset book context wipes artStyle, musicalPalette, characters, and storySummary while preserving chapters
  const resetRes = await resonare.app.request(`/api/books/${book.id}/reset-context`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ reproduce: false }),
  });
  assert.equal(resetRes.status, 200);
  const { book: afterReset } = (await resetRes.json()) as {
    book: { artStyle: string; musicalPalette: string; characters: unknown[]; chapters: unknown[] };
  };
  assert.equal(afterReset.artStyle, "");
  assert.equal(afterReset.musicalPalette, "");
  assert.equal(afterReset.characters.length, 0);
  assert.equal(afterReset.chapters.length, 1);

  // Delete book cleans up all scene audio and image files on disk
  const audioDisk = path.join(dir, "audio", chapter.scenes[0].audioTake!.audioFilename);
  const imgDisk = path.join(dir, "images", chapter.scenes[0].imageTake!.filename);
  assert.equal(existsSync(audioDisk), true);
  assert.equal(existsSync(imgDisk), true);

  const delBook = await resonare.app.request(`/api/books/${book.id}`, {
    method: "DELETE",
    headers: bearerHeaders,
  });
  assert.equal(delBook.status, 200);
  assert.equal(existsSync(audioDisk), false);
  assert.equal(existsSync(imgDisk), false);
});

test("series CRUD, public reads, cross-book context continuity, and safe unlink on delete", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "resonare-series-test-"));
  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: "purple phoenix", geminiApiKey: "mock-key" },
    provider,
  });

  t.after(() => {
    resonare.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const bearerHeaders = {
    Authorization: "Bearer purple phoenix",
    "Content-Type": "application/json",
  };

  // Unauthenticated series write rejected; public read allowed
  const unauthCreate = await resonare.app.request("/api/series", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "The Zenith Chronicles" }),
  });
  assert.equal(unauthCreate.status, 401);

  const createSeriesRes = await resonare.app.request("/api/series", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "The Zenith Chronicles",
      author: "JawandS",
      synopsis: "An alpine frontier empire under creeping stillness.",
    }),
  });
  assert.equal(createSeriesRes.status, 201);
  const { series } = (await createSeriesRes.json()) as {
    series: { id: string; title: string; category: string; bookCount: number };
  };
  assert.equal(series.title, "The Zenith Chronicles");
  assert.equal(series.category, "promoted");
  assert.equal(series.bookCount, 0);

  // Public GET /api/series and /api/series/:id work without auth
  const pubList = await resonare.app.request("/api/series");
  assert.equal(pubList.status, 200);
  const { series: pubSeriesList } = (await pubList.json()) as { series: Array<{ id: string }> };
  assert.equal(pubSeriesList.length, 1);
  assert.equal(pubSeriesList[0].id, series.id);

  // Reject unknown seriesId on book creation
  const badBook = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "Orphan", seriesId: "ser_nonexistent" }),
  });
  assert.equal(badBook.status, 400);

  // Create Book 1 and Book 2 in the series -> auto-assigned positions 1 and 2
  const b1Res = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "Book One: Ash Ridge", seriesId: series.id }),
  });
  assert.equal(b1Res.status, 201);
  const { book: book1 } = (await b1Res.json()) as {
    book: { id: string; seriesId: string | null; seriesTitle: string | null; seriesPosition: number | null };
  };
  assert.equal(book1.seriesId, series.id);
  assert.equal(book1.seriesTitle, "The Zenith Chronicles");
  assert.equal(book1.seriesPosition, 1);

  const b2Res = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "Book Two: Salt Harbor", seriesId: series.id }),
  });
  assert.equal(b2Res.status, 201);
  const { book: book2 } = (await b2Res.json()) as {
    book: { id: string; seriesPosition: number | null };
  };
  assert.equal(book2.seriesPosition, 2);

  // Produce Book 1 Chapter 1 -> populates series artStyle, musicalPalette, and character portrait anchor
  const ch1Res = await resonare.app.request(`/api/books/${book1.id}/chapters`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "Chapter 1: Another Dawn",
      text: "Dawn at the base of the soaring mountains.\n\n* * *\n\nCorporal Rygar emerged from the twilight.",
      autoProduce: true,
    }),
  });
  assert.equal(ch1Res.status, 202);
  await resonare.waitForPendingJobs();

  const serAfterB1 = await resonare.app.request(`/api/series/${series.id}`);
  assert.equal(serAfterB1.status, 200);
  const { series: populatedSeries } = (await serAfterB1.json()) as {
    series: { artStyle: string; musicalPalette: string; books: Array<{ id: string }> };
  };
  assert.match(populatedSeries.artStyle, /Painterly atmospheric realism/);
  assert.match(populatedSeries.musicalPalette, /European chamber strings/);
  assert.equal(populatedSeries.books.length, 2);

  // Produce Book 2 Chapter 1 -> inherits series artStyle, musicalPalette, Book 1 prior digest, and Book 1 character portrait
  const imgCallsBeforeB2 = provider.imageCalls.length;
  const ch2Res = await resonare.app.request(`/api/books/${book2.id}/chapters`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "Chapter 1: The Harbor Gate",
      text: "Winter fog clung to the harbor piers.\n\n* * *\n\nCorporal Rygar stepped out of the salt mist.",
      autoProduce: true,
    }),
  });
  assert.equal(ch2Res.status, 202);
  await resonare.waitForPendingJobs();

  const b2ChunkCall = provider.chunkCalls[1];
  assert.ok(b2ChunkCall);
  assert.match(b2ChunkCall.existingArtStyle ?? "", /Painterly atmospheric realism/);
  assert.match(b2ChunkCall.existingMusicalPalette ?? "", /European chamber strings/);
  assert.ok(
    (b2ChunkCall.existingCharacters ?? []).some((c) => c.name === "Corporal Rygar"),
    "Book 2 inherits Book 1 characters",
  );
  assert.ok(
    (b2ChunkCall.priorChapters ?? []).some((pc) => pc.title.includes("Book One: Ash Ridge")),
    "Book 2 receives Book 1 story & ending-tone digest",
  );

  // Book 2 character illustration locks likeness using Book 1's generated portrait reference
  const b2ImageCalls = provider.imageCalls.slice(imgCallsBeforeB2);
  assert.ok(
    b2ImageCalls.some((call) => (call.referenceImages?.length ?? 0) > 0),
    "Book 2 character scene passes Book 1 portrait reference image",
  );

  // BookReadBundle exposes nextBook / prevBook links, series continuity digests, and exact scene prompts
  const readB1Res = await resonare.app.request(`/api/books/${book1.id}/read`);
  assert.equal(readB1Res.status, 200);
  const readB1 = (await readB1Res.json()) as {
    series?: {
      id: string;
      books: Array<{ id: string }>;
      nextBook?: { id: string; seriesPosition: number } | null;
      prevBook?: unknown;
    };
    chapters: Array<{
      storySummary: string;
      endingTone: string;
      scenes: Array<{
        audioTake: { prompt: string; songPlan: string } | null;
        imageTake: { prompt: string } | null;
      }>;
    }>;
  };
  assert.equal(readB1.series?.id, series.id);
  assert.equal(readB1.series?.books.length, 2);
  assert.equal(readB1.series?.prevBook, null);
  assert.equal(readB1.series?.nextBook?.id, book2.id);
  assert.equal(readB1.series?.nextBook?.seriesPosition, 2);
  assert.ok(readB1.chapters[0].storySummary.length > 0);
  assert.ok(readB1.chapters[0].endingTone.length > 0);
  assert.ok(readB1.chapters[0].scenes[0].audioTake?.prompt.length);
  assert.ok(readB1.chapters[0].scenes[0].imageTake?.prompt.length);

  const readB2Res = await resonare.app.request(`/api/books/${book2.id}/read`);
  assert.equal(readB2Res.status, 200);
  const readB2 = (await readB2Res.json()) as {
    series?: {
      priorBookDigests: Array<{ bookTitle: string; endingTone: string }>;
      inheritedCharacters: Array<{ name: string }>;
    };
  };
  assert.ok(
    (readB2.series?.priorBookDigests ?? []).some((d) => d.bookTitle.includes("Book One: Ash Ridge")),
  );
  assert.ok(
    (readB2.series?.inheritedCharacters ?? []).some((c) => c.name === "Corporal Rygar"),
  );

  // Moving series to Test syncs member books' category
  const moveSeriesRes = await resonare.app.request(`/api/series/${series.id}`, {
    method: "PATCH",
    headers: bearerHeaders,
    body: JSON.stringify({ category: "test" }),
  });
  assert.equal(moveSeriesRes.status, 200);
  const checkB1AfterMove = (await (await resonare.app.request(`/api/books/${book1.id}`)).json()) as {
    book: { category: string };
  };
  assert.equal(checkB1AfterMove.book.category, "test");

  // Reset series context clears series artStyle & musicalPalette
  const resetSerRes = await resonare.app.request(`/api/series/${series.id}/reset-context`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ includeBooks: false }),
  });
  assert.equal(resetSerRes.status, 200);
  const { series: afterSerReset } = (await resetSerRes.json()) as {
    series: { artStyle: string; musicalPalette: string };
  };
  assert.equal(afterSerReset.artStyle, "");
  assert.equal(afterSerReset.musicalPalette, "");

  // Deleting a series NEVER deletes its books — unlinks them back to standalone
  const delSerRes = await resonare.app.request(`/api/series/${series.id}`, {
    method: "DELETE",
    headers: bearerHeaders,
  });
  assert.equal(delSerRes.status, 200);

  const b1AfterDel = (await (await resonare.app.request(`/api/books/${book1.id}`)).json()) as {
    book: { id: string; seriesId: string | null; seriesPosition: number | null; chapters: unknown[] };
  };
  assert.equal(b1AfterDel.book.id, book1.id);
  assert.equal(b1AfterDel.book.seriesId, null);
  assert.equal(b1AfterDel.book.seriesPosition, null);
  assert.equal(b1AfterDel.book.chapters.length, 1);
});

test("debug highlight comments: public create/list/resolve, included in read bundle, auth-gated delete", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "resonare-comments-test-"));
  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, appPassword: "purple phoenix", geminiApiKey: "mock-key" },
    provider,
  });

  t.after(() => {
    resonare.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const bearerHeaders = {
    Authorization: "Bearer purple phoenix",
    "Content-Type": "application/json",
  };

  const bookRes = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "The Ferryman" }),
  });
  const { book } = (await bookRes.json()) as { book: { id: string } };

  const chRes = await resonare.app.request(`/api/books/${book.id}/chapters`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "Prologue: The Great Silence",
      text: "The hum in the floor vanished.\n\nEvery blue spark went black.",
      autoProduce: false,
    }),
  });
  assert.equal(chRes.status, 201);
  const { chapter } = (await chRes.json()) as { chapter: { id: string } };

  // Unauthenticated shared reviewer (e.g. via ?debug=1 link) can post an anonymous highlighted comment
  const badColorRes = await resonare.app.request(`/api/books/${book.id}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chapterId: chapter.id,
      quote: "hum in the floor vanished",
      body: "Invalid color test",
      color: "javascript:alert(1)",
    }),
  });
  assert.equal(badColorRes.status, 400);

  const createRes = await resonare.app.request(`/api/books/${book.id}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chapterId: chapter.id,
      paragraphIndex: 0,
      startOffset: 4,
      endOffset: 29,
      quote: "hum in the floor vanished",
      body: "Love how abrupt this beat feels.",
      color: "amber",
    }),
  });
  assert.equal(createRes.status, 201);
  const { comment } = (await createRes.json()) as {
    comment: {
      id: string;
      quote: string;
      body: string;
      authorName: string;
      color: string | null;
      resolved: boolean;
    };
  };
  assert.equal(comment.quote, "hum in the floor vanished");
  assert.equal(comment.authorName, "Anonymous");
  assert.equal(comment.color, "amber");
  assert.equal(comment.resolved, false);

  // Global agent endpoint GET /api/comments?status=open&color=amber returns enriched book/chapter context
  const globalOpenRes = await resonare.app.request("/api/comments?status=open&color=amber");
  assert.equal(globalOpenRes.status, 200);
  const globalOpen = (await globalOpenRes.json()) as {
    comments: Array<{ id: string; bookTitle: string; chapterTitle: string; color: string | null }>;
    openCount: number;
    resolvedCount: number;
  };
  assert.equal(globalOpen.openCount, 1);
  assert.equal(globalOpen.resolvedCount, 0);
  assert.equal(globalOpen.comments[0].bookTitle, "The Ferryman");
  assert.equal(globalOpen.comments[0].chapterTitle, "Prologue: The Great Silence");
  assert.equal(globalOpen.comments[0].color, "amber");

  // Comments are included in GET /api/books/:id/read and filterable on GET /api/books/:id/comments
  const readRes = await resonare.app.request(`/api/books/${book.id}/read`);
  assert.equal(readRes.status, 200);
  const bundle = (await readRes.json()) as { comments: Array<{ id: string; color: string | null }> };
  assert.equal(bundle.comments.length, 1);
  assert.equal(bundle.comments[0].id, comment.id);
  assert.equal(bundle.comments[0].color, "amber");

  // Agent/reviewer can reply to a comment (public), and replies hydrate in read bundle & global list
  const replyRes = await resonare.app.request(`/api/book-comments/${comment.id}/replies`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "Tightened this beat in Draft 3.", authorName: "Gemini" }),
  });
  assert.equal(replyRes.status, 201);
  const { reply, comment: withReply } = (await replyRes.json()) as {
    reply: { id: string; body: string; authorName: string };
    comment: { replies: Array<{ id: string; body: string; authorName: string }> };
  };
  assert.equal(reply.authorName, "Gemini");
  assert.equal(withReply.replies.length, 1);
  assert.equal(withReply.replies[0].body, "Tightened this beat in Draft 3.");

  // Unauthenticated reply delete is rejected (401); authenticated delete succeeds
  const unauthReplyDel = await resonare.app.request(`/api/book-comment-replies/${reply.id}`, {
    method: "DELETE",
  });
  assert.equal(unauthReplyDel.status, 401);

  // Resonare MCP server handles initialize, tools/list, list_comments, add_comment, reply_to_comment, update_comment, delete_reply, delete_comment
  const mcpConfig = {
    baseUrl: "http://resonare.test",
    passphrase: "purple phoenix",
    fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(url);
      return resonare.app.request(`${parsed.pathname}${parsed.search}`, init);
    }) as typeof fetch,
  };

  const initResp = await handleRpcRequest(
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
    mcpConfig,
  );
  assert.equal((initResp?.result as { serverInfo: { name: string } }).serverInfo.name, "resonare");

  const toolsResp = await handleRpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }, mcpConfig);
  const toolNames = ((toolsResp?.result as { tools: Array<{ name: string }> }).tools ?? []).map(
    (t) => t.name,
  );
  assert.ok(toolNames.includes("list_comments"));
  assert.ok(toolNames.includes("reply_to_comment"));

  const mcpListResp = await handleRpcRequest(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_comments", arguments: { status: "open", color: "amber" } },
    },
    mcpConfig,
  );
  const mcpListed = JSON.parse(
    ((mcpListResp?.result as { content: Array<{ text: string }> }).content[0] ?? { text: "{}" }).text,
  ) as { comments: Array<{ id: string; replies: Array<{ id: string }> }> };
  assert.equal(mcpListed.comments.length, 1);
  assert.equal(mcpListed.comments[0].replies.length, 1);

  const mcpReplyResp = await handleRpcRequest(
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "reply_to_comment",
        arguments: { commentId: comment.id, body: "Verified via MCP.", authorName: "Codex" },
      },
    },
    mcpConfig,
  );
  const mcpReplied = JSON.parse(
    ((mcpReplyResp?.result as { content: Array<{ text: string }> }).content[0] ?? { text: "{}" }).text,
  ) as { reply: { id: string; authorName: string }; comment: { replies: unknown[] } };
  assert.equal(mcpReplied.reply.authorName, "Codex");
  assert.equal(mcpReplied.comment.replies.length, 2);

  const mcpDelReplyResp = await handleRpcRequest(
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "delete_reply", arguments: { replyId: mcpReplied.reply.id } },
    },
    mcpConfig,
  );
  assert.equal((mcpDelReplyResp?.result as { isError?: boolean }).isError, undefined);

  // Agent/reviewer can edit comment body, recolor with custom hex, and resolve it
  const resolveRes = await resonare.app.request(`/api/book-comments/${comment.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "Trimmed in Draft 3.", color: "#3b82f6", resolved: true }),
  });
  assert.equal(resolveRes.status, 200);
  const { comment: resolved } = (await resolveRes.json()) as {
    comment: { body: string; color: string | null; resolved: boolean };
  };
  assert.equal(resolved.body, "Trimmed in Draft 3.");
  assert.equal(resolved.color, "#3b82f6");
  assert.equal(resolved.resolved, true);

  const openAfterResolve = (await (
    await resonare.app.request(`/api/books/${book.id}/comments?status=open&chapterId=${chapter.id}`)
  ).json()) as { comments: unknown[]; openCount: number; resolvedCount: number };
  assert.equal(openAfterResolve.comments.length, 0);
  assert.equal(openAfterResolve.openCount, 0);
  assert.equal(openAfterResolve.resolvedCount, 1);

  // Unauthenticated DELETE is rejected (401); authenticated DELETE succeeds
  const unauthDel = await resonare.app.request(`/api/book-comments/${comment.id}`, {
    method: "DELETE",
  });
  assert.equal(unauthDel.status, 401);

  const authDel = await resonare.app.request(`/api/book-comments/${comment.id}`, {
    method: "DELETE",
    headers: bearerHeaders,
  });
  assert.equal(authDel.status, 200);

  const listAfter = (await (
    await resonare.app.request(`/api/books/${book.id}/comments`)
  ).json()) as { comments: unknown[] };
  assert.equal(listAfter.comments.length, 0);
});

test("PWA assets: manifest.webmanifest, sw.js headers, and Android icons are served cleanly", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "resonare-pwa-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const resonare = createApp({
    config: {
      dataDir: dir,
      clientDistDir: path.resolve(process.cwd(), "public"),
    },
    provider: new MockGeminiProvider(),
  });
  t.after(() => resonare.close());

  const manifestRes = await resonare.app.request("/manifest.webmanifest");
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get("content-type") ?? "", /application\/manifest\+json/);
  assert.equal(manifestRes.headers.get("cache-control"), "no-cache");
  const manifest = (await manifestRes.json()) as {
    name: string;
    display: string;
    start_url: string;
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts: Array<{ name: string; url: string }>;
  };
  assert.equal(manifest.name, "Resonare");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/?source=pwa");
  assert.ok(manifest.icons.some((i) => i.sizes === "192x192" && i.purpose === "maskable"));
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  assert.ok(manifest.shortcuts.length >= 2);

  const swRes = await resonare.app.request("/sw.js");
  assert.equal(swRes.status, 200);
  assert.match(swRes.headers.get("content-type") ?? "", /javascript/);
  assert.equal(swRes.headers.get("cache-control"), "no-cache");
  assert.equal(swRes.headers.get("service-worker-allowed"), "/");

  const iconRes = await resonare.app.request("/icons/icon-maskable-512.png");
  assert.equal(iconRes.status, 200);
  assert.equal(iconRes.headers.get("content-type"), "image/png");
  const pngBytes = Buffer.from(await iconRes.arrayBuffer());
  assert.equal(pngBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});

test("cohesive chapter music suite: sequential generation passes chapter suite, roadmap, prior songPlan, and outgoing scene blend", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "resonare-chapter-suite-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const provider = new MockGeminiProvider();
  const resonare = createApp({
    config: { dataDir: dir, passphrase: "purple phoenix" },
    provider,
  });
  t.after(() => resonare.close());

  const bearerHeaders = {
    "Content-Type": "application/json",
    Authorization: "Bearer purple phoenix",
  };

  const bookRes = await resonare.app.request("/api/books", {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({ title: "Cohesive Suite Book" }),
  });
  assert.equal(bookRes.status, 201);
  const { book } = (await bookRes.json()) as { book: { id: string } };

  const chRes = await resonare.app.request(`/api/books/${book.id}/chapters`, {
    method: "POST",
    headers: bearerHeaders,
    body: JSON.stringify({
      title: "Chapter 1: Dawn and Hearth",
      text: "Dawn at the base of the soaring mountains was a blade of cold air.\n\n* * *\n\nDusk settled, and the village square came alive.\n\n* * *\n\nLaughter died in throats.",
      autoProduce: true,
    }),
  });
  assert.equal(chRes.status, 202);
  const { chapter } = (await chRes.json()) as { chapter: { id: string } };

  // Poll until production finishes
  let status = "";
  for (let i = 0; i < 40; i += 1) {
    const r = await resonare.app.request(`/api/chapters/${chapter.id}`, { headers: bearerHeaders });
    const data = (await r.json()) as { chapter: { status: string } };
    status = data.chapter.status;
    if (status === "ready" || status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(status, "ready");
  // Scene 1 (ambience) + Scene 2 (score) generated sequentially; Scene 3 is silence
  assert.equal(provider.musicCalls.length, 2);

  const s1Prompt = provider.musicCalls[0].prompt;
  const s2Prompt = provider.musicCalls[1].prompt;

  // Scene 1 prompt includes the chapter suite, full 3-scene roadmap, and outgoing blend into Scene 2
  assert.match(s1Prompt, /CHAPTER MUSICAL SUITE \(Movement 1 of 3\)/);
  assert.match(s1Prompt, /Chapter key family: D minor/);
  assert.match(s1Prompt, /\[CURRENT SCENE\] Sc\.1 "Dawn Logging Camp"/);
  assert.match(s1Prompt, /OUTGOING SCENE BLEND/);
  assert.match(s1Prompt, /Next scene enters on: Sc\.2 "Lanterns in the Square"/);
  assert.match(s1Prompt, /Key: F major/);

  // Scene 2 prompt runs AFTER Scene 1 finishes, inheriting Scene 1's actual songPlan + exitBridge AND preparing for Scene 3 silence
  assert.match(s2Prompt, /CHAPTER MUSICAL SUITE \(Movement 2 of 3\)/);
  assert.match(s2Prompt, /Musical key & mode: F major/);
  assert.match(s2Prompt, /INCOMING SCENE BLEND/);
  assert.match(s2Prompt, /Closing handoff: Hold a warm D-A fifth cello pedal/);
  assert.match(s2Prompt, /Actual prior track plan:/);
  assert.match(s2Prompt, /OUTGOING SCENE BLEND/);
  assert.match(s2Prompt, /Sc\.3 "Rygar's Warning" is deliberate silence/);
});
