# Resonare Backlog & Feature Flag Tracker

Living backlog for asynchronous mobile-first iteration.

## Feature Flag Policy
- **In Review:** Gated behind a named flag in `src/server/flags.ts`.
- **Approved:** Remove the flag wrapper and promote the code to permanent.
- **Rejected:** Delete the flag and all associated code (zero dead code).

## Active Feature Flags

| Flag | Version | Status | Summary |
| :--- | :--- | :--- | :--- |
| `referenceStory` | `v2.0.0` | In Review | One-tap import for rewritten *Zenith Empire* Chapters 1 to 3 into a book with automatic production. |

## Promoted to Core (`v2.8.0`)
- **Library Shelves (`Promoted` vs `Test`):** Organized the Books sidebar and mobile drawer into `Promoted` and collapsible `Test` shelves, with one-tap Promote/Test toggling in Debug Mode and `category` support on `/api/books`.

## Promoted to Core (`v2.7.0`)
- **Genre-Generalizable Direction & Diegetic Music Fidelity:** Removed hardcoded chamber/cello/oil-painting bias across `gemini-4-neon`, `lyria-4`, and `gemini-nano-banana-2.1` prompts; honored diegetic music described in prose and restored deliberate `silence` as a first-class option alongside `score` and genre-matched `ambience`.
- **Per-Book Context Reset (`POST /api/books/:bookId/reset-context`):** Cleanly wipes a book's art style, musical palette, characters/states, and chapter summaries (with optional sequential `reproduce: true`) via API or Debug Notes modal.

## Promoted to Core (`v2.6.0`)
- **Scroll-Up Top Menu + Tap-to-Toggle Audio + Silence Trimming:** Top masthead hides while scrolling down on mobile and slides back in on scroll-up; tapping prose toggles Play/Pause while scrolling never stops audio; `CrossfadeAudioEngine` trims leading/trailing dead air (`< -42 dBFS`) and `lyria-4` prompts enforce continuous audible presence.

## Promoted to Core (`v2.5.0`)
- **Self-Sufficient Book Context & Tonal Continuity:** Persistent `musicalPalette`, per-chapter `storySummary` and `endingTone`, and prior-chapter/prior-scene tonal handoffs automatically guide `gemini-4-neon` and `lyria-4` across chapters so opening scenes inherit the lingering weight of preceding events while every scene keeps a distinct cue.
- **Seamless Track Looping & Scene-Length-Adaptive Transitions:** Equal-power self-crossfade eliminates loop seams, and crossfade/debounce speeds scale automatically (`1.2s` to `4.5s`) from the shorter of the outgoing and incoming scenes.
- **Near-Future Quiet Sci-Fi Test Book (*Cold Relay*):** Two grounded, show-don't-tell chapters with colon titles (`Chapter 1: Dead Cable`, `Chapter 2: Below the Ice`).

## Promoted to Core (`v2.4.0`)
- **Reader Mode vs Debug Mode:** Replaced the API-key icon with a Debug toggle; Reader Mode strips all metadata, scene counts, WPM, costs, mute/link icons, and authoring controls, using an auto-hiding Play/Pause floating control (hidden while scrolling down, revealed on scroll up) and a real modal dialog for Debug director notes.
- **Reliable Auto-Start + Saved Reading Position:** Non-blocking Web Audio unlock starts music immediately on first page interaction (including after refresh) unless paused, and `localStorage` restores the reader's exact book, scene, and scroll position automatically.

## Promoted to Core (`v2.3.0`)
- **Infinite Scroll Per Book + Book/Chapter Social Previews:** All chapters of a book stream as one continuous infinite scroll with editorial chapter titles between chapters and cross-chapter Web Audio crossfading. Root `/`, `/?book=...`, and `/?chapter=...` links render dynamic Open Graph & Twitter large-image social previews backed by the book/chapter's real artwork and opening excerpt.

## Promoted to Core (`v2.2.0`)
- **Public Reading + Auth-Gated Generation:** Anyone can browse books, read chapters, and experience crossfading audio + artwork with zero passphrase; authentication is required only to create, edit, delete, or generate new chapters/scenes.
- **Auto-Start Interaction + Web Audio Filter Crossfading:** Playback starts automatically on the reader's first page interaction and dissolves cleanly between scenes over a 4.5s Web Audio equal-power + low-pass filter crossfade with audio preloading.
- **Temporal Character Identities + Portrait Reference Lock + Restrained Editorial Visuals:** Characters retain core immutable identity while evolving across chronological story-time states (`book_character_states`) and pass prior generated images as Nano Banana reference anchors; selective 2–3 scene illustration cadence mixes atmospheric `environment` vistas with character/moment scenes, paired with gentler, subtler reading underscore.

## Promoted to Core (`v2.1.0`)
- **Book Art Style Bible & Character Visual IDs:** Automatically extracts a persistent book `artStyle` and canonical `book_characters` (`chr_*` IDs + visual sheets) and injects them into every scene illustration prompt for consistent character appearances across chapters.
- **Clean Mobile Reader & Continuous Audio Flow:** Single-row sticky reading bar, clean book prose without active-scene border highlights or inline audio badges, crystal-clear minimal acoustic `ambience` underscore, tonal-pivot scene splitting, and rewritten *Zenith Empire* Chapter 1.

## Promoted to Core (`v2.0.0`)
- **Books -> Chapters -> Scenes architecture:** Mobile-first book library, automated chapter-to-scene splitting, automatic `Score` / `Ambience` / `Silence` classification, selective end-of-scene illustrations (`needsImage`), continuous Reading Mode with equal-power audio crossfading across scenes, `400 WPM` calibration, and Bearer-authenticated management API.
- Removed superseded manual storyboard buttons and promoted flags (`audioDecision`, `sceneChunking`, `readerMode`) with zero dead code.

## Up Next (Queued Ideas)
1. **Public Shareable Chapter Reader (`/read/:chapterId`):** Share an entire produced chapter with Open Graph social preview so anyone can read and experience crossfading audio + closing scene artwork without passphrase.
2. **Cross-Scene Musical Continuity:** Pass prior scene key/motif metadata into adjacent `score` generations so multi-scene chapters sound like one cohesive film score.
3. **Reference Image Conditioning:** Pass a generated character portrait or previous scene frame alongside Character Visual IDs for even tighter multi-chapter likeness lock.
4. **Paged vs Scroll Reader Option (if requested):** Optional paginated reading mode alongside continuous scroll.
