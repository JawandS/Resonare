import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_MAX_SECONDS,
  DEFAULT_MIN_SECONDS,
  DEFAULT_READING_WPM,
  normalizeLengthBounds,
  normalizeReadingWpm,
  type AudioMode,
  type CostEvent,
  type CostOperation,
  type CostSummary,
  type ModelCostBreakdown,
  type MusicalBrief,
  type Scene,
  type SceneCostBreakdown,
  type SceneImage,
  type SceneSegment,
  type SceneStatus,
  type SceneSummary,
  type Take,
  type TokenUsage,
  type VocalMode,
} from "../shared/types.ts";
import { parseMp3DurationSeconds } from "./mp3.ts";
import { PRICING_SCHEDULE, roundUsd } from "./pricing.ts";

interface SceneRow {
  id: string;
  title: string;
  scene_text: string;
  direction: string;
  min_seconds: number;
  max_seconds: number;
  reading_wpm: number;
  vocal_mode: string;
  audio_mode: string;
  musical_brief_json: string | null;
  status: string;
  last_error: string | null;
  active_take_id: string | null;
  active_image_id: string | null;
  image_filename: string | null;
  image_mime_type: string | null;
  image_cost_usd: number | null;
  image_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SceneSummaryRow {
  id: string;
  title: string;
  min_seconds: number;
  max_seconds: number;
  reading_wpm: number;
  vocal_mode: string;
  audio_mode: string;
  status: string;
  active_take_id: string | null;
  active_take_duration_seconds: number | null;
  image_filename: string | null;
  updated_at: string;
  take_count: number;
  image_count: number;
  segment_count: number;
  total_estimated_cost_usd: number;
  total_cost_usd: number;
}

interface SegmentRow {
  id: string;
  scene_id: string;
  position: number;
  title: string;
  excerpt: string;
  shift_reason: string;
  word_count: number;
  target_seconds: number;
  audio_mode: string;
  audio_rationale: string;
  musical_brief_json: string | null;
  visual_cue: string;
  status: string;
  last_error: string | null;
  active_take_id: string | null;
  active_image_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ImageTakeRow {
  id: string;
  scene_id: string;
  segment_id: string | null;
  version: number;
  interaction_id: string | null;
  prompt: string;
  filename: string;
  mime_type: string;
  byte_size: number;
  estimated_cost_usd: number;
  cost_usd: number;
  created_at: string;
}

interface TakeRow {
  id: string;
  scene_id: string;
  segment_id: string | null;
  version: number;
  parent_take_id: string | null;
  interaction_id: string;
  prompt: string;
  song_plan: string;
  audio_filename: string;
  mime_type: string;
  byte_size: number;
  duration_seconds: number | null;
  estimated_cost_usd: number;
  cost_usd: number;
  created_at: string;
}

interface CostEventRow {
  id: string;
  scene_id: string | null;
  scene_title: string;
  take_id: string | null;
  operation: string;
  model: string;
  interaction_id: string | null;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  thought_tokens: number;
  estimated_cost_usd: number;
  cost_usd: number;
  pricing_note: string;
  created_at: string;
}

export interface CreateSceneInput {
  title?: string;
  sceneText: string;
  direction?: string;
  minSeconds?: number;
  maxSeconds?: number;
  readingWpm?: number;
  vocalMode?: VocalMode;
  audioMode?: AudioMode;
  musicalBrief?: MusicalBrief | null;
}

export interface UpdateSceneInput {
  title?: string;
  sceneText?: string;
  direction?: string;
  minSeconds?: number;
  maxSeconds?: number;
  readingWpm?: number;
  vocalMode?: VocalMode;
  audioMode?: AudioMode;
  musicalBrief?: MusicalBrief | null;
  activeTakeId?: string | null;
  activeImageId?: string | null;
}

export interface CreateSegmentInput {
  title: string;
  excerpt: string;
  shiftReason: string;
  wordCount: number;
  targetSeconds: number;
  audioMode: AudioMode;
  audioRationale: string;
  visualCue: string;
  musicalBrief: MusicalBrief | null;
}

export interface UpdateSegmentInput {
  title?: string;
  audioMode?: AudioMode;
  audioRationale?: string;
  visualCue?: string;
  musicalBrief?: MusicalBrief | null;
  activeTakeId?: string | null;
  activeImageId?: string | null;
}

export interface AddSceneImageTakeInput {
  imageId?: string;
  segmentId?: string | null;
  interactionId?: string | null;
  prompt?: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  estimatedCostUsd: number;
  costUsd: number;
}

export interface CompleteTakeInput {
  takeId?: string;
  segmentId?: string | null;
  parentTakeId: string | null;
  interactionId: string;
  prompt: string;
  songPlan: string;
  audioFilename: string;
  mimeType: string;
  byteSize: number;
  durationSeconds?: number | null;
  estimatedCostUsd: number;
  costUsd: number;
}

export interface RecordCostEventInput {
  sceneId: string | null;
  sceneTitle: string;
  takeId?: string | null;
  operation: CostOperation;
  model: string;
  interactionId?: string | null;
  usage?: Partial<TokenUsage>;
  estimatedCostUsd: number;
  costUsd: number;
  pricingNote: string;
}

function makeId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

export function normalizeVocalMode(value: string | undefined): VocalMode {
  return value === "vocal" ? "vocal" : "instrumental";
}

export function normalizeAudioMode(value: string | undefined): AudioMode {
  if (value === "ambience" || value === "silence" || value === "score") {
    return value;
  }
  return "score";
}

function deriveTitle(sceneText: string, explicitTitle?: string): string {
  const trimmed = (explicitTitle ?? "").trim();
  if (trimmed.length > 0) {
    return trimmed.slice(0, 120);
  }
  const firstLine = sceneText
    .trim()
    .split(/\r?\n/)
    .find((line) => line.trim().length > 0);
  if (!firstLine) {
    return "Untitled Scene";
  }
  const compact = firstLine.trim().replace(/\s+/g, " ");
  return compact.length > 64 ? `${compact.slice(0, 61)}...` : compact;
}

function rowToTake(row: TakeRow): Take {
  return {
    id: row.id,
    sceneId: row.scene_id,
    segmentId: row.segment_id ?? null,
    version: row.version,
    parentTakeId: row.parent_take_id,
    interactionId: row.interaction_id,
    prompt: row.prompt,
    songPlan: row.song_plan,
    audioFilename: row.audio_filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    durationSeconds:
      typeof row.duration_seconds === "number" && Number.isFinite(row.duration_seconds)
        ? row.duration_seconds
        : null,
    estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd ?? row.cost_usd ?? 0)),
    costUsd: roundUsd(Number(row.cost_usd ?? 0)),
    createdAt: row.created_at,
  };
}

function rowToSceneImage(row: ImageTakeRow): SceneImage {
  return {
    id: row.id,
    sceneId: row.scene_id,
    segmentId: row.segment_id ?? null,
    version: Number(row.version),
    interactionId: row.interaction_id,
    prompt: row.prompt,
    filename: row.filename,
    mimeType: row.mime_type || "image/png",
    byteSize: Number(row.byte_size ?? 0),
    estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd ?? row.cost_usd ?? 0)),
    costUsd: roundUsd(Number(row.cost_usd ?? 0)),
    createdAt: row.created_at,
  };
}

function rowToCostEvent(row: CostEventRow): CostEvent {
  return {
    id: row.id,
    sceneId: row.scene_id,
    sceneTitle: row.scene_title,
    takeId: row.take_id,
    operation: row.operation as CostOperation,
    model: row.model,
    interactionId: row.interaction_id,
    inputTokens: Number(row.input_tokens),
    cachedTokens: Number(row.cached_tokens),
    outputTokens: Number(row.output_tokens),
    thoughtTokens: Number(row.thought_tokens),
    estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd ?? row.cost_usd ?? 0)),
    costUsd: roundUsd(Number(row.cost_usd)),
    pricingNote: row.pricing_note,
    createdAt: row.created_at,
  };
}

function parseMusicalBrief(raw: string | null): MusicalBrief | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MusicalBrief;
  } catch {
    return null;
  }
}

export class ResonareStore {
  private readonly db: DatabaseSync;
  private readonly audioDir: string;
  private readonly imageDir: string | null;

  constructor(dbPath: string, audioDir: string, imageDir?: string) {
    this.audioDir = audioDir;
    this.imageDir = imageDir ?? null;
    mkdirSync(path.dirname(dbPath), { recursive: true });
    mkdirSync(audioDir, { recursive: true });
    if (imageDir) {
      mkdirSync(imageDir, { recursive: true });
    }

    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS scenes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        scene_text TEXT NOT NULL,
        direction TEXT NOT NULL DEFAULT '',
        min_seconds INTEGER NOT NULL DEFAULT ${DEFAULT_MIN_SECONDS},
        max_seconds INTEGER NOT NULL DEFAULT ${DEFAULT_MAX_SECONDS},
        reading_wpm INTEGER NOT NULL DEFAULT ${DEFAULT_READING_WPM},
        vocal_mode TEXT NOT NULL DEFAULT 'instrumental',
        audio_mode TEXT NOT NULL DEFAULT 'score',
        musical_brief_json TEXT,
        status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'generating', 'failed')),
        last_error TEXT,
        active_take_id TEXT,
        active_image_id TEXT,
        image_filename TEXT,
        image_mime_type TEXT,
        image_cost_usd REAL,
        image_updated_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scene_segments (
        id TEXT PRIMARY KEY,
        scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        shift_reason TEXT NOT NULL DEFAULT '',
        word_count INTEGER NOT NULL DEFAULT 0,
        target_seconds INTEGER NOT NULL DEFAULT 60,
        audio_mode TEXT NOT NULL DEFAULT 'score' CHECK (audio_mode IN ('score', 'ambience', 'silence')),
        audio_rationale TEXT NOT NULL DEFAULT '',
        musical_brief_json TEXT,
        visual_cue TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'generating', 'failed')),
        last_error TEXT,
        active_take_id TEXT,
        active_image_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(scene_id, position)
      );

      CREATE TABLE IF NOT EXISTS takes (
        id TEXT PRIMARY KEY,
        scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
        segment_id TEXT REFERENCES scene_segments(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        parent_take_id TEXT,
        interaction_id TEXT NOT NULL,
        prompt TEXT NOT NULL,
        song_plan TEXT NOT NULL DEFAULT '',
        audio_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'audio/mpeg',
        byte_size INTEGER NOT NULL DEFAULT 0,
        duration_seconds REAL,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(scene_id, version)
      );

      CREATE TABLE IF NOT EXISTS image_takes (
        id TEXT PRIMARY KEY,
        scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
        segment_id TEXT REFERENCES scene_segments(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        interaction_id TEXT,
        prompt TEXT NOT NULL DEFAULT '',
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'image/png',
        byte_size INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(scene_id, version)
      );

      -- Append-only billing ledger (intentionally no FK cascade so deleting scenes preserves spend history)
      CREATE TABLE IF NOT EXISTS cost_events (
        id TEXT PRIMARY KEY,
        scene_id TEXT,
        scene_title TEXT NOT NULL,
        take_id TEXT,
        operation TEXT NOT NULL CHECK (operation IN ('analyze', 'generate', 'edit', 'image')),
        model TEXT NOT NULL,
        interaction_id TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cached_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        thought_tokens INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL,
        pricing_note TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_takes_scene_id ON takes(scene_id, version);
      CREATE INDEX IF NOT EXISTS idx_image_takes_scene_id ON image_takes(scene_id, version);
      CREATE INDEX IF NOT EXISTS idx_scene_segments_scene_id ON scene_segments(scene_id, position);
      CREATE INDEX IF NOT EXISTS idx_scenes_updated_at ON scenes(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cost_events_created_at ON cost_events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cost_events_scene_id ON cost_events(scene_id);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    this.ensureMigrations();
    this.recoverInterruptedJobs();
  }

  private hasColumn(table: string, colName: string): boolean {
    const columns = this.db
      .prepare(`PRAGMA table_info(${table})`)
      .all() as unknown as Array<{ name: string }>;
    return columns.some((col) => col.name === colName);
  }

  private ensureMigrations(): void {
    if (!this.hasColumn("scenes", "min_seconds")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN min_seconds INTEGER NOT NULL DEFAULT ${DEFAULT_MIN_SECONDS}`);
    }
    if (!this.hasColumn("scenes", "max_seconds")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN max_seconds INTEGER NOT NULL DEFAULT ${DEFAULT_MAX_SECONDS}`);
      if (this.hasColumn("scenes", "target_seconds")) {
        this.db.exec(`
          UPDATE scenes
          SET min_seconds = MAX(45, MIN(300, target_seconds - 30)),
              max_seconds = MAX(45, MIN(300, target_seconds))
        `);
      }
    }
    if (!this.hasColumn("scenes", "reading_wpm")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN reading_wpm INTEGER NOT NULL DEFAULT ${DEFAULT_READING_WPM}`);
    }
    if (!this.hasColumn("scenes", "image_filename")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN image_filename TEXT`);
    }
    if (!this.hasColumn("scenes", "image_mime_type")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN image_mime_type TEXT`);
    }
    if (!this.hasColumn("scenes", "image_cost_usd")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN image_cost_usd REAL`);
    }
    if (!this.hasColumn("scenes", "image_updated_at")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN image_updated_at TEXT`);
    }
    if (!this.hasColumn("scenes", "active_image_id")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN active_image_id TEXT`);
    }
    if (!this.hasColumn("scenes", "audio_mode")) {
      this.db.exec(`ALTER TABLE scenes ADD COLUMN audio_mode TEXT NOT NULL DEFAULT 'score'`);
    }
    if (!this.hasColumn("takes", "segment_id")) {
      this.db.exec(
        `ALTER TABLE takes ADD COLUMN segment_id TEXT REFERENCES scene_segments(id) ON DELETE CASCADE`,
      );
    }
    if (!this.hasColumn("image_takes", "segment_id")) {
      this.db.exec(
        `ALTER TABLE image_takes ADD COLUMN segment_id TEXT REFERENCES scene_segments(id) ON DELETE CASCADE`,
      );
    }
    this.backfillLegacyImages();
    if (!this.hasColumn("takes", "cost_usd")) {
      this.db.exec(`ALTER TABLE takes ADD COLUMN cost_usd REAL NOT NULL DEFAULT 0`);
    }
    if (!this.hasColumn("takes", "estimated_cost_usd")) {
      this.db.exec(`ALTER TABLE takes ADD COLUMN estimated_cost_usd REAL NOT NULL DEFAULT 0`);
      this.db.exec(`UPDATE takes SET estimated_cost_usd = cost_usd WHERE estimated_cost_usd = 0`);
    }
    if (!this.hasColumn("takes", "duration_seconds")) {
      this.db.exec(`ALTER TABLE takes ADD COLUMN duration_seconds REAL`);
    }
    this.backfillTakeDurations();
    if (!this.hasColumn("cost_events", "estimated_cost_usd")) {
      this.db.exec(`ALTER TABLE cost_events ADD COLUMN estimated_cost_usd REAL NOT NULL DEFAULT 0`);
      this.db.exec(`UPDATE cost_events SET estimated_cost_usd = cost_usd WHERE estimated_cost_usd = 0`);
    }

    // Upgrade cost_events CHECK constraint if created before 'image' operation existed
    const costSchemaRow = this.db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cost_events'`)
      .get() as unknown as { sql?: string } | undefined;
    if (costSchemaRow?.sql && !costSchemaRow.sql.includes("'image'")) {
      this.db.exec("BEGIN");
      try {
        this.db.exec(`
          CREATE TABLE cost_events_v2 (
            id TEXT PRIMARY KEY,
            scene_id TEXT,
            scene_title TEXT NOT NULL,
            take_id TEXT,
            operation TEXT NOT NULL CHECK (operation IN ('analyze', 'generate', 'edit', 'image')),
            model TEXT NOT NULL,
            interaction_id TEXT,
            input_tokens INTEGER NOT NULL DEFAULT 0,
            cached_tokens INTEGER NOT NULL DEFAULT 0,
            output_tokens INTEGER NOT NULL DEFAULT 0,
            thought_tokens INTEGER NOT NULL DEFAULT 0,
            estimated_cost_usd REAL NOT NULL DEFAULT 0,
            cost_usd REAL NOT NULL,
            pricing_note TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          INSERT INTO cost_events_v2 (
            id, scene_id, scene_title, take_id, operation, model, interaction_id,
            input_tokens, cached_tokens, output_tokens, thought_tokens,
            estimated_cost_usd, cost_usd, pricing_note, created_at
          )
          SELECT
            id, scene_id, scene_title, take_id, operation, model, interaction_id,
            input_tokens, cached_tokens, output_tokens, thought_tokens,
            estimated_cost_usd, cost_usd, pricing_note, created_at
          FROM cost_events;
          DROP TABLE cost_events;
          ALTER TABLE cost_events_v2 RENAME TO cost_events;
          CREATE INDEX IF NOT EXISTS idx_cost_events_created_at ON cost_events(created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_cost_events_scene_id ON cost_events(scene_id);
        `);
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    }
  }

  private backfillLegacyImages(): void {
    const legacyRows = this.db
      .prepare(`
        SELECT s.id, s.image_filename, s.image_mime_type, s.image_cost_usd, s.image_updated_at, s.updated_at
        FROM scenes s
        WHERE s.image_filename IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM image_takes it WHERE it.scene_id = s.id)
      `)
      .all() as unknown as Array<{
      id: string;
      image_filename: string;
      image_mime_type: string | null;
      image_cost_usd: number | null;
      image_updated_at: string | null;
      updated_at: string;
    }>;

    if (legacyRows.length === 0) return;

    const insert = this.db.prepare(`
      INSERT INTO image_takes (
        id, scene_id, version, interaction_id, prompt, filename, mime_type,
        byte_size, estimated_cost_usd, cost_usd, created_at
      ) VALUES (?, ?, 1, NULL, '', ?, ?, ?, ?, ?, ?)
    `);
    const updateScene = this.db.prepare(`UPDATE scenes SET active_image_id = ? WHERE id = ?`);

    for (const row of legacyRows) {
      const imageId = makeId("img");
      let byteSize = 0;
      if (this.imageDir) {
        const filePath = path.join(this.imageDir, path.basename(row.image_filename));
        if (existsSync(filePath)) {
          try {
            byteSize = statSync(filePath).size;
          } catch {
            byteSize = 0;
          }
        }
      }
      const costUsd = roundUsd(Number(row.image_cost_usd ?? 0));
      const createdAt = row.image_updated_at || row.updated_at;
      insert.run(
        imageId,
        row.id,
        row.image_filename,
        row.image_mime_type || "image/png",
        byteSize,
        costUsd,
        costUsd,
        createdAt,
      );
      updateScene.run(imageId, row.id);
    }
  }

  private backfillTakeDurations(): void {
    const missing = this.db
      .prepare(`SELECT id, audio_filename FROM takes WHERE duration_seconds IS NULL`)
      .all() as unknown as Array<{ id: string; audio_filename: string }>;
    if (missing.length === 0) return;

    const update = this.db.prepare(`UPDATE takes SET duration_seconds = ? WHERE id = ?`);
    for (const row of missing) {
      const filePath = path.join(this.audioDir, path.basename(row.audio_filename));
      if (!existsSync(filePath)) continue;
      try {
        const dur = parseMp3DurationSeconds(readFileSync(filePath));
        if (dur !== null) {
          update.run(dur, row.id);
        }
      } catch {
        // Ignore unreadable files
      }
    }
  }

  /**
   * Marks any in-flight 'generating' rows as 'failed' on server startup.
   */
  recoverInterruptedJobs(): number {
    const now = new Date().toISOString();
    const sceneRes = this.db
      .prepare(`
        UPDATE scenes
        SET status = 'failed',
            last_error = 'Generation interrupted by server restart.',
            updated_at = ?
        WHERE status = 'generating'
      `)
      .run(now);
    const segRes = this.db
      .prepare(`
        UPDATE scene_segments
        SET status = 'failed',
            last_error = 'Generation interrupted by server restart.',
            updated_at = ?
        WHERE status = 'generating'
      `)
      .run(now);
    return Number(sceneRes.changes) + Number(segRes.changes);
  }

  listScenes(): SceneSummary[] {
    const stmt = this.db.prepare(`
      SELECT s.id, s.title, s.min_seconds, s.max_seconds, s.reading_wpm, s.vocal_mode, s.audio_mode, s.status, s.active_take_id, s.image_filename, s.updated_at,
             (SELECT COUNT(*) FROM takes t WHERE t.scene_id = s.id) AS take_count,
             (SELECT COUNT(*) FROM image_takes it WHERE it.scene_id = s.id) AS image_count,
             (SELECT COUNT(*) FROM scene_segments seg WHERE seg.scene_id = s.id) AS segment_count,
             COALESCE(
               (SELECT t.duration_seconds FROM takes t WHERE t.id = s.active_take_id),
               (SELECT t.duration_seconds FROM takes t WHERE t.scene_id = s.id ORDER BY t.version DESC LIMIT 1)
             ) AS active_take_duration_seconds,
             (SELECT COALESCE(SUM(ce.estimated_cost_usd), 0) FROM cost_events ce WHERE ce.scene_id = s.id) AS total_estimated_cost_usd,
             (SELECT COALESCE(SUM(ce.cost_usd), 0) FROM cost_events ce WHERE ce.scene_id = s.id) AS total_cost_usd
      FROM scenes s
      ORDER BY s.updated_at DESC
    `);
    const rows = stmt.all() as unknown as SceneSummaryRow[];
    return rows.map((row) => {
      const imageCount = Number(row.image_count ?? 0);
      return {
        id: row.id,
        title: row.title,
        minSeconds: row.min_seconds,
        maxSeconds: row.max_seconds,
        readingWpm: normalizeReadingWpm(row.reading_wpm),
        vocalMode: normalizeVocalMode(row.vocal_mode),
        audioMode: normalizeAudioMode(row.audio_mode),
        status: row.status as SceneStatus,
        takeCount: Number(row.take_count),
        imageCount,
        segmentCount: Number(row.segment_count ?? 0),
        hasImage: imageCount > 0 || Boolean(row.image_filename),
        activeTakeId: row.active_take_id,
        activeTakeDurationSeconds:
          typeof row.active_take_duration_seconds === "number" &&
          Number.isFinite(row.active_take_duration_seconds)
            ? row.active_take_duration_seconds
            : null,
        totalEstimatedCostUsd: roundUsd(Number(row.total_estimated_cost_usd ?? 0)),
        totalCostUsd: roundUsd(Number(row.total_cost_usd ?? 0)),
        updatedAt: row.updated_at,
      };
    });
  }

  getScene(id: string): Scene | null {
    const sceneRow = this.db
      .prepare(`SELECT * FROM scenes WHERE id = ?`)
      .get(id) as unknown as SceneRow | undefined;
    if (!sceneRow) return null;

    const allTakes = (
      this.db
        .prepare(`SELECT * FROM takes WHERE scene_id = ? ORDER BY version ASC`)
        .all(id) as unknown as TakeRow[]
    ).map(rowToTake);

    const allImages = (
      this.db
        .prepare(`SELECT * FROM image_takes WHERE scene_id = ? ORDER BY version ASC`)
        .all(id) as unknown as ImageTakeRow[]
    ).map(rowToSceneImage);

    const topTakes = allTakes.filter((t) => !t.segmentId);
    const topImages = allImages.filter((img) => !img.segmentId);
    const activeImage =
      topImages.find((img) => img.id === sceneRow.active_image_id) ??
      topImages[topImages.length - 1] ??
      null;

    const segRows = this.db
      .prepare(`SELECT * FROM scene_segments WHERE scene_id = ? ORDER BY position ASC`)
      .all(id) as unknown as SegmentRow[];

    const segments: SceneSegment[] = segRows.map((seg) => {
      const segTakes = allTakes.filter((t) => t.segmentId === seg.id);
      const segImages = allImages.filter((img) => img.segmentId === seg.id);
      const segActiveImg =
        segImages.find((img) => img.id === seg.active_image_id) ??
        segImages[segImages.length - 1] ??
        null;
      return {
        id: seg.id,
        sceneId: seg.scene_id,
        position: Number(seg.position),
        title: seg.title,
        excerpt: seg.excerpt,
        shiftReason: seg.shift_reason,
        wordCount: Number(seg.word_count),
        targetSeconds: Number(seg.target_seconds),
        audioMode: normalizeAudioMode(seg.audio_mode),
        audioRationale: seg.audio_rationale,
        musicalBrief: parseMusicalBrief(seg.musical_brief_json),
        visualCue: seg.visual_cue,
        status: seg.status as SceneStatus,
        lastError: seg.last_error,
        activeTakeId: seg.active_take_id ?? segTakes[segTakes.length - 1]?.id ?? null,
        activeImageId: segActiveImg?.id ?? null,
        image: segActiveImg,
        images: segImages,
        takes: segTakes,
        createdAt: seg.created_at,
        updatedAt: seg.updated_at,
      };
    });

    const costRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(estimated_cost_usd), 0) AS total_estimated_cost_usd,
               COALESCE(SUM(cost_usd), 0) AS total_cost_usd
        FROM cost_events
        WHERE scene_id = ?
      `)
      .get(id) as unknown as { total_estimated_cost_usd: number; total_cost_usd: number };

    return {
      id: sceneRow.id,
      title: sceneRow.title,
      sceneText: sceneRow.scene_text,
      direction: sceneRow.direction,
      minSeconds: sceneRow.min_seconds,
      maxSeconds: sceneRow.max_seconds,
      readingWpm: normalizeReadingWpm(sceneRow.reading_wpm),
      vocalMode: normalizeVocalMode(sceneRow.vocal_mode),
      audioMode: normalizeAudioMode(sceneRow.audio_mode),
      musicalBrief: parseMusicalBrief(sceneRow.musical_brief_json),
      status: sceneRow.status as SceneStatus,
      lastError: sceneRow.last_error,
      activeTakeId: sceneRow.active_take_id,
      activeImageId: activeImage?.id ?? null,
      image: activeImage,
      images: topImages,
      segments,
      totalEstimatedCostUsd: roundUsd(Number(costRow?.total_estimated_cost_usd ?? 0)),
      totalCostUsd: roundUsd(Number(costRow?.total_cost_usd ?? 0)),
      createdAt: sceneRow.created_at,
      updatedAt: sceneRow.updated_at,
      takes: topTakes,
    };
  }

  createScene(input: CreateSceneInput): Scene {
    const id = makeId("scn");
    const now = new Date().toISOString();
    const title = deriveTitle(input.sceneText, input.title);
    const direction = (input.direction ?? "").trim();
    const { minSeconds, maxSeconds } = normalizeLengthBounds(input.minSeconds, input.maxSeconds);
    const readingWpm = normalizeReadingWpm(input.readingWpm);
    const vocalMode = normalizeVocalMode(input.vocalMode);
    const audioMode = normalizeAudioMode(input.audioMode);
    const briefJson = input.musicalBrief ? JSON.stringify(input.musicalBrief) : null;

    this.db
      .prepare(`
        INSERT INTO scenes (
          id, title, scene_text, direction, min_seconds, max_seconds, reading_wpm, vocal_mode, audio_mode,
          musical_brief_json, status, last_error, active_take_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', NULL, NULL, ?, ?)
      `)
      .run(
        id,
        title,
        input.sceneText,
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
        audioMode,
        briefJson,
        now,
        now,
      );

    return this.getScene(id)!;
  }

  updateScene(id: string, patch: UpdateSceneInput): Scene | null {
    const existing = this.getScene(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const title =
      patch.title !== undefined
        ? deriveTitle(patch.sceneText ?? existing.sceneText, patch.title)
        : existing.title;
    const sceneText = patch.sceneText !== undefined ? patch.sceneText : existing.sceneText;
    const direction = patch.direction !== undefined ? patch.direction.trim() : existing.direction;
    const { minSeconds, maxSeconds } = normalizeLengthBounds(
      patch.minSeconds !== undefined ? patch.minSeconds : existing.minSeconds,
      patch.maxSeconds !== undefined ? patch.maxSeconds : existing.maxSeconds,
    );
    const readingWpm =
      patch.readingWpm !== undefined ? normalizeReadingWpm(patch.readingWpm) : existing.readingWpm;
    const vocalMode =
      patch.vocalMode !== undefined ? normalizeVocalMode(patch.vocalMode) : existing.vocalMode;
    const audioMode =
      patch.audioMode !== undefined ? normalizeAudioMode(patch.audioMode) : existing.audioMode;
    const briefJson =
      patch.musicalBrief !== undefined
        ? patch.musicalBrief
          ? JSON.stringify(patch.musicalBrief)
          : null
        : existing.musicalBrief
          ? JSON.stringify(existing.musicalBrief)
          : null;
    const activeTakeId =
      patch.activeTakeId !== undefined ? patch.activeTakeId : existing.activeTakeId;
    const activeImageId =
      patch.activeImageId !== undefined ? patch.activeImageId : existing.activeImageId;

    this.db
      .prepare(`
        UPDATE scenes
        SET title = ?,
            scene_text = ?,
            direction = ?,
            min_seconds = ?,
            max_seconds = ?,
            reading_wpm = ?,
            vocal_mode = ?,
            audio_mode = ?,
            musical_brief_json = ?,
            active_take_id = ?,
            active_image_id = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        title,
        sceneText,
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
        audioMode,
        briefJson,
        activeTakeId,
        activeImageId,
        now,
        id,
      );

    return this.getScene(id);
  }

  deleteScene(id: string): {
    deleted: boolean;
    audioFilenames: string[];
    imageFilenames: string[];
  } {
    const sceneRow = this.db
      .prepare(`SELECT image_filename FROM scenes WHERE id = ?`)
      .get(id) as unknown as { image_filename: string | null } | undefined;

    const takeRows = this.db
      .prepare(`SELECT audio_filename FROM takes WHERE scene_id = ?`)
      .all(id) as unknown as Array<{ audio_filename: string }>;

    const imageRows = this.db
      .prepare(`SELECT filename FROM image_takes WHERE scene_id = ?`)
      .all(id) as unknown as Array<{ filename: string }>;

    const imageSet = new Set<string>(imageRows.map((r) => r.filename));
    if (sceneRow?.image_filename) {
      imageSet.add(sceneRow.image_filename);
    }

    const result = this.db.prepare(`DELETE FROM scenes WHERE id = ?`).run(id);
    return {
      deleted: Number(result.changes) > 0,
      audioFilenames: takeRows.map((r) => r.audio_filename),
      imageFilenames: [...imageSet],
    };
  }

  allocateImageId(): string {
    return makeId("img");
  }

  getSceneImageTake(sceneId: string, imageId: string): SceneImage | null {
    const row = this.db
      .prepare(`SELECT * FROM image_takes WHERE scene_id = ? AND id = ?`)
      .get(sceneId, imageId) as unknown as ImageTakeRow | undefined;
    return row ? rowToSceneImage(row) : null;
  }

  addSceneImageTake(
    sceneId: string,
    input: AddSceneImageTakeInput,
  ): { scene: Scene; image: SceneImage } | null {
    const exists = this.db
      .prepare(`SELECT id FROM scenes WHERE id = ?`)
      .get(sceneId) as unknown as { id: string } | undefined;
    if (!exists) return null;

    const imageId = input.imageId ?? makeId("img");
    const segmentId = input.segmentId ?? null;
    const now = new Date().toISOString();
    const versionRow = this.db
      .prepare(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM image_takes WHERE scene_id = ?`,
      )
      .get(sceneId) as unknown as { next_version: number };
    const nextVersion = Number(versionRow.next_version);

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`
          INSERT INTO image_takes (
            id, scene_id, segment_id, version, interaction_id, prompt, filename, mime_type,
            byte_size, estimated_cost_usd, cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          imageId,
          sceneId,
          segmentId,
          nextVersion,
          input.interactionId ?? null,
          input.prompt ?? "",
          input.filename,
          input.mimeType || "image/png",
          Math.max(0, Math.round(input.byteSize)),
          roundUsd(input.estimatedCostUsd),
          roundUsd(input.costUsd),
          now,
        );

      if (segmentId) {
        this.db
          .prepare(`
            UPDATE scene_segments
            SET active_image_id = ?, updated_at = ?
            WHERE id = ? AND scene_id = ?
          `)
          .run(imageId, now, segmentId, sceneId);
        this.db.prepare(`UPDATE scenes SET updated_at = ? WHERE id = ?`).run(now, sceneId);
      } else {
        this.db
          .prepare(`
            UPDATE scenes
            SET active_image_id = ?,
                image_filename = ?,
                image_mime_type = ?,
                image_cost_usd = ?,
                image_updated_at = ?,
                updated_at = ?
            WHERE id = ?
          `)
          .run(
            imageId,
            input.filename,
            input.mimeType || "image/png",
            roundUsd(input.costUsd),
            now,
            now,
            sceneId,
          );
      }

      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    const scene = this.getScene(sceneId);
    const image = this.getSceneImageTake(sceneId, imageId);
    if (!scene || !image) return null;
    return { scene, image };
  }

  deleteSceneImageTake(
    sceneId: string,
    imageId: string,
  ): { deleted: boolean; filename: string | null; scene: Scene | null } {
    const target = this.getSceneImageTake(sceneId, imageId);
    if (!target) {
      return { deleted: false, filename: null, scene: this.getScene(sceneId) };
    }

    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`DELETE FROM image_takes WHERE scene_id = ? AND id = ?`)
        .run(sceneId, imageId);

      if (target.segmentId) {
        const remaining = this.db
          .prepare(
            `SELECT * FROM image_takes WHERE scene_id = ? AND segment_id = ? ORDER BY version DESC LIMIT 1`,
          )
          .get(sceneId, target.segmentId) as unknown as ImageTakeRow | undefined;
        this.db
          .prepare(`UPDATE scene_segments SET active_image_id = ?, updated_at = ? WHERE id = ?`)
          .run(remaining?.id ?? null, now, target.segmentId);
        this.db.prepare(`UPDATE scenes SET updated_at = ? WHERE id = ?`).run(now, sceneId);
      } else {
        const remaining = this.db
          .prepare(
            `SELECT * FROM image_takes WHERE scene_id = ? AND segment_id IS NULL ORDER BY version DESC LIMIT 1`,
          )
          .get(sceneId) as unknown as ImageTakeRow | undefined;

        this.db
          .prepare(`
            UPDATE scenes
            SET active_image_id = ?,
                image_filename = ?,
                image_mime_type = ?,
                image_cost_usd = ?,
                image_updated_at = ?,
                updated_at = ?
            WHERE id = ?
          `)
          .run(
            remaining?.id ?? null,
            remaining?.filename ?? null,
            remaining?.mime_type ?? null,
            remaining ? roundUsd(Number(remaining.cost_usd ?? 0)) : null,
            remaining?.created_at ?? null,
            now,
            sceneId,
          );
      }

      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return {
      deleted: true,
      filename: target.filename,
      scene: this.getScene(sceneId),
    };
  }

  clearSceneImage(sceneId: string): { scene: Scene | null; previousFilename: string | null } {
    const scene = this.getScene(sceneId);
    if (!scene) {
      return { scene: null, previousFilename: null };
    }
    if (scene.image) {
      const removed = this.deleteSceneImageTake(sceneId, scene.image.id);
      return { scene: removed.scene, previousFilename: removed.filename };
    }
    return { scene, previousFilename: null };
  }

  getTake(sceneId: string, takeId: string): Take | null {
    const row = this.db
      .prepare(`SELECT * FROM takes WHERE scene_id = ? AND id = ?`)
      .get(sceneId, takeId) as unknown as TakeRow | undefined;
    return row ? rowToTake(row) : null;
  }

  deleteTake(sceneId: string, takeId: string): { deleted: boolean; audioFilename: string | null } {
    const take = this.getTake(sceneId, takeId);
    if (!take) {
      return { deleted: false, audioFilename: null };
    }
    this.db.prepare(`DELETE FROM takes WHERE scene_id = ? AND id = ?`).run(sceneId, takeId);

    const now = new Date().toISOString();
    if (take.segmentId) {
      const remaining = this.db
        .prepare(
          `SELECT id FROM takes WHERE scene_id = ? AND segment_id = ? ORDER BY version DESC LIMIT 1`,
        )
        .get(sceneId, take.segmentId) as unknown as { id: string } | undefined;
      this.db
        .prepare(
          `UPDATE scene_segments SET active_take_id = ?, updated_at = ? WHERE id = ? AND active_take_id = ?`,
        )
        .run(remaining?.id ?? null, now, take.segmentId, takeId);
    } else {
      const remaining = this.db
        .prepare(
          `SELECT id FROM takes WHERE scene_id = ? AND segment_id IS NULL ORDER BY version DESC LIMIT 1`,
        )
        .get(sceneId) as unknown as { id: string } | undefined;
      const scene = this.getScene(sceneId);
      if (scene && scene.activeTakeId === takeId) {
        this.db
          .prepare(`UPDATE scenes SET active_take_id = ?, updated_at = ? WHERE id = ?`)
          .run(remaining?.id ?? null, now, sceneId);
      }
    }

    return { deleted: true, audioFilename: take.audioFilename };
  }

  getSegment(sceneId: string, segmentId: string): SceneSegment | null {
    const scene = this.getScene(sceneId);
    if (!scene) return null;
    return scene.segments.find((s) => s.id === segmentId) ?? null;
  }

  replaceSceneSegments(
    sceneId: string,
    drafts: CreateSegmentInput[],
  ): {
    scene: Scene | null;
    removedAudioFilenames: string[];
    removedImageFilenames: string[];
  } {
    const exists = this.db
      .prepare(`SELECT id FROM scenes WHERE id = ?`)
      .get(sceneId) as unknown as { id: string } | undefined;
    if (!exists) {
      return { scene: null, removedAudioFilenames: [], removedImageFilenames: [] };
    }

    const oldAudio = this.db
      .prepare(`SELECT audio_filename FROM takes WHERE scene_id = ? AND segment_id IS NOT NULL`)
      .all(sceneId) as unknown as Array<{ audio_filename: string }>;
    const oldImages = this.db
      .prepare(`SELECT filename FROM image_takes WHERE scene_id = ? AND segment_id IS NOT NULL`)
      .all(sceneId) as unknown as Array<{ filename: string }>;

    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      this.db.prepare(`DELETE FROM scene_segments WHERE scene_id = ?`).run(sceneId);
      const insertSeg = this.db.prepare(`
        INSERT INTO scene_segments (
          id, scene_id, position, title, excerpt, shift_reason, word_count,
          target_seconds, audio_mode, audio_rationale, musical_brief_json,
          visual_cue, status, last_error, active_take_id, active_image_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', NULL, NULL, NULL, ?, ?)
      `);

      for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        insertSeg.run(
          makeId("seg"),
          sceneId,
          i + 1,
          d.title.slice(0, 120) || `Beat ${i + 1}`,
          d.excerpt,
          d.shiftReason,
          Math.max(0, Math.round(d.wordCount)),
          Math.max(45, Math.min(300, Math.round(d.targetSeconds))),
          normalizeAudioMode(d.audioMode),
          d.audioRationale,
          d.musicalBrief ? JSON.stringify(d.musicalBrief) : null,
          d.visualCue,
          now,
          now,
        );
      }

      this.db.prepare(`UPDATE scenes SET updated_at = ? WHERE id = ?`).run(now, sceneId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return {
      scene: this.getScene(sceneId),
      removedAudioFilenames: oldAudio.map((r) => r.audio_filename),
      removedImageFilenames: oldImages.map((r) => r.filename),
    };
  }

  clearSceneSegments(sceneId: string): {
    scene: Scene | null;
    removedAudioFilenames: string[];
    removedImageFilenames: string[];
  } {
    return this.replaceSceneSegments(sceneId, []);
  }

  updateSegment(
    sceneId: string,
    segmentId: string,
    patch: UpdateSegmentInput,
  ): Scene | null {
    const existing = this.getSegment(sceneId, segmentId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const title = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const audioMode =
      patch.audioMode !== undefined ? normalizeAudioMode(patch.audioMode) : existing.audioMode;
    const audioRationale =
      patch.audioRationale !== undefined ? patch.audioRationale : existing.audioRationale;
    const visualCue = patch.visualCue !== undefined ? patch.visualCue : existing.visualCue;
    const briefJson =
      patch.musicalBrief !== undefined
        ? patch.musicalBrief
          ? JSON.stringify(patch.musicalBrief)
          : null
        : existing.musicalBrief
          ? JSON.stringify(existing.musicalBrief)
          : null;
    const activeTakeId =
      patch.activeTakeId !== undefined ? patch.activeTakeId : existing.activeTakeId;
    const activeImageId =
      patch.activeImageId !== undefined ? patch.activeImageId : existing.activeImageId;

    this.db
      .prepare(`
        UPDATE scene_segments
        SET title = ?,
            audio_mode = ?,
            audio_rationale = ?,
            visual_cue = ?,
            musical_brief_json = ?,
            active_take_id = ?,
            active_image_id = ?,
            updated_at = ?
        WHERE id = ? AND scene_id = ?
      `)
      .run(
        title,
        audioMode,
        audioRationale,
        visualCue,
        briefJson,
        activeTakeId,
        activeImageId,
        now,
        segmentId,
        sceneId,
      );
    this.db.prepare(`UPDATE scenes SET updated_at = ? WHERE id = ?`).run(now, sceneId);
    return this.getScene(sceneId);
  }

  tryBeginSegmentJob(sceneId: string, segmentId: string): "started" | "not_found" | "conflict" {
    const exists = this.db
      .prepare(`SELECT status FROM scene_segments WHERE id = ? AND scene_id = ?`)
      .get(segmentId, sceneId) as unknown as { status: string } | undefined;
    if (!exists) return "not_found";

    const now = new Date().toISOString();
    const result = this.db
      .prepare(`
        UPDATE scene_segments
        SET status = 'generating',
            last_error = NULL,
            updated_at = ?
        WHERE id = ? AND scene_id = ? AND status != 'generating'
      `)
      .run(now, segmentId, sceneId);

    return Number(result.changes) > 0 ? "started" : "conflict";
  }

  completeSegmentJob(sceneId: string, segmentId: string, input: CompleteTakeInput): Take | null {
    const exists = this.db
      .prepare(`SELECT id FROM scene_segments WHERE id = ? AND scene_id = ?`)
      .get(segmentId, sceneId) as unknown as { id: string } | undefined;
    if (!exists) return null;

    const takeId = input.takeId ?? makeId("tk");
    const now = new Date().toISOString();
    const versionRow = this.db
      .prepare(`SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM takes WHERE scene_id = ?`)
      .get(sceneId) as unknown as { next_version: number };
    const nextVersion = Number(versionRow.next_version);

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`
          INSERT INTO takes (
            id, scene_id, segment_id, version, parent_take_id, interaction_id,
            prompt, song_plan, audio_filename, mime_type, byte_size,
            duration_seconds, estimated_cost_usd, cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          takeId,
          sceneId,
          segmentId,
          nextVersion,
          input.parentTakeId,
          input.interactionId,
          input.prompt,
          input.songPlan,
          input.audioFilename,
          input.mimeType,
          input.byteSize,
          input.durationSeconds ?? null,
          roundUsd(input.estimatedCostUsd),
          roundUsd(input.costUsd),
          now,
        );

      this.db
        .prepare(`
          UPDATE scene_segments
          SET status = 'idle',
              last_error = NULL,
              active_take_id = ?,
              updated_at = ?
          WHERE id = ? AND scene_id = ?
        `)
        .run(takeId, now, segmentId, sceneId);

      this.db.prepare(`UPDATE scenes SET updated_at = ? WHERE id = ?`).run(now, sceneId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return this.getTake(sceneId, takeId);
  }

  failSegmentJob(sceneId: string, segmentId: string, errorMessage: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE scene_segments
        SET status = 'failed',
            last_error = ?,
            updated_at = ?
        WHERE id = ? AND scene_id = ?
      `)
      .run(errorMessage.slice(0, 1000), now, segmentId, sceneId);
  }

  tryBeginJob(sceneId: string): "started" | "not_found" | "conflict" {
    const exists = this.db
      .prepare(`SELECT status FROM scenes WHERE id = ?`)
      .get(sceneId) as unknown as { status: string } | undefined;
    if (!exists) return "not_found";

    const now = new Date().toISOString();
    const result = this.db
      .prepare(`
        UPDATE scenes
        SET status = 'generating',
            last_error = NULL,
            updated_at = ?
        WHERE id = ? AND status != 'generating'
      `)
      .run(now, sceneId);

    return Number(result.changes) > 0 ? "started" : "conflict";
  }

  allocateTakeId(): string {
    return makeId("tk");
  }

  completeJob(sceneId: string, input: CompleteTakeInput): Take | null {
    const exists = this.db
      .prepare(`SELECT id FROM scenes WHERE id = ?`)
      .get(sceneId) as unknown as { id: string } | undefined;
    if (!exists) return null;

    const takeId = input.takeId ?? makeId("tk");
    const now = new Date().toISOString();
    const versionRow = this.db
      .prepare(`SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM takes WHERE scene_id = ?`)
      .get(sceneId) as unknown as { next_version: number };
    const nextVersion = Number(versionRow.next_version);

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`
          INSERT INTO takes (
            id, scene_id, version, parent_take_id, interaction_id,
            prompt, song_plan, audio_filename, mime_type, byte_size,
            duration_seconds, estimated_cost_usd, cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          takeId,
          sceneId,
          nextVersion,
          input.parentTakeId,
          input.interactionId,
          input.prompt,
          input.songPlan,
          input.audioFilename,
          input.mimeType,
          input.byteSize,
          input.durationSeconds ?? null,
          roundUsd(input.estimatedCostUsd),
          roundUsd(input.costUsd),
          now,
        );

      this.db
        .prepare(`
          UPDATE scenes
          SET status = 'idle',
              last_error = NULL,
              active_take_id = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(takeId, now, sceneId);

      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return this.getTake(sceneId, takeId);
  }

  failJob(sceneId: string, errorMessage: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE scenes
        SET status = 'failed',
            last_error = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(errorMessage.slice(0, 1000), now, sceneId);
  }

  recordCostEvent(input: RecordCostEventInput): CostEvent {
    const id = makeId("cst");
    const now = new Date().toISOString();
    const inputTokens = Math.max(0, Math.round(input.usage?.inputTokens ?? 0));
    const cachedTokens = Math.max(0, Math.round(input.usage?.cachedTokens ?? 0));
    const outputTokens = Math.max(0, Math.round(input.usage?.outputTokens ?? 0));
    const thoughtTokens = Math.max(0, Math.round(input.usage?.thoughtTokens ?? 0));
    const estimatedCostUsd = roundUsd(input.estimatedCostUsd);
    const costUsd = roundUsd(input.costUsd);

    this.db
      .prepare(`
        INSERT INTO cost_events (
          id, scene_id, scene_title, take_id, operation, model, interaction_id,
          input_tokens, cached_tokens, output_tokens, thought_tokens,
          estimated_cost_usd, cost_usd, pricing_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.sceneId,
        input.sceneTitle,
        input.takeId ?? null,
        input.operation,
        input.model,
        input.interactionId ?? null,
        inputTokens,
        cachedTokens,
        outputTokens,
        thoughtTokens,
        estimatedCostUsd,
        costUsd,
        input.pricingNote,
        now,
      );

    const row = this.db
      .prepare(`SELECT * FROM cost_events WHERE id = ?`)
      .get(id) as unknown as CostEventRow;
    return rowToCostEvent(row);
  }

  getCostSummary(limit = 200): CostSummary {
    const totalRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(estimated_cost_usd), 0) AS total_est,
               COALESCE(SUM(cost_usd), 0) AS total,
               COUNT(*) AS calls
        FROM cost_events
      `)
      .get() as unknown as { total_est: number; total: number; calls: number };

    const dayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const todayRow = this.db
      .prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS total FROM cost_events WHERE created_at >= ?`)
      .get(dayAgoIso) as unknown as { total: number };

    const modelRows = this.db
      .prepare(`
        SELECT model,
               COUNT(*) AS calls,
               COALESCE(SUM(input_tokens), 0) AS input_tokens,
               COALESCE(SUM(cached_tokens), 0) AS cached_tokens,
               COALESCE(SUM(output_tokens), 0) AS output_tokens,
               COALESCE(SUM(thought_tokens), 0) AS thought_tokens,
               COALESCE(SUM(estimated_cost_usd), 0) AS estimated_cost_usd,
               COALESCE(SUM(cost_usd), 0) AS cost_usd
        FROM cost_events
        GROUP BY model
        ORDER BY cost_usd DESC, model ASC
      `)
      .all() as unknown as Array<{
      model: string;
      calls: number;
      input_tokens: number;
      cached_tokens: number;
      output_tokens: number;
      thought_tokens: number;
      estimated_cost_usd: number;
      cost_usd: number;
    }>;

    const byModel: ModelCostBreakdown[] = modelRows.map((row) => ({
      model: row.model,
      calls: Number(row.calls),
      inputTokens: Number(row.input_tokens),
      cachedTokens: Number(row.cached_tokens),
      outputTokens: Number(row.output_tokens),
      thoughtTokens: Number(row.thought_tokens),
      estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd)),
      costUsd: roundUsd(Number(row.cost_usd)),
    }));

    const sceneRows = this.db
      .prepare(`
        SELECT ce.scene_id,
               COALESCE(s.title, MAX(ce.scene_title)) AS scene_title,
               CASE WHEN s.id IS NULL THEN 1 ELSE 0 END AS deleted,
               COUNT(*) AS calls,
               COALESCE(SUM(ce.estimated_cost_usd), 0) AS estimated_cost_usd,
               COALESCE(SUM(ce.cost_usd), 0) AS cost_usd,
               MAX(ce.created_at) AS last_activity_at
        FROM cost_events ce
        LEFT JOIN scenes s ON s.id = ce.scene_id
        GROUP BY ce.scene_id
        ORDER BY cost_usd DESC, last_activity_at DESC
      `)
      .all() as unknown as Array<{
      scene_id: string | null;
      scene_title: string;
      deleted: number;
      calls: number;
      estimated_cost_usd: number;
      cost_usd: number;
      last_activity_at: string;
    }>;

    const byScene: SceneCostBreakdown[] = sceneRows.map((row) => ({
      sceneId: row.scene_id,
      sceneTitle: row.scene_title,
      deleted: Number(row.deleted) === 1,
      calls: Number(row.calls),
      estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd)),
      costUsd: roundUsd(Number(row.cost_usd)),
      lastActivityAt: row.last_activity_at,
    }));

    const eventRows = this.db
      .prepare(`SELECT * FROM cost_events ORDER BY created_at DESC LIMIT ?`)
      .all(Math.max(1, Math.min(1000, limit))) as unknown as CostEventRow[];

    return {
      totalEstimatedCostUsd: roundUsd(Number(totalRow.total_est)),
      totalCostUsd: roundUsd(Number(totalRow.total)),
      todayCostUsd: roundUsd(Number(todayRow.total)),
      totalCalls: Number(totalRow.calls),
      byModel,
      byScene,
      events: eventRows.map(rowToCostEvent),
      pricing: PRICING_SCHEDULE,
    };
  }

  getSetting(key: string): string | null {
    const row = this.db
      .prepare(`SELECT value FROM app_settings WHERE key = ?`)
      .get(key) as unknown as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(key, value, now);
  }

  deleteSetting(key: string): void {
    this.db.prepare(`DELETE FROM app_settings WHERE key = ?`).run(key);
  }

  getDatabase(): DatabaseSync {
    return this.db;
  }

  close(): void {
    this.db.close();
  }
}
