#!/usr/bin/env node
/**
 * Resonare MCP Server (stdio JSON-RPC 2.0, zero external dependencies).
 *
 * Exposes books, highlighted comments, colors, and threaded replies to coding/writing agents
 * (Antigravity, Codex CLI, Claude Code, Cursor, etc.).
 *
 * Environment variables:
 *   RESONARE_URL        Base URL (default: https://resonare.jawand.dev; e.g. http://127.0.0.1:3100)
 *   RESONARE_PASSPHRASE Studio passphrase for Bearer-gated actions (delete_comment, delete_reply)
 *
 * CLI flags:
 *   --url <baseUrl>     Override RESONARE_URL
 */

import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { COMMENT_COLOR_PRESETS } from "../src/shared/types.ts";

export interface McpClientConfig {
  baseUrl: string;
  passphrase?: string;
  fetchImpl?: typeof fetch;
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const SERVER_NAME = "resonare";
const SERVER_VERSION = "2.14.0";
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = [
  {
    name: "list_books",
    description:
      "List books and chapters in Resonare, including book IDs, chapter IDs, positions, and categories.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["promoted", "test"],
          description: "Optional shelf filter.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_comments",
    description:
      "Pull highlighted review comments (including threaded replies, bookTitle, chapterTitle, paragraphIndex, offsets, quote, body, and highlight color).",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["open", "resolved", "all"],
          description: "Filter by comment status (default: open).",
        },
        bookId: { type: "string", description: "Optional book ID (bk_...)." },
        chapterId: { type: "string", description: "Optional chapter ID (ch_...)." },
        color: {
          type: "string",
          description: `Optional highlight color filter (preset: ${COMMENT_COLOR_PRESETS.join(", ")}, or #RRGGBB).`,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "add_comment",
    description:
      "Create a highlighted review comment on a chapter paragraph with an optional API-only highlight color.",
    inputSchema: {
      type: "object",
      required: ["bookId", "chapterId", "quote", "body"],
      properties: {
        bookId: { type: "string", description: "Book ID (bk_...)." },
        chapterId: { type: "string", description: "Chapter ID (ch_...)." },
        sceneId: { type: "string", description: "Optional scene ID (cs_...)." },
        paragraphIndex: {
          type: "integer",
          minimum: 0,
          description: "Zero-based paragraph index inside the chapter or scene (default: 0).",
        },
        startOffset: {
          type: "integer",
          minimum: 0,
          description: "Character start offset of the quote within the paragraph (default: 0).",
        },
        endOffset: {
          type: "integer",
          minimum: 0,
          description: "Character end offset of the quote within the paragraph.",
        },
        quote: { type: "string", description: "Exact highlighted passage text (max 1200 chars)." },
        body: { type: "string", description: "Comment note text (max 2000 chars)." },
        color: {
          type: "string",
          description: `Optional API-only highlight color preset (${COMMENT_COLOR_PRESETS.join(", ")}) or #RGB/#RRGGBB hex.`,
        },
        authorName: {
          type: "string",
          description: "Optional author label (defaults to Anonymous; e.g. Codex, Gemini).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "reply_to_comment",
    description: "Add a threaded reply to an existing comment.",
    inputSchema: {
      type: "object",
      required: ["commentId", "body"],
      properties: {
        commentId: { type: "string", description: "Comment ID (cmt_...)." },
        body: { type: "string", description: "Reply text (max 2000 chars)." },
        authorName: {
          type: "string",
          description: "Optional author label (defaults to Anonymous; e.g. Codex, Gemini).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "update_comment",
    description: "Edit a comment's text, change or clear its highlight color, or resolve/reopen it.",
    inputSchema: {
      type: "object",
      required: ["commentId"],
      properties: {
        commentId: { type: "string", description: "Comment ID (cmt_...)." },
        body: { type: "string", description: "Updated comment text." },
        color: {
          type: ["string", "null"],
          description: `New highlight color preset (${COMMENT_COLOR_PRESETS.join(", ")}), #RRGGBB hex, or null to reset to default.`,
        },
        resolved: { type: "boolean", description: "Set true to resolve or false to reopen." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "delete_comment",
    description: "Permanently delete a comment and its replies (requires RESONARE_PASSPHRASE).",
    inputSchema: {
      type: "object",
      required: ["commentId"],
      properties: {
        commentId: { type: "string", description: "Comment ID (cmt_...)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "delete_reply",
    description: "Permanently delete a single reply from a comment thread (requires RESONARE_PASSPHRASE).",
    inputSchema: {
      type: "object",
      required: ["replyId"],
      properties: {
        replyId: { type: "string", description: "Reply ID (cmr_...)." },
      },
      additionalProperties: false,
    },
  },
] as const;

async function callApi(
  config: McpClientConfig,
  apiPath: string,
  init: { method?: string; body?: unknown; requireAuth?: boolean } = {},
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.baseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = {};
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (config.passphrase) {
    headers.Authorization = `Bearer ${config.passphrase}`;
  }
  const res = await fetchFn(`${base}${apiPath}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  return { ok: res.ok, status: res.status, data };
}

function toolOk(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function toolErr(message: string, details?: unknown) {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: details ? `${message}\n${JSON.stringify(details, null, 2)}` : message,
      },
    ],
  };
}

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  config: McpClientConfig,
): Promise<unknown> {
  if (name === "list_books") {
    const res = await callApi(config, "/api/books");
    if (!res.ok) return toolErr(`Failed to list books (${res.status})`, res.data);
    const payload = res.data as { books?: Array<Record<string, unknown>> };
    const category = typeof args.category === "string" ? args.category : undefined;
    const books = (payload.books ?? []).filter((b) => !category || b.category === category);
    return toolOk({ books });
  }

  if (name === "list_comments") {
    const params = new URLSearchParams();
    params.set("status", typeof args.status === "string" ? args.status : "open");
    if (typeof args.bookId === "string" && args.bookId.trim()) {
      params.set("bookId", args.bookId.trim());
    }
    if (typeof args.chapterId === "string" && args.chapterId.trim()) {
      params.set("chapterId", args.chapterId.trim());
    }
    if (typeof args.color === "string" && args.color.trim()) {
      params.set("color", args.color.trim());
    }
    const res = await callApi(config, `/api/comments?${params.toString()}`);
    if (!res.ok) return toolErr(`Failed to list comments (${res.status})`, res.data);
    return toolOk(res.data);
  }

  if (name === "add_comment") {
    const bookId = String(args.bookId ?? "").trim();
    if (!bookId) return toolErr("bookId is required.");
    const res = await callApi(config, `/api/books/${encodeURIComponent(bookId)}/comments`, {
      method: "POST",
      body: {
        chapterId: args.chapterId,
        sceneId: args.sceneId ?? null,
        paragraphIndex: typeof args.paragraphIndex === "number" ? args.paragraphIndex : 0,
        startOffset: typeof args.startOffset === "number" ? args.startOffset : 0,
        endOffset:
          typeof args.endOffset === "number"
            ? args.endOffset
            : String(args.quote ?? "").length,
        quote: args.quote,
        body: args.body,
        ...(args.color !== undefined ? { color: args.color } : {}),
        ...(typeof args.authorName === "string" ? { authorName: args.authorName } : {}),
      },
    });
    if (!res.ok) return toolErr(`Failed to create comment (${res.status})`, res.data);
    return toolOk(res.data);
  }

  if (name === "reply_to_comment") {
    const commentId = String(args.commentId ?? "").trim();
    if (!commentId) return toolErr("commentId is required.");
    const res = await callApi(
      config,
      `/api/book-comments/${encodeURIComponent(commentId)}/replies`,
      {
        method: "POST",
        body: {
          body: args.body,
          ...(typeof args.authorName === "string" ? { authorName: args.authorName } : {}),
        },
      },
    );
    if (!res.ok) return toolErr(`Failed to post reply (${res.status})`, res.data);
    return toolOk(res.data);
  }

  if (name === "update_comment") {
    const commentId = String(args.commentId ?? "").trim();
    if (!commentId) return toolErr("commentId is required.");
    const patch: Record<string, unknown> = {};
    if (typeof args.body === "string") patch.body = args.body;
    if (typeof args.resolved === "boolean") patch.resolved = args.resolved;
    if (args.color !== undefined) patch.color = args.color;
    const res = await callApi(config, `/api/book-comments/${encodeURIComponent(commentId)}`, {
      method: "PATCH",
      body: patch,
    });
    if (!res.ok) return toolErr(`Failed to update comment (${res.status})`, res.data);
    return toolOk(res.data);
  }

  if (name === "delete_comment") {
    const commentId = String(args.commentId ?? "").trim();
    if (!commentId) return toolErr("commentId is required.");
    const res = await callApi(config, `/api/book-comments/${encodeURIComponent(commentId)}`, {
      method: "DELETE",
      requireAuth: true,
    });
    if (!res.ok) return toolErr(`Failed to delete comment (${res.status})`, res.data);
    return toolOk(res.data);
  }

  if (name === "delete_reply") {
    const replyId = String(args.replyId ?? "").trim();
    if (!replyId) return toolErr("replyId is required.");
    const res = await callApi(
      config,
      `/api/book-comment-replies/${encodeURIComponent(replyId)}`,
      {
        method: "DELETE",
        requireAuth: true,
      },
    );
    if (!res.ok) return toolErr(`Failed to delete reply (${res.status})`, res.data);
    return toolOk(res.data);
  }

  return toolErr(`Unknown tool: ${name}`);
}

export async function handleRpcRequest(
  req: JsonRpcRequest,
  config: McpClientConfig,
): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;

  // Notifications have no id and expect no response
  if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
    return null;
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "initialize") {
    const clientProtocol =
      typeof req.params?.protocolVersion === "string"
        ? req.params.protocolVersion
        : DEFAULT_PROTOCOL_VERSION;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: clientProtocol,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      },
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (req.method === "tools/call") {
    const toolName = typeof req.params?.name === "string" ? req.params.name : "";
    const toolArgs =
      req.params?.arguments && typeof req.params.arguments === "object"
        ? (req.params.arguments as Record<string, unknown>)
        : {};
    try {
      const result = await executeTool(toolName, toolArgs, config);
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: toolErr(err instanceof Error ? err.message : "Tool execution failed."),
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

function parseCliUrl(argv: string[]): string | undefined {
  const idx = argv.indexOf("--url");
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  return undefined;
}

function startStdioServer(): void {
  const baseUrl =
    parseCliUrl(process.argv.slice(2)) ||
    process.env.RESONARE_URL ||
    "https://resonare.jawand.dev";
  const passphrase =
    process.env.RESONARE_PASSPHRASE || process.env.APP_PASSWORD || undefined;
  const config: McpClientConfig = { baseUrl, passphrase };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      const errResp: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      };
      process.stdout.write(`${JSON.stringify(errResp)}\n`);
      return;
    }

    void handleRpcRequest(parsed, config).then((resp) => {
      if (resp) {
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startStdioServer();
}
