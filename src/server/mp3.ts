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
