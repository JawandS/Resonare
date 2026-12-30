---
name: book-sync
description: >-
  Run local Resonare in reading mode and sync local Markdown manuscripts under
  books/*/ to local Resonare or Railway production without triggering audio or
  image generation. Use when syncing chapters, adding a new chapter to
  book.json, or starting the local reader.
---

# Resonare Book Sync & Local Reading Mode

## Local Reading Mode Server
- Port 3000 may be occupied by other local apps; default local Resonare port is **3100**.
- Start locally: `npm run start:local` (serves built UI + API at `http://127.0.0.1:3100`).
- Rebuild after any `src/` change: `npm run build`.

## Syncing Local Markdown -> Resonare
Each book lives in `books/<slug>/` with a `book.json` manifest listing ordered chapters under `manuscript/*.md`.

- **Sync to local reading mode (default, zero music/image generation):**
  ```bash
  npm run sync:book
  ```
- **Preview Railway production sync (dry-run):**
  ```bash
  npm run sync:book:railway -- --dry-run
  ```
- **Sync to Railway production (`https://resonare.jawand.dev`, reading mode only):**
  ```bash
  npm run sync:book:railway
  ```

## Safety Rules
- `scripts/sync-book.ts` always sends `autoProduce: false` unless `--produce` is explicitly passed. **Never pass `--produce`** unless the user explicitly asks to generate music or artwork.
- When adding a new chapter, create `books/<slug>/manuscript/NN-chapter-title.md`, register it in `books/<slug>/book.json`, and run `npm run sync:book`.
- Verify sync success by checking the script output (`created`/`updated`/`unchanged`) and `curl -sS http://127.0.0.1:3100/api/books`.
