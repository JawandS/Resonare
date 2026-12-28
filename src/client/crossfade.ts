export type CrossfadeState = "idle" | "playing" | "blending" | "silence";

/**
 * Dual-deck equal-power audio crossfader for smooth beat-to-beat soundtrack blending.
 * Uses two HTMLAudioElements so transitioning between beats crossfades smoothly over ~2.2s
 * and loops gently if a reader stays on a beat longer than its track duration.
 */
export class CrossfadeAudioEngine {
  private decks: [HTMLAudioElement, HTMLAudioElement];
  private activeIdx: 0 | 1 = 0;
  private activeSrc: string | null = null;
  private rafId: number | null = null;
  private isPlaying = false;
  private isMuted = false;
  private onStateChange?: (state: CrossfadeState) => void;

  constructor(onStateChange?: (state: CrossfadeState) => void) {
    this.onStateChange = onStateChange;
    const a = new Audio();
    const b = new Audio();
    a.preload = "auto";
    b.preload = "auto";
    a.loop = true;
    b.loop = true;
    this.decks = [a, b];
  }

  private cancelFade(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.decks[0].muted = muted;
    this.decks[1].muted = muted;
  }

  async playOrTransition(nextSrc: string | null, fadeMs = 2200): Promise<void> {
    this.isPlaying = true;
    if (!nextSrc) {
      this.fadeToSilence(Math.min(fadeMs, 1800));
      return;
    }

    const currentDeck = this.decks[this.activeIdx];
    if (this.activeSrc === nextSrc) {
      if (currentDeck.paused) {
        currentDeck.volume = 1;
        await currentDeck.play().catch(() => {});
      }
      this.onStateChange?.("playing");
      return;
    }

    this.cancelFade();
    const nextIdx: 0 | 1 = this.activeIdx === 0 ? 1 : 0;
    const nextDeck = this.decks[nextIdx];
    const hadPrevious = Boolean(this.activeSrc && !currentDeck.paused);

    nextDeck.src = nextSrc;
    nextDeck.currentTime = 0;
    nextDeck.muted = this.isMuted;
    nextDeck.volume = hadPrevious ? 0 : 1;

    try {
      await nextDeck.play();
    } catch {
      this.isPlaying = false;
      this.onStateChange?.("idle");
      return;
    }

    this.activeIdx = nextIdx;
    this.activeSrc = nextSrc;

    if (!hadPrevious) {
      currentDeck.pause();
      this.onStateChange?.("playing");
      return;
    }

    this.onStateChange?.("blending");
    const startTime = performance.now();
    const startVol = currentDeck.volume;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / fadeMs);
      const gainIn = Math.sin(t * Math.PI * 0.5);
      const gainOut = Math.cos(t * Math.PI * 0.5) * startVol;
      nextDeck.volume = Math.max(0, Math.min(1, gainIn));
      currentDeck.volume = Math.max(0, Math.min(1, gainOut));

      if (t < 1) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
        currentDeck.pause();
        currentDeck.volume = 0;
        nextDeck.volume = 1;
        this.onStateChange?.("playing");
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  fadeToSilence(fadeMs = 1800): void {
    this.cancelFade();
    const currentDeck = this.decks[this.activeIdx];
    this.activeSrc = null;
    if (currentDeck.paused || currentDeck.volume <= 0.01) {
      currentDeck.pause();
      currentDeck.volume = 0;
      this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      return;
    }

    this.onStateChange?.("blending");
    const startTime = performance.now();
    const startVol = currentDeck.volume;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / fadeMs);
      currentDeck.volume = Math.max(0, startVol * (1 - t));
      if (t < 1) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
        currentDeck.pause();
        currentDeck.volume = 0;
        this.onStateChange?.(this.isPlaying ? "silence" : "idle");
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  pause(): void {
    this.isPlaying = false;
    this.cancelFade();
    this.decks[0].pause();
    this.decks[1].pause();
    this.onStateChange?.("idle");
  }

  dispose(): void {
    this.pause();
    this.decks[0].src = "";
    this.decks[1].src = "";
  }
}
