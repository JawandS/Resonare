import test from "node:test";
import assert from "node:assert/strict";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  stripInlineMarkdown,
} from "../src/shared/markdown.ts";

test("parseInlineMarkdown handles italics, bold, bold-italic, strike, code, and escapes", () => {
  const sample =
    "One line read *Charon and the Coastal Myths* beside **Today** and ***Both***, ~~old~~, `12 OCT`, and \\*literal\\*.";
  const parsed = parseInlineMarkdown(sample);

  assert.equal(
    parsed.plainText,
    "One line read Charon and the Coastal Myths beside Today and Both, old, 12 OCT, and *literal*.",
  );

  const italicRun = parsed.runs.find((r) => r.italic && !r.bold);
  assert.ok(italicRun);
  assert.equal(parsed.plainText.slice(italicRun.start, italicRun.end), "Charon and the Coastal Myths");

  const boldRun = parsed.runs.find((r) => r.bold && !r.italic);
  assert.ok(boldRun);
  assert.equal(parsed.plainText.slice(boldRun.start, boldRun.end), "Today");

  const bothRun = parsed.runs.find((r) => r.bold && r.italic);
  assert.ok(bothRun);
  assert.equal(parsed.plainText.slice(bothRun.start, bothRun.end), "Both");

  const strikeRun = parsed.runs.find((r) => r.strike);
  assert.ok(strikeRun);
  assert.equal(parsed.plainText.slice(strikeRun.start, strikeRun.end), "old");

  const codeRun = parsed.runs.find((r) => r.code);
  assert.ok(codeRun);
  assert.equal(parsed.plainText.slice(codeRun.start, codeRun.end), "12 OCT");
});

test("parseInlineMarkdown preserves snake_case words and nested emphasis", () => {
  const snake = parseInlineMarkdown("Keep snake_case_name intact while _stressing_ this.");
  assert.equal(snake.plainText, "Keep snake_case_name intact while stressing this.");
  const italicRuns = snake.runs.filter((r) => r.italic);
  assert.equal(italicRuns.length, 1);
  assert.equal(snake.plainText.slice(italicRuns[0].start, italicRuns[0].end), "stressing");

  const nested = parseInlineMarkdown("She saw **a *very* strange** sign.");
  assert.equal(nested.plainText, "She saw a very strange sign.");
  const nestedBoth = nested.runs.find((r) => r.bold && r.italic);
  assert.ok(nestedBoth);
  assert.equal(nested.plainText.slice(nestedBoth.start, nestedBoth.end), "very");
});

test("parseInlineMarkdown keeps trailing punctuation outside italics cleanly", () => {
  const line = 'One line brought him up short: *Charon and the Coastal Myths*.';
  assert.equal(stripInlineMarkdown(line), "One line brought him up short: Charon and the Coastal Myths.");
});

test("parseMarkdownBlocks parses headings, scene breaks, blockquotes, lists, and paragraphs with stable paraIdx", () => {
  const md = [
    "## Part One",
    "First paragraph with *italics*.",
    "---",
    "> Quoted inscription on stone.",
    "- Item one\n- Item two",
    "Final paragraph.",
  ].join("\n\n");

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 6);
  assert.deepEqual(blocks[0], { type: "heading", level: 2, text: "Part One", paraIdx: 0 });
  assert.deepEqual(blocks[1], { type: "paragraph", text: "First paragraph with *italics*.", paraIdx: 1 });
  assert.deepEqual(blocks[2], { type: "hr" });
  assert.deepEqual(blocks[3], { type: "blockquote", text: "Quoted inscription on stone.", paraIdx: 2 });
  assert.deepEqual(blocks[4], { type: "list", ordered: false, items: ["Item one", "Item two"], paraIdx: 3 });
  assert.deepEqual(blocks[5], { type: "paragraph", text: "Final paragraph.", paraIdx: 4 });
});
