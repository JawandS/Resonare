# Resonare Debug Comments API

Readers in Debug Mode (`?debug=1`) or Focused Reading Mode (`?focus=1`) can highlight prose passages and leave anonymous Google Docs-style right-margin comments. Comments are stored in SQLite (`book_comments`) and stay hidden in standard Reader Mode.

**Base URLs:**
- Production (Railway): `https://resonare.jawand.dev`
- Local reading mode: `http://127.0.0.1:3100`

## Endpoints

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
        "createdAt": "2026-12-30T02:00:00.000Z",
        "updatedAt": "2026-12-30T02:00:00.000Z"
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

### 4. Edit, recolor, or resolve/reopen a comment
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

### 5. Delete a comment
```http
DELETE /api/book-comments/:commentId
Authorization: Bearer <APP_PASSWORD>
```
- **Auth:** Requires studio passphrase (`Authorization: Bearer <passphrase>` or unlocked browser session cookie).
- **Response (`200`):** `{ "deleted": true }`

## Typical Agent Workflow
1. Pull open feedback: `curl -sS "https://resonare.jawand.dev/api/comments?status=open"`
2. Match `chapterTitle`, `paragraphIndex`, and `quote` against `books/<slug>/manuscript/*.md`.
3. Revise the prose and sync with `npm run sync:book:railway`.
4. Resolve addressed comments: `curl -sS -X PATCH "https://resonare.jawand.dev/api/book-comments/<id>" -H "Content-Type: application/json" -d '{"resolved":true}'`
