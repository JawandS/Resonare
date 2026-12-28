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

## Promoted to Core (`v2.0.0`)
- **Books -> Chapters -> Scenes architecture:** Mobile-first book library, automated chapter-to-scene splitting, automatic `Score` / `Ambience` / `Silence` classification, selective end-of-scene illustrations (`needsImage`), continuous Reading Mode with equal-power audio crossfading across scenes, `400 WPM` calibration, and Bearer-authenticated management API.
- Removed superseded manual storyboard buttons and promoted flags (`audioDecision`, `sceneChunking`, `readerMode`) with zero dead code.

## Up Next (Queued Ideas)
1. **Public Shareable Chapter Reader (`/read/:chapterId`):** Share an entire produced chapter with Open Graph social preview so anyone can read and experience crossfading audio + closing scene artwork without passphrase.
2. **Cross-Scene Visual Style Bible:** Extract a shared art-direction palette/character sheet for a Book so all end-of-scene illustrations across chapters share consistent character appearance and brushwork.
3. **Cross-Scene Musical Continuity:** Pass prior scene key/motif metadata into adjacent `score` generations so multi-scene chapters sound like one cohesive film score.
4. **Paged vs Scroll Reader Option (if requested):** Optional paginated reading mode alongside continuous scroll.
