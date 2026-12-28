import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { formatDuration, type Scene, type Take } from "../shared/types.ts";

export interface SocialMeta {
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  imageType: string;
  imageWidth?: number;
  imageHeight?: number;
  audioUrl?: string;
  type: "website" | "music.song" | "article" | "book";
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripPlanMarkdown(raw: string): string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^>\s?/, "").replace(/^#{1,6}\s+/, "").replace(/\*\*/g, ""))
    .filter(
      (line) =>
        line.length > 0 &&
        !/^(is_full_song|is_instrumental|mosic|duration_secs|bpm)\s*:/i.test(line) &&
        !/^\[[^\]]+\]$/.test(line),
    );
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

export function buildShareDescription(scene: Scene, take: Take): string {
  const parts: string[] = [];
  if (typeof take.durationSeconds === "number" && Number.isFinite(take.durationSeconds)) {
    parts.push(formatDuration(take.durationSeconds));
  }
  parts.push(scene.vocalMode === "vocal" ? "Vocal" : "Instrumental");

  const detail =
    scene.musicalBrief?.mood?.trim() ||
    scene.musicalBrief?.instrumentation?.trim() ||
    stripPlanMarkdown(take.songPlan);

  if (detail) {
    parts.push(detail);
  }

  const combined = parts.join(" · ");
  if (combined.length <= 200) {
    return combined || "Custom book theme music composed with Resonare.";
  }
  return `${combined.slice(0, 197).trimEnd()}...`;
}

export function injectSocialMeta(html: string, meta: SocialMeta): string {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeUrl = escapeHtml(meta.url);
  const safeImage = escapeHtml(meta.imageUrl);
  const safeImageType = escapeHtml(meta.imageType);

  const tags = [
    `<meta name="description" content="${safeDesc}" />`,
    `<meta property="og:type" content="${meta.type}" />`,
    `<meta property="og:site_name" content="Resonare" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:image" content="${safeImage}" />`,
    `<meta property="og:image:secure_url" content="${safeImage}" />`,
    `<meta property="og:image:type" content="${safeImageType}" />`,
    `<meta property="og:image:alt" content="${safeTitle}" />`,
  ];

  if (meta.imageWidth && meta.imageHeight) {
    tags.push(`<meta property="og:image:width" content="${meta.imageWidth}" />`);
    tags.push(`<meta property="og:image:height" content="${meta.imageHeight}" />`);
  }

  if (meta.audioUrl) {
    tags.push(`<meta property="og:audio" content="${escapeHtml(meta.audioUrl)}" />`);
    tags.push(`<meta property="og:audio:type" content="audio/mpeg" />`);
  }

  tags.push(
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImage}" />`,
  );

  const withTitle = /<title>[\s\S]*?<\/title>/i.test(html)
    ? html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    : html;

  const metaBlock = `    ${tags.join("\n    ")}\n`;
  if (/<\/head>/i.test(withTitle)) {
    return withTitle.replace(/<\/head>/i, `${metaBlock}  </head>`);
  }
  return `${metaBlock}${withTitle}`;
}

export function readImageDimensions(
  filePath: string,
  mimeType: string,
): { width: number; height: number } | null {
  try {
    const buf = readFileSync(filePath);
    // PNG signature + IHDR
    if (
      buf.length >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }
    // JPEG SOF markers
    if (
      (mimeType.includes("jpeg") || mimeType.includes("jpg")) &&
      buf.length >= 4 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8
    ) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        if (marker === 0xd9 || marker === 0xda) break;
        const length = buf.readUInt16BE(offset + 2);
        if (length < 2) break;
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3
        ) {
          const height = buf.readUInt16BE(offset + 5);
          const width = buf.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
          break;
        }
        offset += 2 + length;
      }
    }
  } catch {
    return null;
  }
  return null;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

let cachedDefaultOgPng: Buffer | null = null;

/**
 * Generates a crisp 1200x630 Broadsheet PNG social preview card for scenes without artwork.
 * Palette matches Broadsheet dark mode: #0e0f0e canvas, #3a3c38 frame, #f5f4ef rules, #4cd49f bars.
 */
export function getDefaultOgPng(): Buffer {
  if (cachedDefaultOgPng) return cachedDefaultOgPng;

  const width = 1200;
  const height = 630;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);

  const bg: [number, number, number] = [0x0e, 0x0f, 0x0e];
  const surface: [number, number, number] = [0x1d, 0x1e, 0x1c];
  const rule: [number, number, number] = [0x3a, 0x3c, 0x38];
  const ink: [number, number, number] = [0xf5, 0xf4, 0xef];
  const accent: [number, number, number] = [0x4c, 0xd4, 0x9f];

  const fillRect = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    color: [number, number, number],
  ) => {
    const xEnd = Math.min(width, x0 + w);
    const yEnd = Math.min(height, y0 + h);
    for (let y = Math.max(0, y0); y < yEnd; y++) {
      const rowStart = y * stride + 1;
      for (let x = Math.max(0, x0); x < xEnd; x++) {
        const off = rowStart + x * 3;
        raw[off] = color[0];
        raw[off + 1] = color[1];
        raw[off + 2] = color[2];
      }
    }
  };

  // Canvas fill
  fillRect(0, 0, width, height, bg);

  // Inner editorial panel
  fillRect(64, 64, width - 128, height - 128, surface);

  // Outer 2px hairline frame & strong top/bottom broadsheet rules
  fillRect(64, 64, width - 128, 4, ink);
  fillRect(64, height - 68, width - 128, 4, ink);
  fillRect(64, 64, 2, height - 128, rule);
  fillRect(width - 66, 64, 2, height - 128, rule);

  // Left pine/mint active selection bar (Broadsheet signature)
  fillRect(64, 68, 12, height - 136, accent);

  // Centered acoustic waveform bars (minimal, sharp 0px geometry)
  const barHeights = [
    48, 92, 146, 84, 210, 268, 174, 310, 232, 138, 286, 336, 198, 248, 126, 184, 96, 56,
  ];
  const barWidth = 24;
  const barGap = 20;
  const totalBarsWidth = barHeights.length * barWidth + (barHeights.length - 1) * barGap;
  const startX = Math.floor((width - totalBarsWidth) / 2);
  const centerY = Math.floor(height / 2);

  for (let i = 0; i < barHeights.length; i++) {
    const bh = barHeights[i];
    const x = startX + i * (barWidth + barGap);
    const y = centerY - Math.floor(bh / 2);
    const isAccent = i === 7 || i === 10 || i === 11;
    fillRect(x, y, barWidth, bh, isAccent ? accent : ink);
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 6 });
  cachedDefaultOgPng = Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return cachedDefaultOgPng;
}
