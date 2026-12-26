import assert from "node:assert/strict";
import test from "node:test";
import { createSessionToken, verifyPassword, verifySessionToken } from "../src/server/auth.ts";
import { DEFAULT_PRODUCTION_PASSPHRASE, loadConfig } from "../src/server/config.ts";
import { decryptSecret, encryptSecret, maskApiKey } from "../src/server/crypto.ts";
import { buildInitialMusicPrompt } from "../src/server/gemini.ts";
import {
  calculateHeliumCostUsd,
  calculateLyriaCostUsd,
  estimateMaxBoundCosts,
} from "../src/server/pricing.ts";
import { normalizeLengthBounds, type Scene } from "../src/shared/types.ts";

test("pricing: calculates gemini-helium token costs and max-bound estimates", () => {
  // 1,000,000 input tokens of which 400,000 are cached -> 600k * $1.50 + 400k * $0.075 = $0.90 + $0.03 = $0.93
  // 200,000 output + 100,000 thought -> 300k * $7.50 = $2.25
  // Total = $3.18
  const cost = calculateHeliumCostUsd({
    inputTokens: 1_000_000,
    cachedTokens: 400_000,
    outputTokens: 200_000,
    thoughtTokens: 100_000,
  });
  assert.equal(cost, 3.18);
  assert.equal(calculateLyriaCostUsd(), 0.1);

  const shortEst = estimateMaxBoundCosts({ sceneTextLength: 5000, maxSeconds: 90 });
  const longEst = estimateMaxBoundCosts({ sceneTextLength: 5000, maxSeconds: 300 });
  assert.ok(longEst.previewMaxUsd > shortEst.previewMaxUsd);
  assert.equal(shortEst.musicMaxUsd, 0.1);
  assert.equal(longEst.musicMaxUsd, 0.1);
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

test("gemini prompt builder: uses dynamic min/max bounds and edited brief", () => {
  const baseScene: Scene = {
    id: "scn_1",
    title: "Lantern Crossing",
    sceneText: "Fog curled over the harbor piers as the bells rang midnight.",
    direction: "Sparse solo cello",
    minSeconds: 60,
    maxSeconds: 180,
    vocalMode: "instrumental",
    musicalBrief: null,
    status: "idle",
    lastError: null,
    activeTakeId: null,
    totalEstimatedCostUsd: 0,
    totalCostUsd: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    takes: [],
  };

  const directPrompt = buildInitialMusicPrompt(baseScene);
  assert.match(directPrompt, /between 60s \(1:00\) and 180s \(3:00\)/);
  assert.match(directPrompt, /Strictly instrumental/);
  assert.match(directPrompt, /Fog curled over the harbor piers/);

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
  assert.match(briefPrompt, /aiming around 135s \(2:15\)/);
  assert.match(briefPrompt, /Haunting nocturnal resolve/);
  assert.match(briefPrompt, /0:00-0:45: Solo drone/);
});
