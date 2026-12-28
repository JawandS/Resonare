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
| `readerMode` | `v1.7.0` | In Review | Immersive mobile Reading UI (`Read` button) pitching both **Paged** and **Scroll** layouts, live measured WPM tracking + 1-tap calibration, and smooth dual-deck equal-power audio crossfading across beats (with soft loop blending and fade-to-silence). |
| `referenceStory` | `v1.7.0` | In Review | One-tap Library book icon to load bundled *Zenith Empire* Chapters 1–3 (`JawandS/MysticScribe`) directly on mobile without copy-pasting. |

## Up Next (Queued Ideas)

1. **Beat-to-Beat Musical Continuity (`beatContinuity`):** Pass the prior beat's key/motif summary (or optional `previous_interaction_id` chaining) when generating adjacent `score` beats so multi-beat chapters sound like one unified film score.
2. **Public Shareable Chapter Reader (`/c/:sceneId`):** Share an entire chunked chapter with crossfading audio + artwork so a friend can read and experience the full scored chapter on their phone.
3. **Reader Pacing Auto-Adapt:** Subtle playback-rate micro-adjustment (0.94x–1.06x) or smart outro fade when a reader's measured WPM finishes a beat ahead of the track's climax.
4. **Cross-Beat Visual Style Anchor:** Pass beat #1's artwork or an extracted art-bible prompt across beat #2..N artwork calls so characters and lighting stay visually consistent across a whole chapter.

## Recently Shipped (Permanent / Non-Flagged)
- `v1.6.0`: Mobile drawer fix (hamburger button stays anchored in top-left to toggle open/close).
- `v1.5.1`: Fixed `HEAD` auth for public OG preview images; ordered shared take page as Audio, Image, Scene, Details.
- `v1.5.0`: Public read-only take share links (`/s/:sceneId/:takeId`) with dynamic Open Graph / Twitter social previews.
- `v1.4.0`: Versioned artwork takes (`v1`, `v2`, ...) + upgraded scene subtext analysis to `gemini-4-neon`.
