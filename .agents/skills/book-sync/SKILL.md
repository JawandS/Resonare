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

## Debug Comments API & MCP Server (Pull, Reply, Edit, Resolve)
Readers in Debug Mode (`?debug=1`) or Focused Reading Mode (`?focus=1`) can highlight prose, leave anonymous Google Docs-style margin comments, and reply in threads.

- **MCP Server (zero-dependency stdio):** `node scripts/resonare-mcp.ts` (`npm run mcp:resonare`, env `RESONARE_URL` defaults to `https://resonare.jawand.dev`, optional `RESONARE_PASSPHRASE` for deletes). Exposes `list_books`, `list_comments`, `add_comment`, `reply_to_comment`, `update_comment`, `delete_comment`, and `delete_reply`. Full client registration snippets live in `docs/COMMENTS_API.md`.
- **Pull all open comments across all books (includes `replies[]`, `bookTitle`, `chapterTitle`, `quote`, `body`, `color`, offsets):**
  ```bash
  curl -sS "https://resonare.jawand.dev/api/comments?status=open"
  ```
- **Post a comment (anonymous by default; optional API-only `color` preset `amber|red|blue|violet|teal|rose|mint` or `#RRGGBB`):**
  ```bash
  curl -sS -X POST "https://resonare.jawand.dev/api/books/<bookId>/comments" \
    -H "Content-Type: application/json" \
    -d '{"chapterId":"<chId>","paragraphIndex":0,"startOffset":0,"endOffset":24,"quote":"...","body":"...","color":"amber"}'
  ```
- **Reply to a comment:**
  ```bash
  curl -sS -X POST "https://resonare.jawand.dev/api/book-comments/<commentId>/replies" \
    -H "Content-Type: application/json" \
    -d '{"body":"Tightened in Draft 3.","authorName":"Gemini"}'
  ```
- **Edit, recolor, or resolve/reopen a comment:**
  ```bash
  curl -sS -X PATCH "https://resonare.jawand.dev/api/book-comments/<commentId>" \
    -H "Content-Type: application/json" \
    -d '{"color":"blue","resolved":true}'
  ```
- **Delete a comment or reply (requires Bearer passphrase):**
  ```bash
  curl -sS -X DELETE "https://resonare.jawand.dev/api/book-comments/<commentId>" \
    -H "Authorization: Bearer purple phoenix"
  ```
