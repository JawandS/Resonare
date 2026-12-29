export type CrossfadeState = "idle" | "playing" | "blending" | "silence";

interface ActiveVoice {
  src: string;
  buffer: AudioBuffer;
  audibleStart: number;
  audibleEnd: number;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

const CURVE_STEPS = 64;

/**
 * Scans a decoded AudioBuffer's channel data to trim leading and trailing dead air
 * (< ~-42 dBFS) so tracks start promptly and seamless loops never hit silent valleys.
 */
function detectAudibleBounds(buffer: AudioBuffer): { start: number; end: number } {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  if (len === 0 || sr <= 0) return { start: 0, end: 0 };

  const threshold = 0.008; // ~-42 dBFS
  const step = Math.max(1, Math.floor(sr / 200)); // 5ms scan buckets
  const channels = buffer.numberOfChannels;
  const data: Float32Array[] = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));

  const isAudible = (idx: number): boolean => {
    for (let c = 0; c < channels; c++) {
      if (Math.abs(data[c][idx]) >= threshold) return true;
    }
    return false;
  };

  let firstSample = 0;
  for (let i = 0; i < len; i += step) {
    if (isAudible(i)) {
      firstSample = Math.max(0, i - Math.floor(sr * 0.15));
      break;
    }
  }

  let lastSample = len;
  for (let i = len - 1; i >= firstSample; i -= step) {
    if (isAudible(i)) {
      lastSample = Math.min(len, i + Math.floor(sr * 0.25));
      break;
    }
  }

  const start = firstSample / sr;
  const end = lastSample / sr;
  if (end - start < 4) {
    return { start: 0, end: buffer.duration };
  }
  return { start, end };
}

/**
 * Generates a tiny valid 1-second 8kHz mono silent PCM WAV data URI.
 * Playing this on an unmuted HTMLAudioElement claims primary OS media audio focus
 * (pausing background music apps like Spotify/YouTube Music) and unlocks iOS silent-switch audio
 * while Web Audio handles glitch-free 4.5s filter crossfades.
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

function buildEqualPowerCurves(startGain: number): { inCurve: Float32Array; outCurve: Float32Array } {
  const inCurve = new Float32Array(CURVE_STEPS);
  const outCurve = new Float32Array(CURVE_STEPS);
  for (let i = 0; i < CURVE_STEPS; i++) {
    const t = i / (CURVE_STEPS - 1);
    const s = t * t * (3 - 2 * t);
    inCurve[i] = Math.sin(s * Math.PI * 0.5);
    outCurve[i] = Math.cos(s * Math.PI * 0.5) * startGain;
  }
  return { inCurve, outCurve };
}

/**
 * Pure Web Audio API dual-voice crossfader using decoded AudioBuffers.
 * Uses non-blocking unlock + silent 1-sample prime so scroll gestures never deadlock
 * AudioContext.resume() on mobile browsers, while delivering smooth 4.5s equal-power
 * + low-pass filter crossfades across scenes and chapters.
 */
export class CrossfadeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private focusAudio: HTMLAudioElement | null = null;
  private currentVoice: ActiveVoice | null = null;
  private outgoingVoices = new Set<ActiveVoice>();
  private targetSrc: string | null = null;
  private opSeq = 0;
  private fadeTimerId: number | null = null;
  private loopTimerId: number | null = null;
  private bufferCache = new Map<string, { buffer: AudioBuffer; start: number; end: number }>();
  private rawCache = new Map<string, Promise<ArrayBuffer>>();
  private decodeInflight = new Map<
    string,
    Promise<{ buffer: AudioBuffer; start: number; end: number }>
  >();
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
      void ctx.resume().then(() => {
        if (ctx.state === "running") {
          this.onContextUnlocked?.();
        }
      }).catch(() => {});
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

  private async loadBuffer(
    ctx: AudioContext,
    url: string,
  ): Promise<{ buffer: AudioBuffer; start: number; end: number }> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const inflight = this.decodeInflight.get(url);
    if (inflight) return inflight;

    const promise = (async () => {
      const raw = await this.fetchRaw(url);
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      const bounds = detectAudibleBounds(decoded);
      const entry = { buffer: decoded, start: bounds.start, end: bounds.end };
      this.bufferCache.set(url, entry);
      return entry;
    })().finally(() => {
      this.decodeInflight.delete(url);
    });

    this.decodeInflight.set(url, promise);
    return promise;
  }

  private clearFadeTimer(): void {
    if (this.fadeTimerId !== null) {
      window.clearTimeout(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  private clearLoopTimer(): void {
    if (this.loopTimerId !== null) {
      window.clearTimeout(this.loopTimerId);
      this.loopTimerId = null;
    }
  }

  /**
   * Schedules a smooth equal-power self-crossfade before the audible tail ends
   * (skipping trailing dead air) so looped playback never dips into silence.
   */
  private scheduleSeamlessLoop(voice: ActiveVoice): void {
    this.clearLoopTimer();
    const playableDur = voice.audibleEnd - voice.audibleStart;
    if (!Number.isFinite(playableDur) || playableDur <= 3) return;
    const overlapSec = Math.min(3.5, Math.max(1.2, playableDur * 0.12));
    const triggerDelayMs = Math.max(250, Math.round((playableDur - overlapSec) * 1000));

    this.loopTimerId = window.setTimeout(() => {
      this.loopTimerId = null;
      if (!this.isPlaying || this.currentVoice !== voice || !this.ctx || !this.masterGain) {
        return;
      }
      if (this.ctx.state !== "running") return;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const nextSource = ctx.createBufferSource();
      nextSource.buffer = voice.buffer;
      nextSource.loop = false;

      const nextFilter = ctx.createBiquadFilter();
      nextFilter.type = "lowpass";
      nextFilter.frequency.setValueAtTime(18000, now);
      nextFilter.Q.value = 0.5;

      const nextGain = ctx.createGain();
      nextSource.connect(nextFilter);
      nextFilter.connect(nextGain);
      nextGain.connect(this.masterGain);

      const startGain = Math.max(0.001, Math.min(1, voice.gain.gain.value || 1));
      const { inCurve, outCurve } = buildEqualPowerCurves(startGain);

      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueCurveAtTime(outCurve, now, overlapSec);

      nextGain.gain.setValueAtTime(0.0001, now);
      nextGain.gain.setValueCurveAtTime(inCurve, now, overlapSec);
      nextSource.start(now, voice.audibleStart);

      const nextVoice: ActiveVoice = {
        src: voice.src,
        buffer: voice.buffer,
        audibleStart: voice.audibleStart,
        audibleEnd: voice.audibleEnd,
        source: nextSource,
        filter: nextFilter,
        gain: nextGain,
      };
      this.outgoingVoices.add(voice);
      this.currentVoice = nextVoice;
      this.scheduleSeamlessLoop(nextVoice);

      window.setTimeout(() => {
        this.stopVoice(voice);
        this.outgoingVoices.delete(voice);
        if (this.currentVoice === nextVoice && this.ctx) {
          nextVoice.gain.gain.cancelScheduledValues(this.ctx.currentTime);
          nextVoice.gain.gain.setValueAtTime(1, this.ctx.currentTime);
        }
      }, Math.round(overlapSec * 1000) + 120);
    }, triggerDelayMs);
  }

  private stopVoice(voice: ActiveVoice): void {
    try {
      voice.source.stop();
    } catch {
      // Already stopped
    }
    try {
      voice.source.disconnect();
      voice.filter.disconnect();
      voice.gain.disconnect();
    } catch {
      // Already disconnected
    }
  }

  private stopAllVoices(): void {
    this.clearFadeTimer();
    this.clearLoopTimer();
    if (this.currentVoice) {
      this.stopVoice(this.currentVoice);
      this.currentVoice = null;
    }
    for (const v of this.outgoingVoices) {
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

  async playOrTransition(nextSrc: string | null, fadeMs = 4500): Promise<boolean> {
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
      this.fadeToSilence(Math.min(fadeMs, 2800));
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

    let loaded: { buffer: AudioBuffer; start: number; end: number };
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

    const source = ctx.createBufferSource();
    source.buffer = loaded.buffer;
    source.loop = false;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.5;

    const gain = ctx.createGain();
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    const prevVoice = this.currentVoice;
    const nextVoice: ActiveVoice = {
      src: nextSrc,
      buffer: loaded.buffer,
      audibleStart: loaded.start,
      audibleEnd: loaded.end,
      source,
      filter,
      gain,
    };
    const now = ctx.currentTime;

    if (!prevVoice) {
      filter.frequency.setValueAtTime(18000, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.65);
      source.start(now, loaded.start);
      this.currentVoice = nextVoice;
      this.scheduleSeamlessLoop(nextVoice);
      this.onStateChange?.("playing");
      return true;
    }

    this.clearFadeTimer();
    this.clearLoopTimer();
    const fadeSec = Math.max(0.5, fadeMs / 1000);
    const startGain = Math.max(0.001, Math.min(1, prevVoice.gain.gain.value || 1));
    const { inCurve, outCurve } = buildEqualPowerCurves(startGain);

    prevVoice.gain.gain.cancelScheduledValues(now);
    prevVoice.gain.gain.setValueCurveAtTime(outCurve, now, fadeSec);
    prevVoice.filter.frequency.cancelScheduledValues(now);
    prevVoice.filter.frequency.setValueAtTime(
      Math.max(950, prevVoice.filter.frequency.value || 18000),
      now,
    );
    prevVoice.filter.frequency.exponentialRampToValueAtTime(950, now + fadeSec * 0.85);

    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(18000, now + fadeSec * 0.9);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setValueCurveAtTime(inCurve, now, fadeSec);
    source.start(now, loaded.start);

    this.outgoingVoices.add(prevVoice);
    this.currentVoice = nextVoice;
    this.scheduleSeamlessLoop(nextVoice);
    this.onStateChange?.("blending");

    this.fadeTimerId = window.setTimeout(() => {
      this.fadeTimerId = null;
      this.stopVoice(prevVoice);
      this.outgoingVoices.delete(prevVoice);
      if (this.currentVoice === nextVoice && this.ctx) {
        const doneAt = this.ctx.currentTime;
        nextVoice.gain.gain.cancelScheduledValues(doneAt);
        nextVoice.gain.gain.setValueAtTime(1, doneAt);
        nextVoice.filter.frequency.cancelScheduledValues(doneAt);
        nextVoice.filter.frequency.setValueAtTime(18000, doneAt);
        this.onStateChange?.("playing");
      }
    }, fadeMs + 100);

    return true;
  }

  fadeToSilence(fadeMs = 2800): void {
    this.clearFadeTimer();
    this.clearLoopTimer();
    const prevVoice = this.currentVoice;
    this.currentVoice = null;
    this.targetSrc = null;

    if (!prevVoice || !this.ctx) {
      this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      return;
    }

    const now = this.ctx.currentTime;
    const fadeSec = Math.max(0.4, fadeMs / 1000);
    const startGain = Math.max(0.001, Math.min(1, prevVoice.gain.gain.value || 1));
    const { outCurve } = buildEqualPowerCurves(startGain);

    prevVoice.gain.gain.cancelScheduledValues(now);
    prevVoice.gain.gain.setValueCurveAtTime(outCurve, now, fadeSec);
    prevVoice.filter.frequency.cancelScheduledValues(now);
    prevVoice.filter.frequency.setValueAtTime(18000, now);
    prevVoice.filter.frequency.exponentialRampToValueAtTime(800, now + fadeSec);
    this.outgoingVoices.add(prevVoice);
    this.onStateChange?.("blending");

    this.fadeTimerId = window.setTimeout(() => {
      this.fadeTimerId = null;
      this.stopVoice(prevVoice);
      this.outgoingVoices.delete(prevVoice);
      this.onStateChange?.(this.isPlaying ? "silence" : "idle");
    }, fadeMs + 80);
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
    }
  }
}
