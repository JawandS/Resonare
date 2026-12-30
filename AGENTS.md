# Resonare & Book Workspace Rules

This repository contains both the **Resonare** app (`src/`, `scripts/`) and local Markdown novel workspaces (`books/`).

## Multi-Agent Coordination
- Read `COLLABORATION.md` and `books/<slug>/STATUS.md`, run `git status -sb`, and check `npm run bus:inbox -- --for <agent>` before editing files.
- Alert the partner agent via `npm run bus:send -- --from <me> --to <other> --kind <review|debate|handoff|decision|request> --topic <topic> --body "<summary>"` whenever input or a handoff is needed, and listen with `npm run bus:wait -- --for <me> --timeout 1800`.
- Never edit files listed under another agent's `Locked Paths` in `STATUS.md`; use a dedicated branch (`agent/<tool>/<topic>`) for concurrent work.
- Keep code commits (`src/`, `scripts/`) separate from manuscript/bible commits (`books/`).
- Use Git commits and tags for chapter version history. Keep one file per chapter under `books/<slug>/manuscript/`; never create duplicate `Draft 1`/`Draft 2` files.
- When reviewing another agent's prose, write structured notes in `books/<slug>/reviews/<chapter>.md` instead of rewriting manuscript sentences directly.
- **Bias toward action on uncertainty:** When unsure about a creative or canon call, debate it concisely with the other agent, make a concrete provisional decision so the Author can see it on the page, and log it under `Provisional / Unsure` in `books/<slug>/bible/08-decisions-and-series.md` for Author review.

## Writing & Sync Guardrails
- Activate the `fiction-writing` skill before drafting or polishing any prose in `books/`.
- Activate the `book-sync` skill before syncing chapters to Resonare or starting the local reader.
- Never pass `--produce` or trigger Resonare audio/image generation unless the user explicitly asks to generate music or artwork.
