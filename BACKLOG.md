# Resonare Backlog & Feature Flag Tracker

Living backlog for asynchronous mobile-first iteration.

## Feature Flag Policy
- **In Review:** Gated behind a named flag in `src/server/flags.ts`.
- **Approved:** Remove the flag wrapper and promote the code to permanent.
- **Rejected:** Delete the flag and all associated code (zero dead code).
- **Iterate:** Keep behind the flag and refine.

## Active Feature Flags (Ready for Review)

| Flag | Version | Status | Summary |
| :--- | :--- | :--- | :--- |
| `audioDecision` | `v1.6.0` | In Review | `gemini-4-neon` recommends `Score`, subtle non-musical `Ambience` soundbed (`lyria-4`), or zero-cost `Silence` (`$0.00`), with 3-way user override. |
| `sceneChunking` | `v1.6.0` | In Review | Splits long scenes/chapters on thematic shifts into sequential beats with per-beat audio mode, versioned audio + artwork takes, upfront spend preview, explicit per-beat / Generate All controls, and continuous sequential playback. |

## Up Next (Queued Iterations)

1. **`readerMode` (Flagged): Immersive Reading UI + Live WPM Tracker + Adaptive Crossfade Blending**
   - Distraction-free mobile reading view for chunked chapters (Bitter slab-serif typography, subtle sticky artwork header).
   - Measures real reading speed (live WPM) from scroll/paragraph dwell progress and offers one-tap WPM calibration for future track lengths.
   - Smooth Web Audio / dual-element equal-power crossfade between adjacent beat soundtracks as the reader scrolls across thematic shifts (plus soft looping/tail blend when reading slower than a beat's track duration, avoiding wasteful regeneration).
2. **`referenceStory` (Flagged): 1-Tap Reference Chapter Loader (`MysticScribe` Zenith Empire)**
   - One-tap loader on mobile to import Chapter 1, 2, or 3 of *Zenith Empire* (`JawandS/MysticScribe`) without copy-pasting 1,300+ words on a phone.
3. **Reader Pacing Variants (A/B behind flags)**
   - Option A: Scroll-triggered beat transitions (IntersectionObserver on beat boundaries).
   - Option B: Tap-to-advance paginated reading cards (1 beat or page per swipe/tap) for exact reading-speed calibration and seamless beat transitions.
4. **Beat-to-Beat Musical Continuity**
   - Pass previous beat's key/motif summary (or `previous_interaction_id` option) when generating adjacent `score` beats so transitions feel like one cohesive film score.

## Recently Shipped (Permanent / Non-Flagged)
- `v1.6.0`: Mobile drawer fix (hamburger button stays anchored in top-left to toggle open/close).
- `v1.5.1`: Fixed `HEAD` auth for public OG preview images; ordered shared take page as Audio, Image, Scene, Details.
- `v1.5.0`: Public read-only take share links (`/s/:sceneId/:takeId`) with dynamic Open Graph / Twitter social previews.
- `v1.4.0`: Versioned artwork takes (`v1`, `v2`, ...) + upgraded scene subtext analysis to `gemini-4-neon`.
