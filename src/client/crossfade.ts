export type CrossfadeState = "idle" | "playing" | "blending" | "silence";

interface AudioDeck {
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  filter: BiquadFilterNode | null;
  gain: GainNode | null;
}

const CURVE_STEPS = 64;

function buildEqualPowerCurves(startGain: number): { inCurve: Float32Array; outCurve: Float32Array } {
  const inCurve = new Float32Array(CURVE_STEPS);
  const outCurve = new Float32Array(CURVE_STEPS);
  for (let i = 0; i < CURVE_STEPS; i++) {
    const t = i / (CURVE_STEPS - 1);
    // Smoothstep-shaped equal-power crossfade so both endpoints ease softly
    const s = t * t * (3 - 2 * t);
    inCurve[i] = Math.sin(s * Math.PI * 0.5);
    outCurve[i] = Math.cos(s * Math.PI * 0.5) * startGain;
  }
  return { inCurve, outCurve };
}

/**
 * Dual-deck Web Audio API equal-power + low-pass filter crossfader.
 * Routes both HTMLAudioElements through GainNodes and gentle BiquadFilters so
 * fades work reliably on mobile browsers (where element.volume is read-only)
 * and distinct musical scenes dissolve seamlessly across a ~4.5s overlap.
 */
export class CrossfadeAudioEngine {
  private decks: [AudioDeck, AudioDeck];
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeIdx: 0 | 1 = 0;
  private activeSrc: string | null = null;
  private rafId: number | null = null;
  private fadeTimerId: number | null = null;
  private preloadedUrls = new Set<string>();
  private isPlaying = false;
  private isMuted = false;
  private onStateChange?: (state: CrossfadeState) => void;

  constructor(onStateChange?: (state: CrossfadeState) => void) {
    this.onStateChange = onStateChange;
    this.decks = [this.createDeck(), this.createDeck()];
  }

  private createDeck(): AudioDeck {
    const el = new Audio();
    el.preload = "auto";
    el.loop = true;
    el.crossOrigin = "anonymous";
    el.setAttribute("playsinline", "true");
    return { el, source: null, filter: null, gain: null };
  }

  private ensureAudioGraph(): boolean {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = this.isMuted ? 0 : 1;
      master.connect(ctx.destination);

      for (const deck of this.decks) {
        const source = ctx.createMediaElementSource(deck.el);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 18000;
        filter.Q.value = 0.5;
        const gain = ctx.createGain();
        gain.gain.value = 0;

        source.connect(filter);
        filter.connect(gain);
        gain.connect(master);

        deck.source = source;
        deck.filter = filter;
        deck.gain = gain;
      }

      this.ctx = ctx;
      this.masterGain = master;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  private cancelFade(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.fadeTimerId !== null) {
      window.clearTimeout(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  preload(urls: Array<string | null | undefined>): void {
    for (const url of urls) {
      if (!url || this.preloadedUrls.has(url)) continue;
      this.preloadedUrls.add(url);
      void fetch(url, { credentials: "same-origin" }).catch(() => {
        this.preloadedUrls.delete(url);
      });
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.decks[0].el.muted = muted;
    this.decks[1].el.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.08);
    }
  }

  async playOrTransition(nextSrc: string | null, fadeMs = 4500): Promise<boolean> {
    this.isPlaying = true;
    const hasGraph = this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === "suspended") {
      await this.ctx.resume().catch(() => {});
    }

    if (!nextSrc) {
      this.fadeToSilence(Math.min(fadeMs, 3000));
      return true;
    }

    const currentDeck = this.decks[this.activeIdx];
    if (this.activeSrc === nextSrc) {
      if (currentDeck.el.paused) {
        if (hasGraph && this.ctx && currentDeck.gain && currentDeck.filter) {
          const now = this.ctx.currentTime;
          currentDeck.gain.gain.cancelScheduledValues(now);
          currentDeck.gain.gain.setValueAtTime(0.001, now);
          currentDeck.gain.gain.linearRampToValueAtTime(1, now + 0.9);
          currentDeck.filter.frequency.cancelScheduledValues(now);
          currentDeck.filter.frequency.setValueAtTime(18000, now);
        } else {
          currentDeck.el.volume = 1;
        }
        try {
          await currentDeck.el.play();
        } catch {
          this.isPlaying = false;
          this.onStateChange?.("idle");
          return false;
        }
      }
      this.onStateChange?.("playing");
      return true;
    }

    this.cancelFade();
    const nextIdx: 0 | 1 = this.activeIdx === 0 ? 1 : 0;
    const nextDeck = this.decks[nextIdx];
    const hadPrevious = Boolean(this.activeSrc && !currentDeck.el.paused);

    nextDeck.el.src = nextSrc;
    nextDeck.el.currentTime = 0;
    nextDeck.el.muted = this.isMuted;

    if (hasGraph && this.ctx && nextDeck.gain && nextDeck.filter) {
      const now = this.ctx.currentTime;
      nextDeck.el.volume = 1;
      nextDeck.gain.gain.cancelScheduledValues(now);
      nextDeck.gain.gain.setValueAtTime(hadPrevious ? 0.0001 : 0.001, now);
      nextDeck.filter.frequency.cancelScheduledValues(now);
      nextDeck.filter.frequency.setValueAtTime(hadPrevious ? 950 : 18000, now);
    } else {
      nextDeck.el.volume = hadPrevious ? 0 : 1;
    }

    try {
      await nextDeck.el.play();
    } catch {
      this.isPlaying = false;
      this.onStateChange?.("idle");
      return false;
    }

    this.activeIdx = nextIdx;
    this.activeSrc = nextSrc;

    if (!hadPrevious) {
      currentDeck.el.pause();
      if (hasGraph && this.ctx && nextDeck.gain && currentDeck.gain) {
        const now = this.ctx.currentTime;
        currentDeck.gain.gain.cancelScheduledValues(now);
        currentDeck.gain.gain.setValueAtTime(0, now);
        nextDeck.gain.gain.cancelScheduledValues(now);
        nextDeck.gain.gain.setValueAtTime(0.001, now);
        nextDeck.gain.gain.linearRampToValueAtTime(1, now + 1.2);
      }
      this.onStateChange?.("playing");
      return true;
    }

    this.onStateChange?.("blending");
    const fadeSec = Math.max(0.5, fadeMs / 1000);

    if (
      hasGraph &&
      this.ctx &&
      nextDeck.gain &&
      currentDeck.gain &&
      nextDeck.filter &&
      currentDeck.filter
    ) {
      const now = this.ctx.currentTime;
      const startGain = Math.max(0.001, Math.min(1, currentDeck.gain.gain.value || 1));
      const { inCurve, outCurve } = buildEqualPowerCurves(startGain);

      currentDeck.gain.gain.cancelScheduledValues(now);
      currentDeck.gain.gain.setValueCurveAtTime(outCurve, now, fadeSec);
      currentDeck.filter.frequency.cancelScheduledValues(now);
      currentDeck.filter.frequency.setValueAtTime(
        Math.max(950, currentDeck.filter.frequency.value || 18000),
        now,
      );
      currentDeck.filter.frequency.exponentialRampToValueAtTime(950, now + fadeSec * 0.85);

      nextDeck.gain.gain.cancelScheduledValues(now);
      nextDeck.gain.gain.setValueCurveAtTime(inCurve, now, fadeSec);
      nextDeck.filter.frequency.cancelScheduledValues(now);
      nextDeck.filter.frequency.setValueAtTime(950, now);
      nextDeck.filter.frequency.exponentialRampToValueAtTime(18000, now + fadeSec * 0.9);

      this.fadeTimerId = window.setTimeout(() => {
        this.fadeTimerId = null;
        currentDeck.el.pause();
        if (this.ctx && currentDeck.gain && currentDeck.filter && nextDeck.gain && nextDeck.filter) {
          const doneAt = this.ctx.currentTime;
          currentDeck.gain.gain.setValueAtTime(0, doneAt);
          currentDeck.filter.frequency.setValueAtTime(18000, doneAt);
          nextDeck.gain.gain.setValueAtTime(1, doneAt);
          nextDeck.filter.frequency.setValueAtTime(18000, doneAt);
        }
        this.onStateChange?.("playing");
      }, fadeMs + 80);
      return true;
    }

    // Fallback when AudioContext is unavailable
    const startTime = performance.now();
    const startVol = currentDeck.el.volume;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / fadeMs);
      const s = t * t * (3 - 2 * t);
      nextDeck.el.volume = Math.max(0, Math.min(1, Math.sin(s * Math.PI * 0.5)));
      currentDeck.el.volume = Math.max(0, Math.min(1, Math.cos(s * Math.PI * 0.5) * startVol));
      if (t < 1) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
        currentDeck.el.pause();
        currentDeck.el.volume = 0;
        nextDeck.el.volume = 1;
        this.onStateChange?.("playing");
      }
    };
    this.rafId = requestAnimationFrame(step);
    return true;
  }

  fadeToSilence(fadeMs = 2800): void {
    this.cancelFade();
    const currentDeck = this.decks[this.activeIdx];
    this.activeSrc = null;
    if (currentDeck.el.paused) {
      this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      return;
    }

    this.onStateChange?.("blending");
    if (this.ctx && currentDeck.gain && currentDeck.filter) {
      const now = this.ctx.currentTime;
      const fadeSec = Math.max(0.4, fadeMs / 1000);
      const startGain = Math.max(0.001, Math.min(1, currentDeck.gain.gain.value || 1));
      const { outCurve } = buildEqualPowerCurves(startGain);
      currentDeck.gain.gain.cancelScheduledValues(now);
      currentDeck.gain.gain.setValueCurveAtTime(outCurve, now, fadeSec);
      currentDeck.filter.frequency.cancelScheduledValues(now);
      currentDeck.filter.frequency.setValueAtTime(18000, now);
      currentDeck.filter.frequency.exponentialRampToValueAtTime(800, now + fadeSec);
      this.fadeTimerId = window.setTimeout(() => {
        this.fadeTimerId = null;
        currentDeck.el.pause();
        if (this.ctx && currentDeck.gain && currentDeck.filter) {
          const doneAt = this.ctx.currentTime;
          currentDeck.gain.gain.setValueAtTime(0, doneAt);
          currentDeck.filter.frequency.setValueAtTime(18000, doneAt);
        }
        this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      }, fadeMs + 60);
      return;
    }

    const startTime = performance.now();
    const startVol = currentDeck.el.volume;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / fadeMs);
      currentDeck.el.volume = Math.max(0, startVol * (1 - t));
      if (t < 1) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
        currentDeck.el.pause();
        currentDeck.el.volume = 0;
        this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  pause(): void {
    this.isPlaying = false;
    this.cancelFade();
    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const d of this.decks) {
        if (d.gain) {
          d.gain.gain.cancelScheduledValues(now);
          d.gain.gain.setValueAtTime(0, now);
        }
      }
    }
    this.decks[0].el.pause();
    this.decks[1].el.pause();
    this.onStateChange?.("idle");
  }

  dispose(): void {
    this.pause();
    this.decks[0].el.src = "";
    this.decks[1].el.src = "";
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
