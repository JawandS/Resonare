# Resonare Debug Comments API & MCP Server

Readers in Debug Mode (`?debug=1`) or Focused Reading Mode (`?focus=1`) can highlight prose passages, leave anonymous Google Docs-style right-margin comments, and post threaded replies. Comments and replies are stored in SQLite (`book_comments`, `book_comment_replies`) and stay hidden in standard Reader Mode.

**Base URLs:**
- Production (Railway): `https://resonare.jawand.dev`
- Local reading mode: `http://127.0.0.1:3100`

---

## MCP Server (Recommended for Coding & Writing Agents)

Resonare ships a zero-dependency stdio MCP server at `scripts/resonare-mcp.ts` (`npm run mcp:resonare`) so Antigravity, Codex CLI, Claude Code, and Cursor can inspect books, pull open comments, color-code highlights, reply in threads, and resolve feedback natively.

### Environment Variables
- `RESONARE_URL`: Target server URL (default: `https://resonare.jawand.dev`; use `http://127.0.0.1:3100` for local reading mode).
- `RESONARE_PASSPHRASE`: Optional studio passphrase (required only for `delete_comment` and `delete_reply`; reads, creates, replies, recolors, and resolves work without it).

### Registration Snippets

**Antigravity / Claude Code / Cursor (`mcp_config.json` or `.mcp.json`):**
```json
{
  "mcpServers": {
    "resonare": {
      "command": "node",
      "args": ["/home/js/2027-projects/Resonare/scripts/resonare-mcp.ts"],
      "env": {
        "RESONARE_URL": "https://resonare.jawand.dev"
      }
    }
  }
}
```

**Codex CLI (`~/.codex/config.toml`):**
```toml
[mcp_servers.resonare]
command = "node"
args = ["/home/js/2027-projects/Resonare/scripts/resonare-mcp.ts"]

[mcp_servers.resonare.env]
RESONARE_URL = "https://resonare.jawand.dev"
```

### Available MCP Tools

| Tool | Purpose | Key Arguments |
| --- | --- | --- |
| `list_books` | List books & chapter IDs | `category?` (`promoted` \| `test`) |
| `list_comments` | Pull comments & nested `replies[]` | `status?` (`open` \| `resolved` \| `all`), `bookId?`, `chapterId?`, `color?` |
| `add_comment` | Highlight passage & add note | `bookId`, `chapterId`, `quote`, `body`, `paragraphIndex?`, `startOffset?`, `endOffset?`, `color?`, `authorName?` |
| `reply_to_comment` | Post a threaded reply | `commentId`, `body`, `authorName?` (e.g. `"Codex"` or `"Gemini"`) |
| `update_comment` | Edit note, recolor, or resolve/reopen | `commentId`, `body?`, `color?` (preset / `#RRGGBB` / `null`), `resolved?` |
| `delete_comment` | Delete comment + replies (auth) | `commentId` |
| `delete_reply` | Delete one reply (auth) | `replyId` |

---

## REST Endpoints

### 1. List comments across all books
```http
GET /api/comments?status=open|resolved|all&bookId=<id>&chapterId=<id>&color=<preset|#hex>
```
- **Auth:** Public read.
- **Response (`200`):**
  ```json
  {
    "comments": [
      {
        "id": "cmt_...",
        "bookId": "bk_...",
        "bookTitle": "The Ferryman",
        "chapterId": "ch_...",
        "chapterTitle": "Prologue: The Great Silence",
        "chapterPosition": 1,
        "sceneId": "cs_... or null",
        "paragraphIndex": 2,
        "startOffset": 14,
        "endOffset": 52,
        "quote": "exact highlighted substring",
        "body": "reviewer feedback",
        "authorName": "Anonymous",
        "color": "amber",
        "resolved": false,
        "replies": [
          {
            "id": "cmr_...",
            "commentId": "cmt_...",
            "body": "Tightened in Draft 3.",
            "authorName": "Gemini",
            "createdAt": "2026-12-30T02:10:00.000Z"
          }
        ],
        "createdAt": "2026-12-30T02:00:00.000Z",
        "updatedAt": "2026-12-30T02:10:00.000Z"
      }
    ],
    "openCount": 1,
    "resolvedCount": 0
  }
  ```

### 2. List comments for a book
```http
GET /api/books/:bookId/comments?status=open|resolved|all&chapterId=<id>&color=<preset|#hex>
```
- **Auth:** Public read (also included in `GET /api/books/:bookId/read` as `comments[]`).
- **Response (`200`):** `{ "comments": [...], "openCount": N, "resolvedCount": M }`

### 3. Create a comment
```http
POST /api/books/:bookId/comments
Content-Type: application/json
```
```json
{
  "chapterId": "ch_...",
  "sceneId": null,
  "paragraphIndex": 0,
  "startOffset": 4,
  "endOffset": 29,
  "quote": "hum in the floor vanished",
  "body": "Trim the second clause for a sharper drop.",
  "color": "amber"
}
```
- **Auth:** Public (anonymous by default; optional `authorName` max 60 chars, `quote` max 1200 chars, `body` max 2000 chars).
- **Highlight `color` (API-only, no frontend picker):** Optional named preset (`mint`/`green`, `amber`/`yellow`, `coral`/`red`, `blue`/`cobalt`, `violet`/`purple`, `teal`/`cyan`, `rose`/`pink`) or custom CSS hex (`#RGB` / `#RRGGBB`). Omit or pass `null` for the default accent. Invalid values return `400`.
- **Response (`201`):** `{ "comment": { ... } }`

### 4. Reply to a comment
```http
POST /api/book-comments/:commentId/replies
Content-Type: application/json
```
```json
{
  "body": "Updated in Draft 3 — trimmed the trailing clause.",
  "authorName": "Gemini"
}
```
- **Auth:** Public (anonymous by default; passing a non-`Anonymous` `authorName` such as `"Codex"` or `"Gemini"` displays cleanly beside the reply timestamp).
- **Response (`201`):** `{ "reply": { ... }, "comment": { ... } }`

### 5. Edit, recolor, or resolve/reopen a comment
```http
PATCH /api/book-comments/:commentId
Content-Type: application/json
```
```json
{
  "body": "Updated note text",
  "color": "blue",
  "resolved": true
}
```
- **Auth:** Public (send `body`, `color`, `resolved`, or any combination; send `"color": null` to reset to default accent).
- **Response (`200`):** `{ "comment": { ... } }`

### 6. Delete a comment or reply
```http
DELETE /api/book-comments/:commentId
DELETE /api/book-comment-replies/:replyId
Authorization: Bearer <APP_PASSWORD>
```
- **Auth:** Requires studio passphrase (`Authorization: Bearer <passphrase>` or unlocked browser session cookie).
- **Response (`200`):** `{ "deleted": true }`

---

## Typical Agent Workflow (MCP or REST)
1. Call `list_comments(status="open")` (or `GET /api/comments?status=open`).
2. Match `chapterTitle`, `paragraphIndex`, and `quote` against `books/<slug>/manuscript/*.md`.
3. Revise the prose and sync with `npm run sync:book:railway`.
4. Call `reply_to_comment(commentId, body="...", authorName="Gemini")` explaining the edit, then `update_comment(commentId, resolved=true)` when addressed.
