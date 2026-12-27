import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApp } from "../src/server/app.ts";
import { ResonareStore } from "../src/server/db.ts";
import type {
  AnalyzeSceneParams,
  AnalyzeSceneResult,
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
  readonly musicCalls: GenerateMusicParams[] = [];
  readonly imageCalls: GenerateImageParams[] = [];
  nextGate: Deferred<void> | null = null;
  failNextMusicWith: string | null = null;
  private counter = 0;

  async analyzeScene(params: AnalyzeSceneParams): Promise<AnalyzeSceneResult> {
    this.analyzeCalls.push(params);
    const usage = {
      inputTokens: 12_000,
      cachedTokens: 0,
      outputTokens: 600,
      thoughtTokens: 400,
    };
    return {
      brief: {
        title: "Glass Lantern Waltz",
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
