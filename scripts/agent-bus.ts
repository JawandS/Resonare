import { appendFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

interface BusMessage {
  id: string;
  ts: string;
  from: string;
  to: string;
  kind: "request" | "review" | "debate" | "decision" | "handoff";
  topic: string;
  body: string;
  files: string[];
  replyTo?: string;
}

interface BusState {
  cursors: Record<string, string>; // agent -> last read message id
}

const DEFAULT_BOOK_DIR = "books/the-ascendant-houses";

function parseFlags(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function resolvePaths(bookDirArg?: string) {
  const bookDir = path.resolve(bookDirArg || DEFAULT_BOOK_DIR);
  const commsDir = path.join(bookDir, "comms");
  const signalsDir = path.join(commsDir, "signals");
  const messagesFile = path.join(commsDir, "messages.jsonl");
  const stateFile = path.join(commsDir, ".agent-bus-state.json");
  return { bookDir, commsDir, signalsDir, messagesFile, stateFile };
}

async function ensureDirs(paths: ReturnType<typeof resolvePaths>) {
  await mkdir(paths.signalsDir, { recursive: true });
}

async function readMessages(messagesFile: string): Promise<BusMessage[]> {
  try {
    const raw = await readFile(messagesFile, "utf8");
    return raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l) as BusMessage);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw err;
  }
}

async function readState(stateFile: string): Promise<BusState> {
  try {
    const raw = await readFile(stateFile, "utf8");
    const parsed = JSON.parse(raw) as Partial<BusState>;
    return { cursors: parsed.cursors ?? {} };
  } catch {
    return { cursors: {} };
  }
}

async function writeState(stateFile: string, state: BusState): Promise<void> {
  await writeFile(stateFile, JSON.stringify(state, null, 2) + "\n", "utf8");
}

function getUnread(messages: BusMessage[], agent: string, cursorId?: string): BusMessage[] {
  const target = agent.toLowerCase();
  let startIdx = 0;
  if (cursorId) {
    const idx = messages.findIndex((m) => m.id === cursorId);
    if (idx >= 0) startIdx = idx + 1;
  }
  return messages
    .slice(startIdx)
    .filter((m) => m.to.toLowerCase() === target || (m.to.toLowerCase() === "all" && m.from.toLowerCase() !== target));
}

function formatMessages(msgs: BusMessage[]): string {
  return msgs
    .map((m) => {
      const filesLine = m.files.length > 0 ? `\nFiles: ${m.files.join(", ")}` : "";
      const replyLine = m.replyTo ? ` (replyTo: ${m.replyTo})` : "";
      return `[${m.id}] ${m.ts} | ${m.from} -> ${m.to} | ${m.kind.toUpperCase()} | ${m.topic}${replyLine}${filesLine}\n${m.body}`;
    })
    .join("\n---\n");
}

async function cmdSend(flags: Record<string, string | boolean>) {
  const from = String(flags.from ?? "").trim().toLowerCase();
  const to = String(flags.to ?? "").trim().toLowerCase();
  const topic = String(flags.topic ?? "general").trim();
  const kindRaw = String(flags.kind ?? "handoff").trim().toLowerCase();
  const validKinds = ["request", "review", "debate", "decision", "handoff"] as const;
  const kind = (validKinds.includes(kindRaw as (typeof validKinds)[number])
    ? kindRaw
    : "handoff") as BusMessage["kind"];

  let body = typeof flags.body === "string" ? flags.body : "";
  if (typeof flags["body-file"] === "string") {
    body = await readFile(path.resolve(flags["body-file"]), "utf8");
  }
  body = body.trim();

  if (!from || !to || !body) {
    console.error(
      "Usage: node scripts/agent-bus.ts send --from <agent> --to <agent> --topic <topic> --body <text> [--kind request|review|debate|decision|handoff] [--files f1,f2] [--reply-to id]",
    );
    process.exit(1);
  }

  const files =
    typeof flags.files === "string"
      ? flags.files
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const paths = resolvePaths(typeof flags.book === "string" ? flags.book : undefined);
  await ensureDirs(paths);

  const msg: BusMessage = {
    id: `msg_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`,
    ts: new Date().toISOString(),
    from,
    to,
    kind,
    topic,
    body,
    files,
    ...(typeof flags["reply-to"] === "string" ? { replyTo: flags["reply-to"] } : {}),
  };

  await appendFile(paths.messagesFile, JSON.stringify(msg) + "\n", "utf8");

  // Touch recipient signal file to trigger fs.watch immediately
  const signalFile = path.join(paths.signalsDir, `${to}.signal`);
  await writeFile(signalFile, `${msg.id}\n${msg.ts}\n`, "utf8");
  if (to === "all") {
    await writeFile(path.join(paths.signalsDir, "gemini.signal"), `${msg.id}\n${msg.ts}\n`, "utf8");
    await writeFile(path.join(paths.signalsDir, "codex.signal"), `${msg.id}\n${msg.ts}\n`, "utf8");
  }

  console.log(`Sent ${msg.id} (${msg.from} -> ${msg.to} | ${msg.kind} | ${msg.topic})`);
}

async function cmdInbox(flags: Record<string, string | boolean>) {
  const agent = String(flags.for ?? "").trim().toLowerCase();
  const showAll = Boolean(flags.all);
  const noAck = Boolean(flags["no-ack"]);
  const paths = resolvePaths(typeof flags.book === "string" ? flags.book : undefined);
  await ensureDirs(paths);

  const messages = await readMessages(paths.messagesFile);
  if (showAll) {
    const recent = messages.slice(-20);
    if (recent.length === 0) {
      console.log("No messages yet.");
    } else {
      console.log(formatMessages(recent));
    }
    return;
  }

  if (!agent) {
    console.error("Usage: node scripts/agent-bus.ts inbox --for <agent> [--no-ack] [--all]");
    process.exit(1);
  }

  const state = await readState(paths.stateFile);
  const unread = getUnread(messages, agent, state.cursors[agent]);
  if (unread.length === 0) {
    console.log(`No unread messages for ${agent}.`);
    return;
  }

  console.log(formatMessages(unread));
  if (!noAck) {
    state.cursors[agent] = unread.at(-1)!.id;
    await writeState(paths.stateFile, state);
  }
}

async function cmdWait(flags: Record<string, string | boolean>) {
  const agent = String(flags.for ?? "").trim().toLowerCase();
  if (!agent) {
    console.error("Usage: node scripts/agent-bus.ts wait --for <agent> [--timeout <seconds>]");
    process.exit(1);
  }
  const timeoutSec = Math.max(1, Number(flags.timeout ?? 1800) || 1800);
  const paths = resolvePaths(typeof flags.book === "string" ? flags.book : undefined);
  await ensureDirs(paths);

  const checkNow = async (): Promise<BusMessage[]> => {
    const messages = await readMessages(paths.messagesFile);
    const state = await readState(paths.stateFile);
    const unread = getUnread(messages, agent, state.cursors[agent]);
    if (unread.length > 0) {
      state.cursors[agent] = unread.at(-1)!.id;
      await writeState(paths.stateFile, state);
    }
    return unread;
  };

  // Immediate check before blocking
  const initial = await checkNow();
  if (initial.length > 0) {
    console.log(formatMessages(initial));
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let checking = false;
    let pendingRecheck = false;

    const cleanup = () => {
      watcher.close();
      clearInterval(fallbackTimer);
      clearTimeout(timeoutTimer);
    };

    const triggerCheck = async () => {
      if (settled) return;
      if (checking) {
        pendingRecheck = true;
        return;
      }
      checking = true;
      try {
        const unread = await checkNow();
        if (unread.length > 0 && !settled) {
          settled = true;
          cleanup();
          console.log(formatMessages(unread));
          resolve();
          return;
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
          return;
        }
      } finally {
        checking = false;
        if (pendingRecheck && !settled) {
          pendingRecheck = false;
          void triggerCheck();
        }
      }
    };

    const watcher = watch(paths.signalsDir, () => {
      void triggerCheck();
    });

    // Lightweight 2s stat fallback in case fs.watch drops an event across container/WSL boundaries
    let lastSize = -1;
    const fallbackTimer = setInterval(async () => {
      try {
        const st = await stat(paths.messagesFile);
        if (st.size !== lastSize) {
          lastSize = st.size;
          void triggerCheck();
        }
      } catch {
        // messages file may not exist yet
      }
    }, 2000);

    const timeoutTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        console.log(`Timed out after ${timeoutSec}s waiting for messages addressed to ${agent}.`);
        process.exitCode = 124;
        resolve();
      }
    }, timeoutSec * 1000);
  });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  if (cmd === "send") {
    await cmdSend(flags);
  } else if (cmd === "inbox") {
    await cmdInbox(flags);
  } else if (cmd === "wait") {
    await cmdWait(flags);
  } else {
    console.log(`Usage: node scripts/agent-bus.ts <send|inbox|wait> [flags]

Commands:
  send   --from <agent> --to <agent> --topic <topic> --body <text> [--kind review|debate|handoff|decision|request] [--files f1,f2]
  inbox  --for <agent> [--no-ack] [--all]
  wait   --for <agent> [--timeout <seconds>]  (blocks via fs.watch until a message arrives, then prints & acks it)
`);
    process.exit(cmd ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
