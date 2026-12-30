import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  buildBlurTransitionCurves,
  computeLoudnessNormGain,
  computeStartOffsetSec,
  detectAudibleBoundsFromChannels,
} from "../src/client/crossfade.ts";
import { buildChapterSceneImagePrompt } from "../src/server/gemini.ts";
import {
  detectPcmAudibleBounds,
  parseMp3DurationSeconds,
  trimMp3Silence,
} from "../src/server/mp3.ts";

const execFileAsync = promisify(execFile);

test("detectAudibleBoundsFromChannels trims leading/trailing silence and whisper-floor hiss", () => {
  const sr = 1000;
  const duration = 20;
  const buf = new Float32Array(sr * duration);
  // 0..4s: dead silence + faint hiss (-46 dBFS ~ 0.005)
  for (let i = 0; i < 4 * sr; i++) {
    buf[i] = i % 2 === 0 ? 0.005 : -0.005;
  }
  // 4..16s: clear audible tone (0.35 amplitude)
  for (let i = 4 * sr; i < 16 * sr; i++) {
    buf[i] = Math.sin((2 * Math.PI * 220 * i) / sr) * 0.35;
  }
  // 16..20s: trailing dead silence
  const bounds = detectAudibleBoundsFromChannels([buf], sr, duration);
  assert.ok(bounds.start >= 3.85 && bounds.start <= 4.1, `expected start ~3.92s, got ${bounds.start}`);
  assert.ok(bounds.end >= 16.0 && bounds.end <= 16.3, `expected end ~16.2s, got ${bounds.end}`);
  assert.ok(bounds.normGain >= 0.55 && bounds.normGain <= 1.35, `normGain in bounds: ${bounds.normGain}`);
});

test("buildBlurTransitionCurves prevents loud midpoint collision while blooming through reverb wash", () => {
  const { outDry, inDry, outWet, inWet } = buildBlurTransitionCurves(1, 1);
  const mid = Math.floor(outDry.length / 2);
  // Outgoing and incoming dry signals should stay gently dipped at midpoint (< 0.85 combined vs 1.414 equal-power)
  assert.ok(
    outDry[mid] + inDry[mid] < 0.85,
    `expected gentle midpoint breath, got ${outDry[mid] + inDry[mid]}`,
  );
  // Reverb wet sends swell during the middle of the fade and settle to near-zero at the ends
  assert.ok(outWet[Math.floor(outWet.length * 0.35)] > 0.3);
  assert.ok(inWet[mid] > 0.25);
  assert.ok(outWet[outWet.length - 1] <= 0.001);
  assert.ok(inWet[inWet.length - 1] <= 0.001);
});

test("computeLoudnessNormGain pulls loud tracks down and quiet tracks up smoothly", () => {
  assert.ok(computeLoudnessNormGain(0.32) < 0.75);
  assert.ok(computeLoudnessNormGain(0.06) > 1.2);
  assert.equal(computeLoudnessNormGain(0.14), 1);
});

test("computeStartOffsetSec seeks by page progress or resumes exact unmoved offset", () => {
  // Top of scene
  assert.equal(
    computeStartOffsetSec({ audibleStart: 4, audibleEnd: 104, startProgress: 0 }),
    4,
  );
  // Halfway down scene -> 50% through 100s playable span = 54s
  assert.equal(
    computeStartOffsetSec({ audibleStart: 4, audibleEnd: 104, startProgress: 0.5 }),
    54,
  );
  // Bottom of scene clamped to 0.92 with safe tail runway
  const nearEnd = computeStartOffsetSec({ audibleStart: 4, audibleEnd: 104, startProgress: 0.99 });
  assert.ok(nearEnd <= 100 && nearEnd >= 95, `expected near-end clamp, got ${nearEnd}`);
  // Explicit unmoved pause offset takes precedence over startProgress
  assert.equal(
    computeStartOffsetSec({
      audibleStart: 4,
      audibleEnd: 104,
      startProgress: 0.1,
      startOffsetSec: 37.5,
    }),
    37.5,
  );
});

test("trimMp3Silence physically removes leading and trailing silence via ffmpeg", async (t) => {
  try {
    await execFileAsync("ffmpeg", ["-version"]);
  } catch {
    t.skip("ffmpeg not installed in test environment");
    return;
  }

  const tmp = await mkdtemp(path.join(os.tmpdir(), "resonare-mp3-test-"));
  try {
    const rawPath = path.join(tmp, "padded.mp3");
    // 3s silence + 6s audible 330Hz tone + 3s silence = 12s MP3
    await execFileAsync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=44100:cl=mono:d=3",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=330:sample_rate=44100:duration=6",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=44100:cl=mono:d=3",
      "-filter_complex",
      "[0:a][1:a][2:a]concat=n=3:v=0:a=1",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "128k",
      rawPath,
    ]);
    const rawBuf = await readFile(rawPath);
    const origDur = parseMp3DurationSeconds(rawBuf);
    assert.ok(origDur && origDur >= 11.5 && origDur <= 12.5, `origDur=${origDur}`);

    const res = await trimMp3Silence(rawBuf);
    assert.equal(res.trimmed, true);
    const trimmedDur = parseMp3DurationSeconds(res.buffer);
    assert.ok(
      trimmedDur && trimmedDur >= 5.8 && trimmedDur <= 6.8,
      `expected trimmed duration ~6.3s, got ${trimmedDur}`,
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("detectPcmAudibleBounds falls back safely when track is too short to trim", () => {
  const sr = 1000;
  const buf = new Float32Array(sr * 2); // 2s total (< 4s minKeptSec)
  for (let i = 500; i < 1500; i++) buf[i] = 0.5;
  const bounds = detectPcmAudibleBounds(buf, sr);
  assert.deepEqual(bounds, { start: 0, end: 2 });
});

test("buildChapterSceneImagePrompt includes anti-repetition directive for prior illustrated scenes", () => {
  const prompt = buildChapterSceneImagePrompt(
    {
      id: "ch_1",
      bookId: "bk_1",
      bookTitle: "The Ferryman",
      seriesId: "ser_1",
      seriesTitle: "The Ascendant Houses",
      seriesPosition: 1,
      artStyle: "Painterly ink wash",
      musicalPalette: "",
      characters: [],
      readingWpm: 320,
      position: 1,
      title: "Chapter 1: The Great Silence",
      kind: "chapter",
      rawText: "",
      direction: "",
      storySummary: "",
      endingTone: "",
      status: "idle",
      progressLabel: "",
      lastError: null,
      totalEstimatedCostUsd: 0,
      totalCostUsd: 0,
      scenes: [],
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "sc_3",
      chapterId: "ch_1",
      position: 3,
      title: "Two Flat Tolls",
      excerpt: "Callen hooked a heavy brass chain across the dark archway.",
      shiftReason: "",
      wordCount: 100,
      targetSeconds: 45,
      audioMode: "score",
      audioRationale: "",
      needsImage: true,
      imageFocus: "moment",
      imageRationale: "",
      visualCue: "Tight close-up of a heavy brass chain snapping taut across a dark stone arch.",
      characterNames: [],
      characterStates: [],
      musicalBrief: null,
      audioStatus: "idle",
      imageStatus: "idle",
      lastError: null,
      activeTakeId: null,
      activeImageId: null,
      audioTake: null,
      audioTakes: [],
      imageTake: null,
      imageTakes: [],
      createdAt: "",
      updatedAt: "",
    },
    [],
    {
      priorSceneVisualCues: [
        'Scene 1 "The Crossing Log" (environment): Wide shot of the vaulted gallery and oak counter.',
      ],
    },
  );
  assert.match(prompt, /ANTI-REPETITION DIRECTIVE/);
  assert.match(prompt, /Wide shot of the vaulted gallery and oak counter/);
});
