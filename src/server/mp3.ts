import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const BITRATES_V1_L3 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const BITRATES_V2_L3 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

const SAMPLE_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

/**
 * Parses exact duration in seconds from an MP3 buffer by walking MPEG Layer III frames.
 * Supports both CBR and VBR (48 kHz / 44.1 kHz). Returns null if no valid MP3 frames exist.
 */
export function parseMp3DurationSeconds(buf: Buffer): number | null {
  if (buf.length < 4) return null;

  let offset = 0;
  // Skip ID3v2 tag if present
  if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    const hasFooter = (buf[5] & 0x10) !== 0;
    offset = 10 + size + (hasFooter ? 10 : 0);
  }

  let totalSeconds = 0;
  let frameCount = 0;

  while (offset + 4 <= buf.length) {
    // Check 11-bit frame sync
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }

    const versionBits = (buf[offset + 1] >> 3) & 0x03;
    const layerBits = (buf[offset + 1] >> 1) & 0x03;
    const bitrateIdx = (buf[offset + 2] >> 4) & 0x0f;
    const sampleRateIdx = (buf[offset + 2] >> 2) & 0x03;
    const padding = (buf[offset + 2] >> 1) & 0x01;

    // Layer III only (layerBits === 1), valid version (not 1), valid sample rate (not 3)
    if (versionBits === 1 || layerBits !== 1 || sampleRateIdx === 3 || bitrateIdx === 0 || bitrateIdx === 15) {
      offset += 1;
      continue;
    }

    const rates = SAMPLE_RATES[versionBits];
    const sampleRate = rates?.[sampleRateIdx];
    const bitrateKbps = versionBits === 3 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx];
    if (!sampleRate || !bitrateKbps) {
      offset += 1;
      continue;
    }

    const samplesPerFrame = versionBits === 3 ? 1152 : 576;
    const frameLength = Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding;
    if (frameLength < 4 || offset + frameLength > buf.length) {
      break;
    }

    totalSeconds += samplesPerFrame / sampleRate;
    frameCount += 1;
    offset += frameLength;
  }

  if (frameCount === 0 || totalSeconds <= 0) return null;
  return Math.round(totalSeconds * 10) / 10;
}

export interface SilenceTrimOptions {
  /** Minimum RMS amplitude threshold (default adaptive ~-35 to -32 dBFS). */
  minThreshold?: number;
  maxThreshold?: number;
  leadPadSec?: number;
  tailPadSec?: number;
  minKeptSec?: number;
}

/**
 * Computes audible [start, end] bounds in seconds from mono float32 PCM samples
 * using 50ms sliding-window RMS energy so leading/trailing dead air and whisper-floor
 * hiss are trimmed cleanly without clipping soft attacks.
 */
export function detectPcmAudibleBounds(
  samples: Float32Array,
  sampleRate: number,
  options: SilenceTrimOptions = {},
): { start: number; end: number } {
  const duration = sampleRate > 0 ? samples.length / sampleRate : 0;
  if (samples.length === 0 || sampleRate <= 0) return { start: 0, end: 0 };

  const win = Math.max(1, Math.floor(sampleRate * 0.05)); // 50ms RMS window
  const hop = Math.max(1, Math.floor(sampleRate * 0.01)); // 10ms hop
  const minKeptSec = options.minKeptSec ?? 4;
  const leadPadSec = options.leadPadSec ?? 0.08;
  const tailPadSec = options.tailPadSec ?? 0.2;

  const rmsValues: number[] = [];
  let peakRms = 0;
  for (let i = 0; i + win <= samples.length; i += hop) {
    let sumSq = 0;
    for (let j = 0; j < win; j++) {
      const x = samples[i + j];
      sumSq += x * x;
    }
    const rms = Math.sqrt(sumSq / win);
    rmsValues.push(rms);
    if (rms > peakRms) peakRms = rms;
  }

  if (rmsValues.length === 0 || peakRms <= 0.001) {
    return { start: 0, end: duration };
  }

  const minThresh = options.minThreshold ?? 0.015; // ~-36.5 dBFS
  const maxThresh = options.maxThreshold ?? 0.025; // ~-32 dBFS
  const threshold = Math.max(minThresh, Math.min(maxThresh, peakRms * 0.04));

  let firstIdx = -1;
  for (let i = 0; i < rmsValues.length; i++) {
    if (rmsValues[i] >= threshold) {
      firstIdx = i;
      break;
    }
  }
  if (firstIdx === -1) return { start: 0, end: duration };

  let lastIdx = rmsValues.length - 1;
  for (let i = rmsValues.length - 1; i >= firstIdx; i--) {
    if (rmsValues[i] >= threshold) {
      lastIdx = i;
      break;
    }
  }

  const start = Math.max(0, (firstIdx * hop) / sampleRate - leadPadSec);
  const end = Math.min(duration, (lastIdx * hop + win) / sampleRate + tailPadSec);

  if (end - start < minKeptSec) {
    return { start: 0, end: duration };
  }
  return { start, end };
}

/**
 * Trims leading and trailing silence from an MP3 buffer using ffmpeg RMS detection
 * and smooth 50ms/120ms edge micro-fades. Gracefully returns the original buffer if
 * ffmpeg is unavailable, the trim is negligible (< 0.35s total), or anything fails.
 */
export async function trimMp3Silence(
  buf: Buffer,
  options: SilenceTrimOptions = {},
): Promise<{ buffer: Buffer; trimmed: boolean; startSec: number; endSec: number }> {
  if (buf.length < 1024) {
    return { buffer: buf, trimmed: false, startSec: 0, endSec: 0 };
  }

  let tmpDir: string | null = null;
  try {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "resonare-trim-"));
    const inPath = path.join(tmpDir, "in.mp3");
    const outPath = path.join(tmpDir, "out.mp3");
    await writeFile(inPath, buf);

    const sampleRate = 16000;
    const { stdout: pcmBuf } = await execFileAsync(
      "ffmpeg",
      ["-v", "error", "-i", inPath, "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "-"],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
    );

    const alignedLen = pcmBuf.byteLength - (pcmBuf.byteLength % 4);
    const samples = new Float32Array(
      pcmBuf.buffer,
      pcmBuf.byteOffset,
      alignedLen / 4,
    );
    const totalDur = samples.length / sampleRate;
    const { start, end } = detectPcmAudibleBounds(samples, sampleRate, options);
    const removedTotal = start + Math.max(0, totalDur - end);

    if (removedTotal < 0.35 || end - start < (options.minKeptSec ?? 4)) {
      return { buffer: buf, trimmed: false, startSec: 0, endSec: totalDur };
    }

    const keptDur = end - start;
    const fadeIn = Math.min(0.06, keptDur * 0.05);
    const fadeOut = Math.min(0.14, keptDur * 0.1);
    const fadeOutStart = Math.max(0, keptDur - fadeOut);

    await execFileAsync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-ss",
      start.toFixed(3),
      "-to",
      end.toFixed(3),
      "-i",
      inPath,
      "-af",
      `afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`,
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      outPath,
    ]);

    const trimmedBuf = await readFile(outPath);
    if (trimmedBuf.length < 1024 || parseMp3DurationSeconds(trimmedBuf) === null) {
      return { buffer: buf, trimmed: false, startSec: 0, endSec: totalDur };
    }

    return { buffer: trimmedBuf, trimmed: true, startSec: start, endSec: end };
  } catch {
    return { buffer: buf, trimmed: false, startSec: 0, endSec: 0 };
  } finally {
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
