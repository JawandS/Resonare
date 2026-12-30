import { readFile } from "node:fs/promises";
import path from "node:path";

interface BookManifest {
  series?: {
    title: string;
    author?: string;
    synopsis?: string;
    artStyle?: string;
    musicalPalette?: string;
    category?: "promoted" | "test";
  };
  book: {
    title: string;
    seriesPosition?: number;
    author?: string;
    synopsis?: string;
    artStyle?: string;
    musicalPalette?: string;
    category?: "promoted" | "test";
    readingWpm?: number;
  };
  chapters: Array<{
    file: string;
    title: string;
    kind?: "chapter" | "scene";
    direction?: string;
  }>;
}

interface CliOptions {
  bookDir: string;
  target: string;
  passphrase: string;
  produce: boolean;
  dryRun: boolean;
}

const DEFAULT_RAILWAY_URL = process.env.RESONARE_RAILWAY_URL || "https://resonare.jawand.dev";
const DEFAULT_LOCAL_URL =
  process.env.RESONARE_LOCAL_URL || `http://127.0.0.1:${process.env.RESONARE_LOCAL_PORT || 3100}`;

function parseArgs(argv: string[]): CliOptions {
  let bookDir = "books/the-ascendant-houses";
  let target = "local";
  let passphrase = "";
  let produce = false;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--book" && argv[i + 1]) {
      bookDir = argv[++i];
    } else if (arg === "--target" && argv[i + 1]) {
      target = argv[++i];
    } else if (arg === "--passphrase" && argv[i + 1]) {
      passphrase = argv[++i];
    } else if (arg === "--produce") {
      produce = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`Usage: node scripts/sync-book.ts [options]

Options:
  --book <dir>            Path to book directory with book.json (default: books/the-ascendant-houses)
  --target <target>       local | railway | https://... (default: local)
  --passphrase <secret>   Passphrase for Bearer auth (defaults to env or Railway default)
  --produce               Trigger Resonare audio/image production (default: false; reading mode only)
  --dry-run               Show planned changes without modifying the target server
`);
      process.exit(0);
    }
  }

  let baseUrl: string;
  if (target === "local") {
    baseUrl = DEFAULT_LOCAL_URL;
  } else if (target === "railway") {
    baseUrl = DEFAULT_RAILWAY_URL;
  } else {
    baseUrl = target;
  }
  baseUrl = baseUrl.replace(/\/+$/, "");

  const isRemote = !baseUrl.includes("127.0.0.1") && !baseUrl.includes("localhost");
  const resolvedPassphrase =
    passphrase ||
    process.env.RESONARE_PASSPHRASE ||
    process.env.APP_PASSPHRASE ||
    process.env.APP_PASSWORD ||
    (isRemote ? "purple phoenix" : "");

  return {
    bookDir: path.resolve(bookDir),
    target: baseUrl,
    passphrase: resolvedPassphrase.trim(),
    produce,
    dryRun,
  };
}

function markdownToReaderText(rawMd: string): string {
  const lines = rawMd.replace(/\r\n/g, "\n").trim().split("\n");
  // Drop a leading H1/H2 chapter heading because Resonare displays ch.title above rawText
  if (lines.length > 0 && /^#{1,2}\s+/.test(lines[0])) {
    lines.shift();
    while (lines.length > 0 && lines[0].trim() === "") {
      lines.shift();
    }
  }

  const normalized = lines
    .map((line) => {
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        return "* * *";
      }
      // Clean simple inline markdown emphasis for Resonare's plain-paragraph reader
      return line
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/(^|[\s(])\*([^*\n]+)\*([.,!?;:)\s]|$)/g, "$1$2$3");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return normalized;
}

async function apiJson<T>(
  baseUrl: string,
  passphrase: string,
  endpoint: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (passphrase) {
    headers.set("Authorization", `Bearer ${passphrase}`);
  }

  const res = await fetch(`${baseUrl}${endpoint}`, { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const errMsg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}: ${text.slice(0, 200)}`;
    throw new Error(`${init.method ?? "GET"} ${endpoint} failed: ${errMsg}`);
  }
  return data as T;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const manifestPath = path.join(opts.bookDir, "book.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as BookManifest;

  const health = await apiJson<{ ok: boolean; version: string; authRequired: boolean }>(
    opts.target,
    opts.passphrase,
    "/api/health",
  );
  console.log(
    `Target: ${opts.target} (Resonare v${health.version}, auth=${health.authRequired}, dryRun=${opts.dryRun}, produce=${opts.produce})`,
  );

  // 1. Resolve or create Series
  let seriesId: string | null = null;
  if (manifest.series?.title) {
    const { series } = await apiJson<{ series: Array<{ id: string; title: string }> }>(
      opts.target,
      opts.passphrase,
      "/api/series",
    );
    const existingSeries = series.find(
      (s) => s.title.trim().toLowerCase() === manifest.series!.title.trim().toLowerCase(),
    );
    if (existingSeries) {
      seriesId = existingSeries.id;
      console.log(`Series: matched "${existingSeries.title}" (${seriesId})`);
    } else if (opts.dryRun) {
      console.log(`Series: [dry-run] would create "${manifest.series.title}"`);
    } else {
      const created = await apiJson<{ series: { id: string; title: string } }>(
        opts.target,
        opts.passphrase,
        "/api/series",
        {
          method: "POST",
          body: JSON.stringify(manifest.series),
        },
      );
      seriesId = created.series.id;
      console.log(`Series: created "${created.series.title}" (${seriesId})`);
    }
  }

  // 2. Resolve or create Book
  const { books } = await apiJson<{
    books: Array<{ id: string; title: string; seriesId: string | null; synopsis: string }>;
  }>(opts.target, opts.passphrase, "/api/books");

  let bookId: string | null = null;
  const existingBook = books.find(
    (b) => b.title.trim().toLowerCase() === manifest.book.title.trim().toLowerCase(),
  );

  if (existingBook) {
    bookId = existingBook.id;
    const needsBookPatch =
      (seriesId && existingBook.seriesId !== seriesId) ||
      (manifest.book.synopsis && existingBook.synopsis !== manifest.book.synopsis);
    if (needsBookPatch) {
      if (opts.dryRun) {
        console.log(`Book: [dry-run] would update metadata for "${existingBook.title}" (${bookId})`);
      } else {
        await apiJson(opts.target, opts.passphrase, `/api/books/${bookId}`, {
          method: "PATCH",
          body: JSON.stringify({
            author: manifest.book.author,
            synopsis: manifest.book.synopsis,
            category: manifest.book.category ?? "promoted",
            seriesId,
            seriesPosition: manifest.book.seriesPosition ?? 1,
            readingWpm: manifest.book.readingWpm,
          }),
        });
        console.log(`Book: updated "${existingBook.title}" (${bookId})`);
      }
    } else {
      console.log(`Book: matched "${existingBook.title}" (${bookId})`);
    }
  } else if (opts.dryRun) {
    console.log(`Book: [dry-run] would create "${manifest.book.title}"`);
  } else {
    const created = await apiJson<{ book: { id: string; title: string } }>(
      opts.target,
      opts.passphrase,
      "/api/books",
      {
        method: "POST",
        body: JSON.stringify({
          title: manifest.book.title,
          author: manifest.book.author ?? "",
          synopsis: manifest.book.synopsis ?? "",
          category: manifest.book.category ?? "promoted",
          seriesId,
          seriesPosition: manifest.book.seriesPosition ?? 1,
          readingWpm: manifest.book.readingWpm,
        }),
      },
    );
    bookId = created.book.id;
    console.log(`Book: created "${created.book.title}" (${bookId})`);
  }

  // 3. Load existing chapters if book exists
  const existingChapters: Array<{ id: string; position: number; title: string; rawText: string }> =
    [];
  if (bookId) {
    const bundle = await apiJson<{
      chapters: Array<{ id: string; position: number; title: string; rawText: string }>;
    }>(opts.target, opts.passphrase, `/api/books/${bookId}/read`);
    existingChapters.push(...bundle.chapters);
  }

  // 4. Sync chapters in order
  for (let i = 0; i < manifest.chapters.length; i++) {
    const entry = manifest.chapters[i];
    const chapterPath = path.join(opts.bookDir, entry.file);
    const rawMd = await readFile(chapterPath, "utf8");
    const readerText = markdownToReaderText(rawMd);
    const position = i + 1;

    const match =
      existingChapters.find(
        (ch) => ch.title.trim().toLowerCase() === entry.title.trim().toLowerCase(),
      ) ?? existingChapters.find((ch) => ch.position === position);

    if (!match) {
      if (opts.dryRun) {
        console.log(`Chapter ${position}: [dry-run] would create "${entry.title}" (${readerText.length} chars)`);
      } else {
        const created = await apiJson<{ chapter: { id: string; title: string } }>(
          opts.target,
          opts.passphrase,
          `/api/books/${bookId}/chapters`,
          {
            method: "POST",
            body: JSON.stringify({
              title: entry.title,
              text: readerText,
              kind: entry.kind ?? "chapter",
              direction: entry.direction ?? "",
              autoProduce: opts.produce,
            }),
          },
        );
        console.log(`Chapter ${position}: created "${created.chapter.title}" (${created.chapter.id})`);
      }
      continue;
    }

    const changed = match.title !== entry.title || match.rawText.trim() !== readerText.trim();
    if (!changed) {
      console.log(`Chapter ${position}: unchanged "${match.title}" (${match.id})`);
    } else if (opts.dryRun) {
      console.log(`Chapter ${position}: [dry-run] would update "${entry.title}" (${match.id})`);
    } else {
      await apiJson(opts.target, opts.passphrase, `/api/chapters/${match.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: entry.title,
          rawText: readerText,
          ...(entry.direction !== undefined ? { direction: entry.direction } : {}),
        }),
      });
      if (opts.produce) {
        await apiJson(opts.target, opts.passphrase, `/api/chapters/${match.id}/produce`, {
          method: "POST",
          body: JSON.stringify({ force: true }),
        });
      }
      console.log(`Chapter ${position}: updated "${entry.title}" (${match.id})`);
    }
  }

  console.log(`Done. Reader URL: ${opts.target}/`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
