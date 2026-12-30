export type CrossfadeState = "idle" | "playing" | "blending" | "silence";

export interface PlayTransitionOptions {
  /** Proportional position (0..1) within the scene's audible track, e.g. from page scroll progress. */
  startProgress?: number;
  /** Exact playback offset in seconds (takes priority over startProgress when resuming unmoved). */
  startOffsetSec?: number;
}

interface ActiveVoice {
  src: string;
  buffer: AudioBuffer;
  audibleStart: number;
  audibleEnd: number;
  normGain: number;
  startedAtCtxTime: number;
  startedAtOffset: number;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  wetSend: GainNode;
}

interface AnalyzedBuffer {
  buffer: AudioBuffer;
  start: number;
  end: number;
  normGain: number;
}

const CURVE_STEPS = 64;
const TARGET_AUDIBLE_RMS = 0.14;
const MIN_NORM_GAIN = 0.55;
const MAX_NORM_GAIN = 1.35;

/**
 * Computes a gentle loudness-normalization multiplier from a track's integrated audible RMS
 * so consecutive scenes generated at different mastering levels transition without volume jumps.
 */
export function computeLoudnessNormGain(meanAudibleRms: number): number {
  if (!Number.isFinite(meanAudibleRms) || meanAudibleRms <= 0.005) return 1;
  // Blend 75% toward target RMS so intentionally quieter scenes stay slightly softer while huge jumps vanish
  const raw = TARGET_AUDIBLE_RMS / meanAudibleRms;
  const softened = Math.pow(raw, 0.75);
  return Math.min(MAX_NORM_GAIN, Math.max(MIN_NORM_GAIN, Math.round(softened * 1000) / 1000));
}

/**
 * Computes audible [start, end] bounds and loudness normalization gain across raw PCM channels
 * using 50ms sliding-window RMS energy (~-36 to -32 dBFS adaptive threshold) so both dead air
 * and whisper-floor static/hiss at track edges are skipped cleanly without chopping soft entrances.
 */
export function detectAudibleBoundsFromChannels(
  channels: Float32Array[],
  sampleRate: number,
  duration: number,
): { start: number; end: number; normGain: number } {
  const len = channels[0]?.length ?? 0;
  if (len === 0 || sampleRate <= 0 || !Number.isFinite(duration) || duration <= 0) {
    return { start: 0, end: Math.max(0, duration || 0), normGain: 1 };
  }

  const win = Math.max(1, Math.floor(sampleRate * 0.05)); // 50ms RMS window
  const hop = Math.max(1, Math.floor(sampleRate * 0.01)); // 10ms hop
  const numChannels = channels.length;

  const rmsValues: number[] = [];
  let peakRms = 0;

  for (let i = 0; i + win <= len; i += hop) {
    let sumSq = 0;
    for (let c = 0; c < numChannels; c++) {
      const ch = channels[c];
      for (let j = 0; j < win; j++) {
        const s = ch[i + j];
        sumSq += s * s;
      }
    }
    const rms = Math.sqrt(sumSq / (win * numChannels));
    rmsValues.push(rms);
    if (rms > peakRms) peakRms = rms;
  }

  if (rmsValues.length === 0 || peakRms <= 0.001) {
    return { start: 0, end: duration, normGain: 1 };
  }

  const threshold = Math.max(0.015, Math.min(0.025, peakRms * 0.04));

  let firstIdx = -1;
  for (let i = 0; i < rmsValues.length; i++) {
    if (rmsValues[i] >= threshold) {
      firstIdx = i;
      break;
    }
  }
  if (firstIdx === -1) return { start: 0, end: duration, normGain: 1 };

  let lastIdx = rmsValues.length - 1;
  for (let i = rmsValues.length - 1; i >= firstIdx; i--) {
    if (rmsValues[i] >= threshold) {
      lastIdx = i;
      break;
    }
  }

  // Compute integrated RMS across audible region for smooth scene-to-scene loudness matching
  let audibleSumSq = 0;
  let audibleCount = 0;
  for (let i = firstIdx; i <= lastIdx; i++) {
    if (rmsValues[i] >= threshold * 0.6) {
      audibleSumSq += rmsValues[i] * rmsValues[i];
      audibleCount++;
    }
  }
  const meanAudibleRms = audibleCount > 0 ? Math.sqrt(audibleSumSq / audibleCount) : peakRms * 0.35;
  const normGain = computeLoudnessNormGain(meanAudibleRms);

  const start = Math.max(0, (firstIdx * hop) / sampleRate - 0.08);
  const end = Math.min(duration, (lastIdx * hop + win) / sampleRate + 0.2);

  if (end - start < 4) {
    return { start: 0, end: duration, normGain };
  }
  return { start, end, normGain };
}

/**
 * Scans a decoded AudioBuffer's channel data to trim leading and trailing dead air
 * and compute a consistent reading loudness gain.
 */
function analyzeAudioBuffer(buffer: AudioBuffer): { start: number; end: number; normGain: number } {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  return detectAudibleBoundsFromChannels(channels, buffer.sampleRate, buffer.duration);
}

/**
 * Resolves the safe starting offset in seconds within [audibleStart, audibleEnd]
 * given either an explicit resume offset or a proportional reading progress (0..1).
 */
export function computeStartOffsetSec(params: {
  audibleStart: number;
  audibleEnd: number;
  startProgress?: number;
  startOffsetSec?: number;
}): number {
  const { audibleStart, audibleEnd, startProgress, startOffsetSec } = params;
  const playable = audibleEnd - audibleStart;
  if (!Number.isFinite(playable) || playable <= 0) return Math.max(0, audibleStart);

  // Leave at least 2s (or 8% of track) of runway so starting near the end of a scene never immediately cuts out
  const maxOffset = Math.max(audibleStart, audibleEnd - Math.min(4, Math.max(1.5, playable * 0.08)));

  if (typeof startOffsetSec === "number" && Number.isFinite(startOffsetSec)) {
    return Math.min(maxOffset, Math.max(audibleStart, startOffsetSec));
  }

  if (typeof startProgress === "number" && Number.isFinite(startProgress) && startProgress > 0) {
    const clampedProgress = Math.min(0.92, Math.max(0, startProgress));
    return Math.min(maxOffset, audibleStart + clampedProgress * playable);
  }

  return audibleStart;
}

/**
 * Asymmetric "dip-and-bloom" dry gain + reverb-blur wet send curves for crossfading two
 * distinct tracks with different tempos or keys:
 * - Outgoing dry signal dissolves smoothly by ~68% of the fade while swelling into reverb mist.
 * - Incoming track waits ~16% before blooming out of that same reverb wash into full clarity,
 *   preventing dry rhythmic/harmonic clashing at the transition midpoint.
 */
export function buildBlurTransitionCurves(
  startGain: number,
  targetGain = 1,
): {
  outDry: Float32Array;
  inDry: Float32Array;
  outWet: Float32Array;
  inWet: Float32Array;
} {
  const outDry = new Float32Array(CURVE_STEPS);
  const inDry = new Float32Array(CURVE_STEPS);
  const outWet = new Float32Array(CURVE_STEPS);
  const inWet = new Float32Array(CURVE_STEPS);

  const smoothstep = (u: number) => {
    const c = Math.min(1, Math.max(0, u));
    return c * c * (3 - 2 * c);
  };

  for (let i = 0; i < CURVE_STEPS; i++) {
    const t = i / (CURVE_STEPS - 1);

    // Outgoing dry fades gracefully to silence over t in [0, 0.72]
    const outProg = smoothstep(t / 0.72);
    outDry[i] = Math.max(0.0001, Math.pow(Math.cos(outProg * Math.PI * 0.5), 1.35) * startGain);

    // Outgoing reverb send swells early (peaking around t = 0.25) to turn the outgoing phrase into mist
    const outWetBell = t < 0.78 ? Math.sin(smoothstep(t / 0.78) * Math.PI) : 0;
    outWet[i] = Math.max(0.0001, outWetBell * 0.58 * startGain);

    // Incoming dry waits slightly (t >= 0.18) then blooms smoothly to targetGain
    const inProg = t <= 0.18 ? 0 : smoothstep((t - 0.18) / 0.82);
    inDry[i] = Math.max(0.0001, Math.pow(Math.sin(inProg * Math.PI * 0.5), 1.25) * targetGain);

    // Incoming reverb send leads the dry bloom slightly (t in [0.10, 0.92]) so track B emerges from the same room wash
    const inWetBell = t > 0.1 && t < 0.92 ? Math.sin(smoothstep((t - 0.1) / 0.82) * Math.PI) : 0;
    inWet[i] = Math.max(0.0001, inWetBell * 0.48 * targetGain);
  }

  return { outDry, inDry, outWet, inWet };
}

/**
 * Generates a deterministic warm stereo hall impulse response for smooth transition blurring
 * with zero external audio assets.
 */
function createWarmReverbImpulse(ctx: AudioContext, durationSec = 2.6, decay = 2.8): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sr * durationSec));
  const impulse = ctx.createBuffer(2, length, sr);

  // Deterministic PRNG so impulse response is smooth and consistent across reloads
  let seed = 0x51a7c3d1;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    const alpha = 0.24; // gentle one-pole lowpass damping so reverb tail stays velvety, never hissy
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Soft 25ms pre-fade envelope prevents metallic slap on attack
      const attack = Math.min(1, i / (sr * 0.025));
      const env = attack * Math.pow(1 - t, decay);
      lp += alpha * (nextRand() - lp);
      data[i] = lp * env;
    }
  }
  return impulse;
}

/**
 * Generates a tiny valid 8-second 8kHz mono silent PCM WAV data URI.
 * Playing this on an unmuted HTMLAudioElement claims primary OS media audio focus
 * (pausing background music apps like Spotify/YouTube Music) and unlocks iOS silent-switch audio
 * while Web Audio handles glitch-free atmospheric reverb-blurred crossfades.
 */
function createSilentWavDataUri(): string {
  const sampleRate = 8000;
  // Must be >= 5s so Chromium/Android requests full AUDIOFOCUS_GAIN (pausing other apps)
  // rather than AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK (which only lowers their volume).
  const numSamples = sampleRate * 8;
  const byteLength = 44 + numSamples * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, byteLength - 8, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);
  // Subtle non-zero LSB keeps Android/iOS media focus active without any audible sound (-90 dBFS)
  for (let i = 0; i < numSamples; i++) {
    view.setInt16(44 + i * 2, i % 2 === 0 ? 1 : -1, true);
  }
  return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
}

let cachedSilentWavUri: string | null = null;
function getSilentWavUri(): string {
  if (!cachedSilentWavUri) cachedSilentWavUri = createSilentWavDataUri();
  return cachedSilentWavUri;
}

function buildEqualPowerCurves(
  startGain: number,
  targetGain = 1,
): { inCurve: Float32Array; outCurve: Float32Array } {
  const inCurve = new Float32Array(CURVE_STEPS);
  const outCurve = new Float32Array(CURVE_STEPS);
  for (let i = 0; i < CURVE_STEPS; i++) {
    const t = i / (CURVE_STEPS - 1);
    const s = t * t * (3 - 2 * t);
    inCurve[i] = Math.sin(s * Math.PI * 0.5) * targetGain;
    outCurve[i] = Math.cos(s * Math.PI * 0.5) * startGain;
  }
  return { inCurve, outCurve };
}

/**
 * Pure Web Audio API dual-voice crossfader using decoded AudioBuffers.
 * Uses non-blocking unlock + silent 1-sample prime so scroll gestures never deadlock
 * AudioContext.resume() on mobile browsers, while delivering smooth loudness-matched,
 * reverb-blurred dip-and-bloom dissolves across scenes and chapters.
 */
export class CrossfadeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbInput: GainNode | null = null;
  private focusAudio: HTMLAudioElement | null = null;
  private currentVoice: ActiveVoice | null = null;
  private outgoingVoices = new Set<ActiveVoice>();
  private outgoingTimers = new Map<ActiveVoice, number>();
  private targetSrc: string | null = null;
  private opSeq = 0;
  private loopTimerId: number | null = null;
  private bufferCache = new Map<string, AnalyzedBuffer>();
  private rawCache = new Map<string, Promise<ArrayBuffer>>();
  private decodeInflight = new Map<string, Promise<AnalyzedBuffer>>();
  private isPlaying = false;
  private isMuted = false;
  private onStateChange?: (state: CrossfadeState) => void;
  private onContextUnlocked?: () => void;

  constructor(
    onStateChange?: (state: CrossfadeState) => void,
    onContextUnlocked?: () => void,
  ) {
    this.onStateChange = onStateChange;
    this.onContextUnlocked = onContextUnlocked;
  }

  private getOrCreateContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this.isMuted ? 0 : 1;
    master.connect(ctx.destination);

    // Shared warm algorithmic reverb bus used strictly as a smooth transition blur wash
    const reverbIn = ctx.createGain();
    reverbIn.gain.value = 1;
    const convolver = ctx.createConvolver();
    convolver.buffer = createWarmReverbImpulse(ctx, 2.6, 2.8);
    const reverbDamp = ctx.createBiquadFilter();
    reverbDamp.type = "lowpass";
    reverbDamp.frequency.value = 2800;
    reverbDamp.Q.value = 0.5;
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.85;

    reverbIn.connect(convolver);
    convolver.connect(reverbDamp);
    reverbDamp.connect(reverbReturn);
    reverbReturn.connect(master);

    ctx.onstatechange = () => {
      if (ctx.state === "running") {
        this.onContextUnlocked?.();
      } else if (ctx.state === "suspended" && this.isPlaying) {
        this.isPlaying = false;
        this.stopAllVoices();
        this.onStateChange?.("idle");
      }
    };
    this.ctx = ctx;
    this.masterGain = master;
    this.reverbInput = reverbIn;
    return ctx;
  }

  private ensureFocusAudio(): HTMLAudioElement | null {
    if (typeof Audio === "undefined") return null;
    if (this.focusAudio) return this.focusAudio;
    const el = new Audio(getSilentWavUri());
    el.loop = true;
    el.preload = "auto";
    el.volume = 1;
    el.setAttribute("playsinline", "true");
    this.focusAudio = el;
    return el;
  }

  private claimMediaFocus(): void {
    const el = this.ensureFocusAudio();
    if (el && el.paused) {
      void el.play().catch(() => {});
    }
    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = "playing";
      } catch {
        // Ignore
      }
    }
  }

  private releaseMediaFocus(): void {
    if (this.focusAudio && !this.focusAudio.paused) {
      this.focusAudio.pause();
    }
    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = "paused";
      } catch {
        // Ignore
      }
    }
  }

  setMediaMetadata(meta: { title: string; artist: string; album?: string }): void {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      if (typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: meta.title,
          artist: meta.artist,
          album: meta.album ?? "Resonare",
        });
      }
    } catch {
      // Ignore
    }
  }

  /**
   * Non-blocking unlock safe to call on every user interaction (pointerdown, touchend, click, keydown).
   * Claims primary OS audio focus and wakes AudioContext without ever deadlocking.
   */
  tryUnlock(): boolean {
    const ctx = this.getOrCreateContext();
    if (!ctx) return false;
    this.claimMediaFocus();
    if (ctx.state === "running") return true;

    try {
      const silent = ctx.createBuffer(1, 1, 22050);
      const prime = ctx.createBufferSource();
      prime.buffer = silent;
      prime.connect(ctx.destination);
      prime.start(0);
    } catch {
      // Ignore prime errors
    }

    try {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === "running") {
            this.onContextUnlocked?.();
          }
        })
        .catch(() => {});
    } catch {
      // Ignore
    }
    return (ctx.state as AudioContextState) === "running";
  }

  isUnlocked(): boolean {
    return this.ctx?.state === "running";
  }

  private fetchRaw(url: string): Promise<ArrayBuffer> {
    const existing = this.rawCache.get(url);
    if (existing) return existing;
    const promise = fetch(url, { credentials: "same-origin" })
      .then((res) => {
        if (!res.ok) throw new Error(`Audio fetch failed (${res.status})`);
        return res.arrayBuffer();
      })
      .catch((err) => {
        this.rawCache.delete(url);
        throw err;
      });
    this.rawCache.set(url, promise);
    return promise;
  }

  private async loadBuffer(ctx: AudioContext, url: string): Promise<AnalyzedBuffer> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const inflight = this.decodeInflight.get(url);
    if (inflight) return inflight;

    const promise = (async () => {
      const raw = await this.fetchRaw(url);
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      const analysis = analyzeAudioBuffer(decoded);
      const entry: AnalyzedBuffer = {
        buffer: decoded,
        start: analysis.start,
        end: analysis.end,
        normGain: analysis.normGain,
      };
      this.bufferCache.set(url, entry);
      return entry;
    })().finally(() => {
      this.decodeInflight.delete(url);
    });

    this.decodeInflight.set(url, promise);
    return promise;
  }

  private clearLoopTimer(): void {
    if (this.loopTimerId !== null) {
      window.clearTimeout(this.loopTimerId);
      this.loopTimerId = null;
    }
  }

  private scheduleVoiceCleanup(voice: ActiveVoice, delayMs: number, onDone?: () => void): void {
    const existing = this.outgoingTimers.get(voice);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    const timer = window.setTimeout(() => {
      this.outgoingTimers.delete(voice);
      this.stopVoice(voice);
      this.outgoingVoices.delete(voice);
      onDone?.();
    }, delayMs);
    this.outgoingTimers.set(voice, timer);
  }

  /**
   * Smoothly dissolves any already-fading voices when the reader scrolls quickly
   * across multiple scenes, preventing voice pile-up or abrupt hard cuts.
   */
  private gentlyFlushOutgoing(now: number, flushSec = 0.85): void {
    for (const oldVoice of this.outgoingVoices) {
      try {
        const curDry = Math.max(0.0001, oldVoice.gain.gain.value);
        const curWet = Math.max(0.0001, oldVoice.wetSend.gain.value);
        oldVoice.gain.gain.cancelScheduledValues(now);
        oldVoice.gain.gain.setValueAtTime(curDry, now);
        oldVoice.gain.gain.exponentialRampToValueAtTime(0.0001, now + flushSec);

        oldVoice.wetSend.gain.cancelScheduledValues(now);
        oldVoice.wetSend.gain.setValueAtTime(curWet, now);
        oldVoice.wetSend.gain.exponentialRampToValueAtTime(0.0001, now + flushSec);
      } catch {
        // Ignore ramp errors on ending voice
      }
      this.scheduleVoiceCleanup(oldVoice, Math.round(flushSec * 1000) + 120);
    }
  }

  private createVoiceNodes(ctx: AudioContext, buffer: AudioBuffer): {
    source: AudioBufferSourceNode;
    filter: BiquadFilterNode;
    gain: GainNode;
    wetSend: GainNode;
  } {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = false;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.5;

    const gain = ctx.createGain();
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.0001;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    if (this.reverbInput) {
      filter.connect(wetSend);
      wetSend.connect(this.reverbInput);
    }
    return { source, filter, gain, wetSend };
  }

  /**
   * Schedules a smooth equal-power self-crossfade before the audible tail ends
   * (skipping trailing dead air) so looped playback never dips into silence.
   */
  private scheduleSeamlessLoop(voice: ActiveVoice, currentOffsetSec = voice.audibleStart): void {
    this.clearLoopTimer();
    const playableDur = voice.audibleEnd - voice.audibleStart;
    if (!Number.isFinite(playableDur) || playableDur <= 3) return;
    const overlapSec = Math.min(3.5, Math.max(1.2, playableDur * 0.12));
    const remainingDur = Math.max(0.4, voice.audibleEnd - currentOffsetSec);
    const triggerDelayMs = Math.max(250, Math.round((remainingDur - overlapSec) * 1000));

    this.loopTimerId = window.setTimeout(() => {
      this.loopTimerId = null;
      if (!this.isPlaying || this.currentVoice !== voice || !this.ctx || !this.masterGain) {
        return;
      }
      if (this.ctx.state !== "running") return;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const {
        source: nextSource,
        filter: nextFilter,
        gain: nextGain,
        wetSend: nextWetSend,
      } = this.createVoiceNodes(ctx, voice.buffer);

      nextFilter.frequency.setValueAtTime(18000, now);

      const startGain = Math.max(0.001, Math.min(MAX_NORM_GAIN, voice.gain.gain.value || voice.normGain));
      const { inCurve, outCurve } = buildEqualPowerCurves(startGain, voice.normGain);

      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueCurveAtTime(outCurve, now, overlapSec);

      nextGain.gain.setValueAtTime(0.0001, now);
      nextGain.gain.setValueCurveAtTime(inCurve, now, overlapSec);
      nextWetSend.gain.setValueAtTime(0.0001, now);
      nextSource.start(now, voice.audibleStart);

      const nextVoice: ActiveVoice = {
        src: voice.src,
        buffer: voice.buffer,
        audibleStart: voice.audibleStart,
        audibleEnd: voice.audibleEnd,
        normGain: voice.normGain,
        startedAtCtxTime: now,
        startedAtOffset: voice.audibleStart,
        source: nextSource,
        filter: nextFilter,
        gain: nextGain,
        wetSend: nextWetSend,
      };
      this.outgoingVoices.add(voice);
      this.currentVoice = nextVoice;
      this.scheduleSeamlessLoop(nextVoice, voice.audibleStart);

      this.scheduleVoiceCleanup(voice, Math.round(overlapSec * 1000) + 120, () => {
        if (this.currentVoice === nextVoice && this.ctx) {
          nextVoice.gain.gain.cancelScheduledValues(this.ctx.currentTime);
          nextVoice.gain.gain.setValueAtTime(nextVoice.normGain, this.ctx.currentTime);
        }
      });
    }, triggerDelayMs);
  }

  private stopVoice(voice: ActiveVoice): void {
    const timer = this.outgoingTimers.get(voice);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.outgoingTimers.delete(voice);
    }
    try {
      voice.source.stop();
    } catch {
      // Already stopped
    }
    try {
      voice.source.disconnect();
      voice.filter.disconnect();
      voice.gain.disconnect();
      voice.wetSend.disconnect();
    } catch {
      // Already disconnected
    }
  }

  private stopAllVoices(): void {
    this.clearLoopTimer();
    if (this.currentVoice) {
      this.stopVoice(this.currentVoice);
      this.currentVoice = null;
    }
    for (const v of [...this.outgoingVoices]) {
      this.stopVoice(v);
    }
    this.outgoingVoices.clear();
  }

  preload(urls: Array<string | null | undefined>): void {
    for (const url of urls) {
      if (!url) continue;
      void this.fetchRaw(url).catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.06);
    }
  }

  /**
   * Returns the active track's URL and live playback offset in seconds (if currently playing).
   */
  getCurrentPlaybackPosition(): { src: string; offsetSec: number } | null {
    if (!this.isPlaying || !this.currentVoice || !this.ctx) return null;
    const v = this.currentVoice;
    const elapsed = Math.max(0, this.ctx.currentTime - v.startedAtCtxTime);
    const playable = Math.max(0.1, v.audibleEnd - v.audibleStart);
    const rawOffset = v.startedAtOffset + elapsed;
    const offsetSec =
      rawOffset <= v.audibleEnd
        ? rawOffset
        : v.audibleStart + ((rawOffset - v.audibleStart) % playable);
    return { src: v.src, offsetSec };
  }

  async playOrTransition(
    nextSrc: string | null,
    fadeMs = 4800,
    options?: PlayTransitionOptions,
  ): Promise<boolean> {
    const ctx = this.getOrCreateContext();
    if (!ctx || !this.masterGain) return false;

    if (ctx.state === "suspended") {
      this.tryUnlock();
      // Wait briefly (max 250ms) for gesture-triggered resume without ever deadlocking
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
      ]);
    }
    if (ctx.state !== "running") {
      return false;
    }

    if (!nextSrc) {
      this.isPlaying = true;
      this.targetSrc = null;
      this.fadeToSilence(Math.min(fadeMs, 3400));
      return true;
    }

    if (
      this.isPlaying &&
      this.targetSrc === nextSrc &&
      (this.currentVoice?.src === nextSrc || this.decodeInflight.has(nextSrc))
    ) {
      return true;
    }

    const op = ++this.opSeq;
    this.isPlaying = true;
    this.targetSrc = nextSrc;
    this.claimMediaFocus();

    let loaded: AnalyzedBuffer;
    try {
      loaded = await this.loadBuffer(ctx, nextSrc);
    } catch {
      if (this.opSeq === op) {
        this.isPlaying = false;
        this.targetSrc = null;
        this.onStateChange?.("idle");
      }
      return false;
    }

    if (this.opSeq !== op || !this.isPlaying || ctx.state !== "running") {
      return false;
    }

    const startOffset = computeStartOffsetSec({
      audibleStart: loaded.start,
      audibleEnd: loaded.end,
      startProgress: options?.startProgress,
      startOffsetSec: options?.startOffsetSec,
    });

    const { source, filter, gain, wetSend } = this.createVoiceNodes(ctx, loaded.buffer);
    const prevVoice = this.currentVoice;
    const now = ctx.currentTime;
    const nextVoice: ActiveVoice = {
      src: nextSrc,
      buffer: loaded.buffer,
      audibleStart: loaded.start,
      audibleEnd: loaded.end,
      normGain: loaded.normGain,
      startedAtCtxTime: now,
      startedAtOffset: startOffset,
      source,
      filter,
      gain,
      wetSend,
    };

    if (!prevVoice) {
      filter.frequency.setValueAtTime(18000, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(loaded.normGain, now + 0.3);
      wetSend.gain.setValueAtTime(0.0001, now);
      source.start(now, startOffset);
      this.currentVoice = nextVoice;
      this.scheduleSeamlessLoop(nextVoice, startOffset);
      this.onStateChange?.("playing");
      return true;
    }

    // Gently flush any earlier rapid-scroll outgoing voices so nothing piles up or hard-cuts
    this.gentlyFlushOutgoing(now, 0.85);
    this.clearLoopTimer();

    const fadeSec = Math.max(1.2, fadeMs / 1000);
    const startGain = Math.max(
      0.001,
      Math.min(MAX_NORM_GAIN, prevVoice.gain.gain.value || prevVoice.normGain),
    );
    const { outDry, inDry, outWet, inWet } = buildBlurTransitionCurves(startGain, loaded.normGain);

    // Outgoing voice: soften edges into warm distance (420 Hz) and dissolve into reverb tail
    prevVoice.gain.gain.cancelScheduledValues(now);
    prevVoice.gain.gain.setValueCurveAtTime(outDry, now, fadeSec);
    prevVoice.wetSend.gain.cancelScheduledValues(now);
    prevVoice.wetSend.gain.setValueCurveAtTime(outWet, now, fadeSec);
    prevVoice.filter.frequency.cancelScheduledValues(now);
    prevVoice.filter.frequency.setValueAtTime(
      Math.max(420, prevVoice.filter.frequency.value || 18000),
      now,
    );
    prevVoice.filter.frequency.exponentialRampToValueAtTime(420, now + fadeSec * 0.72);

    // Incoming voice: emerge softly from that same warm reverb mist, then focus to crisp clarity
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(18000, now + fadeSec * 0.94);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setValueCurveAtTime(inDry, now, fadeSec);
    wetSend.gain.setValueAtTime(0.0001, now);
    wetSend.gain.setValueCurveAtTime(inWet, now, fadeSec);
    source.start(now, startOffset);

    this.outgoingVoices.add(prevVoice);
    this.currentVoice = nextVoice;
    this.scheduleSeamlessLoop(nextVoice, startOffset);
    this.onStateChange?.("blending");

    this.scheduleVoiceCleanup(prevVoice, Math.round(fadeSec * 1000) + 180, () => {
      if (this.currentVoice === nextVoice && this.ctx) {
        const doneAt = this.ctx.currentTime;
        nextVoice.gain.gain.cancelScheduledValues(doneAt);
        nextVoice.gain.gain.setValueAtTime(nextVoice.normGain, doneAt);
        nextVoice.wetSend.gain.cancelScheduledValues(doneAt);
        nextVoice.wetSend.gain.setValueAtTime(0.0001, doneAt);
        nextVoice.filter.frequency.cancelScheduledValues(doneAt);
        nextVoice.filter.frequency.setValueAtTime(18000, doneAt);
        this.onStateChange?.("playing");
      }
    });

    return true;
  }

  fadeToSilence(fadeMs = 3400): void {
    this.clearLoopTimer();
    const prevVoice = this.currentVoice;
    this.currentVoice = null;
    this.targetSrc = null;

    if (!prevVoice || !this.ctx) {
      this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      return;
    }

    const now = this.ctx.currentTime;
    this.gentlyFlushOutgoing(now, 0.7);
    const fadeSec = Math.max(0.6, fadeMs / 1000);
    const startGain = Math.max(
      0.001,
      Math.min(MAX_NORM_GAIN, prevVoice.gain.gain.value || prevVoice.normGain),
    );
    const { outDry, outWet } = buildBlurTransitionCurves(startGain, 1);

    prevVoice.gain.gain.cancelScheduledValues(now);
    prevVoice.gain.gain.setValueCurveAtTime(outDry, now, fadeSec);
    prevVoice.wetSend.gain.cancelScheduledValues(now);
    prevVoice.wetSend.gain.setValueCurveAtTime(outWet, now, fadeSec);
    prevVoice.filter.frequency.cancelScheduledValues(now);
    prevVoice.filter.frequency.setValueAtTime(
      Math.max(420, prevVoice.filter.frequency.value || 18000),
      now,
    );
    prevVoice.filter.frequency.exponentialRampToValueAtTime(420, now + fadeSec * 0.85);
    this.outgoingVoices.add(prevVoice);
    this.onStateChange?.("blending");

    this.scheduleVoiceCleanup(prevVoice, Math.round(fadeSec * 1000) + 180, () => {
      if (!this.currentVoice) {
        this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      }
    });
  }

  pause(): void {
    this.opSeq += 1;
    this.isPlaying = false;
    this.targetSrc = null;
    this.stopAllVoices();
    this.releaseMediaFocus();
    this.onStateChange?.("idle");
  }

  dispose(): void {
    this.pause();
    if (this.focusAudio) {
      this.focusAudio.src = "";
      this.focusAudio = null;
    }
    this.bufferCache.clear();
    this.rawCache.clear();
    this.decodeInflight.clear();
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.reverbInput = null;
    }
  }
}
