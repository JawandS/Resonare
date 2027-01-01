export interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
}

export interface InlineRun extends InlineStyle {
  start: number;
  end: number;
}

export interface ParsedInlineMarkdown {
  plainText: string;
  runs: InlineRun[];
}

export type MarkdownBlock =
  | { type: "hr" }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; paraIdx: number }
  | { type: "blockquote"; text: string; paraIdx: number }
  | { type: "list"; ordered: boolean; items: string[]; paraIdx: number }
  | { type: "paragraph"; text: string; paraIdx: number };

const HR_REGEX = /^(?:\*{3,}|-{3,}|_{3,}|\*(?:\s+\*){2,})$/;

/**
 * Parse Markdown text into structured blocks while preserving exact paragraph indices
 * compatible with Resonare's comment anchoring (skipping horizontal rules / scene breaks).
 */
export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const chunks = rawText
    .split(/\n\s*\n/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  const blocks: MarkdownBlock[] = [];
  let paraIdx = 0;

  for (const chunk of chunks) {
    if (HR_REGEX.test(chunk)) {
      blocks.push({ type: "hr" });
      continue;
    }

    const headingMatch = chunk.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch && !chunk.includes("\n")) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: headingMatch[2].trim(),
        paraIdx: paraIdx++,
      });
      continue;
    }

    const lines = chunk.split(/\r?\n/);
    if (lines.every((l) => /^>\s?/.test(l.trim()))) {
      const inner = lines.map((l) => l.trim().replace(/^>\s?/, "")).join(" ");
      blocks.push({ type: "blockquote", text: inner, paraIdx: paraIdx++ });
      continue;
    }

    if (lines.every((l) => /^[-*+]\s+/.test(l.trim()))) {
      blocks.push({
        type: "list",
        ordered: false,
        items: lines.map((l) => l.trim().replace(/^[-*+]\s+/, "")),
        paraIdx: paraIdx++,
      });
      continue;
    }

    if (lines.every((l) => /^\d+\.\s+/.test(l.trim()))) {
      blocks.push({
        type: "list",
        ordered: true,
        items: lines.map((l) => l.trim().replace(/^\d+\.\s+/, "")),
        paraIdx: paraIdx++,
      });
      continue;
    }

    blocks.push({ type: "paragraph", text: chunk, paraIdx: paraIdx++ });
  }

  return blocks;
}

interface RawSegment {
  text: string;
  style: InlineStyle;
}

function parseInlineRecursive(input: string, inherited: InlineStyle): RawSegment[] {
  const out: RawSegment[] = [];
  let i = 0;
  let plainBuf = "";

  const flushPlain = () => {
    if (plainBuf.length > 0) {
      out.push({ text: plainBuf, style: { ...inherited } });
      plainBuf = "";
    }
  };

  while (i < input.length) {
    const ch = input[i];

    // Escaped markdown punctuation
    if (ch === "\\" && i + 1 < input.length && /[*_`~\\]/.test(input[i + 1])) {
      plainBuf += input[i + 1];
      i += 2;
      continue;
    }

    // Inline code (`...`) — literal inside
    if (ch === "`") {
      const close = input.indexOf("`", i + 1);
      if (close > i + 1) {
        flushPlain();
        out.push({
          text: input.slice(i + 1, close),
          style: { ...inherited, code: true },
        });
        i = close + 1;
        continue;
      }
    }

    // Bold+italic (***...*** or ___...___)
    if (
      (input.startsWith("***", i) || input.startsWith("___", i)) &&
      input[i + 3] &&
      !/\s/.test(input[i + 3])
    ) {
      const delim = input.slice(i, i + 3);
      const close = input.indexOf(delim, i + 3);
      if (close > i + 3 && !/\s/.test(input[close - 1])) {
        flushPlain();
        out.push(
          ...parseInlineRecursive(input.slice(i + 3, close), {
            ...inherited,
            bold: true,
            italic: true,
          }),
        );
        i = close + 3;
        continue;
      }
    }

    // Bold (**...** or __...__)
    if (
      (input.startsWith("**", i) || input.startsWith("__", i)) &&
      input[i + 2] &&
      !/\s/.test(input[i + 2])
    ) {
      const delim = input.slice(i, i + 2);
      const close = input.indexOf(delim, i + 2);
      if (close > i + 2 && !/\s/.test(input[close - 1])) {
        flushPlain();
        out.push(
          ...parseInlineRecursive(input.slice(i + 2, close), {
            ...inherited,
            bold: true,
          }),
        );
        i = close + 2;
        continue;
      }
    }

    // Strikethrough (~~...~~)
    if (input.startsWith("~~", i) && input[i + 2] && !/\s/.test(input[i + 2])) {
      const close = input.indexOf("~~", i + 2);
      if (close > i + 2 && !/\s/.test(input[close - 1])) {
        flushPlain();
        out.push(
          ...parseInlineRecursive(input.slice(i + 2, close), {
            ...inherited,
            strike: true,
          }),
        );
        i = close + 2;
        continue;
      }
    }

    // Italic (*...* or _..._), guarding word-internal underscores (foo_bar)
    if ((ch === "*" || ch === "_") && input[i + 1] && !/\s/.test(input[i + 1]) && input[i + 1] !== ch) {
      const prevChar = i > 0 ? input[i - 1] : "";
      const isWordInternalUnderscore = ch === "_" && /\w/.test(prevChar);
      if (!isWordInternalUnderscore) {
        let close = -1;
        let searchFrom = i + 1;
        while (searchFrom < input.length) {
          const idx = input.indexOf(ch, searchFrom);
          if (idx < 0) break;
          // Skip doubled delimiter (** or __)
          if (input[idx + 1] === ch) {
            searchFrom = idx + 2;
            continue;
          }
          const nextChar = idx + 1 < input.length ? input[idx + 1] : "";
          const badClosingUnderscore = ch === "_" && /\w/.test(nextChar);
          if (idx > i + 1 && !/\s/.test(input[idx - 1]) && !badClosingUnderscore) {
            close = idx;
            break;
          }
          searchFrom = idx + 1;
        }
        if (close > i + 1) {
          flushPlain();
          out.push(
            ...parseInlineRecursive(input.slice(i + 1, close), {
              ...inherited,
              italic: true,
            }),
          );
          i = close + 1;
          continue;
        }
      }
    }

    plainBuf += ch;
    i++;
  }

  flushPlain();
  return out;
}

/**
 * Parse inline Markdown (*italic*, **bold**, ***bold italic***, ~~strike~~, `code`)
 * into visible plainText plus non-overlapping styled runs indexed on plainText.
 */
export function parseInlineMarkdown(input: string): ParsedInlineMarkdown {
  const segments = parseInlineRecursive(input, {});
  let plainText = "";
  const runs: InlineRun[] = [];

  for (const seg of segments) {
    if (!seg.text) continue;
    const start = plainText.length;
    plainText += seg.text;
    const end = plainText.length;
    runs.push({ start, end, ...seg.style });
  }

  return { plainText, runs };
}

export function stripInlineMarkdown(input: string): string {
  return parseInlineMarkdown(input).plainText;
}
