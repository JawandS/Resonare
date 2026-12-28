import assert from "node:assert/strict";
import test from "node:test";
import { createSessionToken, verifyPassword, verifySessionToken } from "../src/server/auth.ts";
import { DEFAULT_PRODUCTION_PASSPHRASE, loadConfig } from "../src/server/config.ts";
import { decryptSecret, encryptSecret, maskApiKey } from "../src/server/crypto.ts";
import { buildInitialMusicPrompt } from "../src/server/gemini.ts";
import {
  calculateAnalysisCostUsd,
  calculateImageCostUsd,
  calculateLyriaCostUsd,
  estimateMaxBoundCosts,
} from "../src/server/pricing.ts";
import {
  DEFAULT_READING_WPM,
  computeLiveWpm,
  computeReadingAlignment,
  normalizeLengthBounds,
  paginateReaderBeats,
  type Scene,
} from "../src/shared/types.ts";

test("pricing: calculates gemini-4-neon token costs and max-bound estimates", () => {
  // 600k uncached ($1.80) + 400k cached ($0.06) + 300k out+thought ($4.50) = $6.36
  const cost = calculateAnalysisCostUsd({
    inputTokens: 1_000_000,
    cachedTokens: 400_000,
    outputTokens: 200_000,
    thoughtTokens: 100_000,
  });
  assert.equal(cost, 6.36);
  assert.equal(calculateLyriaCostUsd(), 0.1);

  // 1K image: 2000 in ($0.003) + 200 thought ($0.0015) + 1120 image tokens ($0.0336) = $0.0381
  const imgCost = calculateImageCostUsd({
    inputTokens: 2000,
    cachedTokens: 0,
    outputTokens: 1120,
    thoughtTokens: 200,
    imageOutputTokens: 1120,
  });
  assert.equal(imgCost, 0.0381);

  const shortEst = estimateMaxBoundCosts({ sceneTextLength: 5000, maxSeconds: 90 });
  const longEst = estimateMaxBoundCosts({ sceneTextLength: 5000, maxSeconds: 300 });
  assert.ok(longEst.previewMaxUsd > shortEst.previewMaxUsd);
  assert.equal(shortEst.musicMaxUsd, 0.1);
  assert.equal(longEst.musicMaxUsd, 0.1);
  assert.ok(shortEst.imageMaxUsd >= 0.0336);
  assert.deepEqual(normalizeLengthBounds(200, 90), { minSeconds: 90, maxSeconds: 200 });
  assert.deepEqual(normalizeLengthBounds(10, 999), { minSeconds: 45, maxSeconds: 300 });
});

test("auth: password verification, 90-day HMAC session tokens, and encrypted key storage", () => {
  assert.equal(verifyPassword("secret-pass", "secret-pass"), true);
  assert.equal(verifyPassword("wrong-pass", "secret-pass"), false);

  const now = 1_700_000_000_000;
  const token = createSessionToken("secret-pass", now);
  assert.equal(verifySessionToken(token, "secret-pass", now + 1000), true);
  assert.equal(verifySessionToken(token, "other-pass", now + 1000), false);
  assert.equal(verifySessionToken(`${token}tampered`, "secret-pass", now + 1000), false);
  assert.equal(verifySessionToken(token, "secret-pass", now + 89 * 24 * 60 * 60 * 1000), true);
  assert.equal(verifySessionToken(token, "secret-pass", now + 91 * 24 * 60 * 60 * 1000), false);

  const enc = encryptSecret("AIzaSyTestKey1234567890", "seed-secret");
  assert.notEqual(enc, "AIzaSyTestKey1234567890");
  assert.equal(decryptSecret(enc, "seed-secret"), "AIzaSyTestKey1234567890");
  assert.equal(decryptSecret(enc, "wrong-seed"), null);
  assert.equal(maskApiKey("AIzaSyTestKey1234567890"), "AIza••••7890");
});

test("config: resolves /data and default passphrase when RAILWAY_ENVIRONMENT_ID is set", () => {
  const prevRail = process.env.RAILWAY_ENVIRONMENT_ID;
  const prevData = process.env.DATA_DIR;
  const prevPass = process.env.APP_PASSPHRASE;
  const prevPwd = process.env.APP_PASSWORD;
  try {
    delete process.env.DATA_DIR;
    delete process.env.APP_PASSPHRASE;
    delete process.env.APP_PASSWORD;
    process.env.RAILWAY_ENVIRONMENT_ID = "env_123";
    const railCfg = loadConfig();
    assert.equal(railCfg.dataDir, "/data");
    assert.equal(railCfg.appPassword, DEFAULT_PRODUCTION_PASSPHRASE);

    delete process.env.RAILWAY_ENVIRONMENT_ID;
    const localCfg = loadConfig();
    assert.ok(localCfg.dataDir.endsWith("/data"));
    assert.notEqual(localCfg.dataDir, "/data");
  } finally {
    if (prevRail === undefined) delete process.env.RAILWAY_ENVIRONMENT_ID;
    else process.env.RAILWAY_ENVIRONMENT_ID = prevRail;
    if (prevData === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevData;
    if (prevPass === undefined) delete process.env.APP_PASSPHRASE;
    else process.env.APP_PASSPHRASE = prevPass;
    if (prevPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = prevPwd;
  }
});

test("gemini prompt builder: aligns duration to WPM reading speed inside min/max bounds", () => {
  const words500 = Array.from({ length: 500 }, () => "harbor").join(" ");
  const midAlign = computeReadingAlignment({
    sceneText: words500,
    readingWpm: DEFAULT_READING_WPM,
    minSeconds: 60,
    maxSeconds: 240,
  });
  assert.equal(DEFAULT_READING_WPM, 400);
  assert.equal(midAlign.wordCount, 500);
  assert.equal(midAlign.rawReadingSeconds, 75);
  assert.equal(midAlign.targetSeconds, 75);
  assert.equal(midAlign.clampedTo, null);

  const slowAlign = computeReadingAlignment({
    sceneText: words500,
    readingWpm: 250,
    minSeconds: 45,
    maxSeconds: 240,
  });
  assert.equal(slowAlign.targetSeconds, 120);

  const shortAlign = computeReadingAlignment({
    sceneText: "Fog curled over the harbor piers.",
    readingWpm: 250,
    minSeconds: 60,
    maxSeconds: 180,
  });
  assert.equal(shortAlign.targetSeconds, 60);
  assert.equal(shortAlign.clampedTo, "min");

  const baseScene: Scene = {
    id: "scn_1",
    title: "Lantern Crossing",
    sceneText: words500,
    direction: "Sparse solo cello",
    minSeconds: 60,
    maxSeconds: 180,
    readingWpm: 250,
    vocalMode: "instrumental",
    audioMode: "score",
    musicalBrief: null,
    status: "idle",
    lastError: null,
    activeTakeId: null,
    activeImageId: null,
    image: null,
    images: [],
    segments: [],
    totalEstimatedCostUsd: 0,
    totalCostUsd: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    takes: [],
  };

  const directPrompt = buildInitialMusicPrompt(baseScene);
  assert.match(
    directPrompt,
    /approximately 120 seconds \(2:00\), aligned to reading 500 words at 250 WPM/,
  );
  assert.match(directPrompt, /Strictly instrumental/);

  const briefPrompt = buildInitialMusicPrompt({
    ...baseScene,
    vocalMode: "vocal",
    musicalBrief: {
      title: "Midnight Harbor",
      mood: "Haunting nocturnal resolve",
      tempoBpm: "68 BPM",
      instrumentation: "Solo cello, low contralto voice",
      recommendedSeconds: 135,
      narrativeArc: [{ timestamp: "0:00-0:45", cue: "Solo drone and whispered verse" }],
      promptBrief: "Slow atmospheric ballad with solo cello and breathy vocals.",
    },
  });
  assert.match(briefPrompt, /Include expressive vocals/);
  assert.match(briefPrompt, /approximately 135 seconds \(2:15\)/);
  assert.match(briefPrompt, /Haunting nocturnal resolve/);
  assert.match(briefPrompt, /0:00-0:45: Solo drone/);
});

test("reader helpers: paginates beats by paragraph and computes outlier-resistant live WPM", () => {
  const paraA = Array.from({ length: 120 }, () => "wind").join(" ");
  const paraB = Array.from({ length: 120 }, () => "lantern").join(" ");
  const pages = paginateReaderBeats(
    [
      {
        id: "seg_1",
        position: 1,
        title: "Dawn",
        text: `${paraA}\n\n${paraB}`,
        wordCount: 240,
        audioMode: "ambience",
        audioUrl: "/a.mp3",
        imageUrl: null,
      },
    ],
    190,
  );
  assert.equal(pages.length, 2);
  assert.equal(pages[0].wordCount, 120);
  assert.equal(pages[1].wordCount, 120);

  // 240 words in 60s = 240 WPM; ignores 300ms rapid skip and 10min idle pause
  const wpm = computeLiveWpm([
    { words: 120, durationMs: 300 },
    { words: 120, durationMs: 30_000 },
    { words: 120, durationMs: 30_000 },
    { words: 120, durationMs: 600_000 },
  ]);
  assert.equal(wpm, 240);
  assert.equal(computeLiveWpm([{ words: 5, durationMs: 5000 }]), null);
});
