import assert from "node:assert/strict";
import test from "node:test";
import { parseMp3DurationSeconds } from "../src/server/mp3.ts";

test("mp3 parser: computes accurate duration from MPEG1 Layer III 48kHz frames", () => {
  const frameLen = 576;
  const frames = 100;
  const buf = Buffer.alloc(frameLen * frames);
  for (let i = 0; i < frames; i++) {
    const off = i * frameLen;
    buf[off] = 0xff;
    buf[off + 1] = 0xfb;
    buf[off + 2] = 0xb4;
    buf[off + 3] = 0x00;
  }
  assert.equal(parseMp3DurationSeconds(buf), 2.4);
  assert.equal(parseMp3DurationSeconds(Buffer.from("not-an-mp3")), null);
});
