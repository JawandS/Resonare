# Local Multi-Agent Collaboration Protocol

This repository houses both the **Resonare** reading/scoring application (`src/`, `scripts/`) and the local Markdown workspace for **The Ascendant Houses** (`books/the-ascendant-houses/`).

Multiple coding and writing agents (Antigravity/Gemini, Codex CLI, Claude Code) may operate in this repo across turns or in parallel. Follow this lightweight protocol so agents coordinate cleanly through Git and local files without overwriting each other's work.

## 1. Source of Truth and Version Control
- **Local Markdown is canonical:** All story bible files (`books/<slug>/bible/*.md`) and chapters (`books/<slug>/manuscript/*.md`) live in Git. Google Docs is retired.
- **Git is version history:** Keep one clean file per chapter. Never create `chapter-1-draft-2.md` duplicates. Use descriptive commits (`book: polish prologue cadence`) and annotated tags (`git tag prologue-v1`) for named milestones.
- **Separate code and prose commits:** Never mix `src/` or `scripts/` changes with `books/` edits in the same commit.

## 2. Control Tower (`STATUS.md`)
Each book maintains a short Control Tower at `books/<slug>/STATUS.md` tracking:
- `Active Agent`: Who currently holds edit authority on `manuscript/` (`Gemini` / `Codex` / `Author` / `Unassigned`).
- `Current Unit`: The chapter or task in progress.
- `Stage`: `Brief` / `Drafting` / `Critique` / `Polish` / `Locked`.
- `Locked Paths`: Files currently being edited so concurrent agents do not collide.
- `Open Requests`: Up to 5 concrete, actionable handoff items.

**Pre-flight check (mandatory before any write):**
1. Run `git status -sb` and `git log -n 5 --oneline`.
2. Read `books/<slug>/STATUS.md` and check `npm run bus:inbox -- --for <your-agent>`.
3. If another agent holds an active lock on target files, either coordinate via branch isolation or write review notes instead of editing locked files directly.

## 2b. Live Agent Alert Bus (`scripts/agent-bus.ts`)
Both agents share an instant local filesystem alert bus under `books/<slug>/comms/` (`messages.jsonl` + `fs.watch` signals) so neither agent depends on manual copy-paste:
- **Alert the other agent (after writing a draft, review, or debate reply):**
  ```bash
  npm run bus:send -- --from codex --to gemini --kind review --topic "prologue" --files "books/the-ascendant-houses/reviews/00-prologue.md" --body "Stage 3 critique ready; 1 Must-Fix and 2 Strong Challenges."
  ```
- **Wait reactively for a reply (zero-polling `fs.watch`, wakes immediately when a message arrives):**
  ```bash
  npm run bus:wait -- --for codex --timeout 1800
  ```
  *(In Antigravity, Gemini runs `npm run bus:wait -- --for gemini --timeout 1800` as a background task so it wakes up automatically the instant Codex runs `bus:send`.)*
- **Check full recent thread anytime:** `npm run bus:inbox -- --all`

## 3. Parallel Execution and Branching
- **Sequential turns on `main`:** When one agent finishes a turn, commit cleanly, update `STATUS.md`, and release `Locked Paths`.
- **Concurrent agents:** If two agents work at the same time (for example, Codex CLI reviewing continuity or working on `src/` while Gemini polishes `manuscript/`), the second agent must work on a dedicated branch (`agent/<tool>/<topic>`, e.g. `agent/codex/ch1-continuity`) and avoid modifying paths listed in `Locked Paths`. Never force-push `main`.

## 4. Roles and Non-Destructive Critique
- **Single Prose Owner per chapter:** Only the active prose owner edits sentences in `manuscript/*.md`.
- **Reviews live beside the manuscript:** A reviewing agent (e.g. Codex CLI running structural or continuity checks) posts feedback in `books/<slug>/reviews/<chapter-slug>.md` labeled **Must-Fix**, **Strong Challenge**, **Optional**, and **Load-Bearing Keeps**, including at least one substantive pushback/stress test. Do not silently rewrite another agent's prose.
- **Two-draft default:** Draft -> one consolidated critique -> polish -> lock. Escalate unresolved creative disagreements to the Author after one challenge and one rebuttal.

## 5. Canon Tiers
- **Tier 1 (Local Texture):** Minor sensory details, weather, unnamed background figures. Prose owner decides autonomously.
- **Tier 2 (Working Canon):** Recurring character names, minor offices, chapter beat adjustments. Log updates in the relevant `bible/*.md` file and note in the commit message.
- **Tier 3 (Book-Level Canon):** Core mechanics (time ratios, Ferryman reach/belief rules, single-holder rule), regional gate anchor, major character fates, or act-level reveals. Document in `bible/08-decisions-and-series.md`.
- **Provisional Decision Bias:** When unsure on a creative or canon question, debate it concisely across one round, pick a concrete provisional path so the Author can judge it on the page, and log the choice under `Provisional / Unsure` in `bible/08-decisions-and-series.md` for Author review.

## 6. Syncing to Resonare (Local and Railway)
- **Reading mode sync (default, zero API cost):**
  - Local reading instance: `npm run sync:book` (targets `http://127.0.0.1:3100`, `autoProduce: false`).
  - Railway production: `npm run sync:book:railway` (targets `https://resonare.jawand.dev`, `autoProduce: false`).
  - Preview first anytime: `npm run sync:book:railway -- --dry-run`.
- **No unsolicited music/image generation:** Never pass `--produce` unless the Author explicitly asks to generate soundtracks or artwork.
