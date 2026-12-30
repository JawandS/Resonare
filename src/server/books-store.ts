import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_READING_WPM,
  countWords,
  normalizeCommentColor,
  normalizeReadingWpm,
  type AssetStatus,
  type AudioMode,
  type Book,
  type BookCategory,
  type BookCharacter,
  type BookComment,
  type BookCommentReply,
  type BookCommentWithContext,
  type BookReadBundle,
  type BookSummary,
  type Chapter,
  type ChapterAudioTake,
  type ChapterImageTake,
  type ChapterKind,
  type ChapterScene,
  type ChapterStatus,
  type ChapterSummary,
  type CharacterTimelineState,
  type ImageFocus,
  type MusicalBrief,
  type SceneCharacterState,
  type SeriesBookLink,
  type SeriesSummary,
} from "../shared/types.ts";
import { normalizeAudioMode } from "./db.ts";
import { roundUsd } from "./pricing.ts";

interface SeriesRow {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  art_style: string;
  musical_palette: string;
  category: string;
  created_at: string;
  updated_at: string;
}

interface BookRow {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  art_style: string;
  musical_palette: string;
  category: string;
  series_id: string | null;
  series_position: number | null;
  reading_wpm: number;
  created_at: string;
  updated_at: string;
}

interface BookCharacterRow {
  id: string;
  book_id: string;
  name: string;
  aliases_json: string;
  visual_profile: string;
  created_at: string;
  updated_at: string;
}

interface CharacterStateRow {
  id: string;
  character_id: string;
  chapter_id: string;
  chapter_position: number;
  scene_position: number;
  state_label: string;
  appearance_delta: string;
  reference_image_filename: string | null;
  created_at: string;
}

interface ChapterRow {
  id: string;
  book_id: string;
  position: number;
  title: string;
  raw_text: string;
  kind: string;
  direction: string;
  story_summary: string;
  ending_tone: string;
  status: string;
  progress_label: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

interface ChapterSceneRow {
  id: string;
  chapter_id: string;
  position: number;
  title: string;
  excerpt: string;
  shift_reason: string;
  word_count: number;
  target_seconds: number;
  audio_mode: string;
  audio_rationale: string;
  needs_image: number;
  image_focus: string;
  image_rationale: string;
  visual_cue: string;
  character_names_json: string;
  character_states_json: string;
  musical_brief_json: string | null;
  audio_status: string;
  image_status: string;
  last_error: string | null;
  active_take_id: string | null;
  active_image_id: string | null;
  created_at: string;
  updated_at: string;
}

interface AudioTakeRow {
  id: string;
  chapter_scene_id: string;
  version: number;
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

interface ImageTakeRow {
  id: string;
  chapter_scene_id: string;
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

interface BookCommentRow {
  id: string;
  book_id: string;
  chapter_id: string;
  scene_id: string | null;
  paragraph_index: number;
  start_offset: number;
  end_offset: number;
  quote: string;
  body: string;
  author_name: string;
  color: string | null;
  resolved: number;
  created_at: string;
  updated_at: string;
}

interface BookCommentReplyRow {
  id: string;
  comment_id: string;
  body: string;
  author_name: string;
  created_at: string;
}

export interface CreateBookCommentReplyInput {
  body: string;
  authorName?: string;
}

export interface CreateBookCommentInput {
  chapterId: string;
  sceneId?: string | null;
  paragraphIndex?: number;
  startOffset?: number;
  endOffset?: number;
  quote: string;
  body: string;
  authorName?: string;
  color?: string | null;
}

export interface UpdateBookCommentInput {
  body?: string;
  resolved?: boolean;
  color?: string | null;
}

export interface CreateSeriesInput {
  title: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
}

export interface UpdateSeriesInput {
  title?: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
}

export interface SeriesContextForBook {
  series: SeriesSummary | null;
  effectiveArtStyle: string;
  effectiveMusicalPalette: string;
  effectiveCharacters: BookCharacter[];
  priorBookDigests: Array<{
    chapterPosition: number;
    title: string;
    storySummary: string;
    endingTone: string;
    lastSceneTitle?: string;
    lastSceneAudioMode?: AudioMode;
    lastSceneMood?: string;
    lastSceneInstrumentation?: string;
  }>;
  previousBookLastSceneNote: string;
}

export interface CreateBookInput {
  title: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
  seriesId?: string | null;
  seriesPosition?: number | null;
  readingWpm?: number;
}

export interface UpdateBookInput {
  title?: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
  seriesId?: string | null;
  seriesPosition?: number | null;
  readingWpm?: number;
}

export interface BookCharacterDraftInput {
  name: string;
  aliases?: string[];
  visualProfile: string;
}

export interface CreateChapterInput {
  title?: string;
  text: string;
  kind?: ChapterKind;
  direction?: string;
}

export interface UpdateChapterInput {
  title?: string;
  rawText?: string;
  direction?: string;
}

export interface ChapterSceneDraftInput {
  title: string;
  excerpt: string;
  shiftReason: string;
  wordCount: number;
  targetSeconds: number;
  audioMode: AudioMode;
  audioRationale: string;
  needsImage: boolean;
  imageFocus?: ImageFocus;
  imageRationale: string;
  visualCue: string;
  characterNames?: string[];
  characterStates?: SceneCharacterState[];
  musicalBrief: MusicalBrief | null;
}

export interface UpdateChapterSceneInput {
  title?: string;
  excerpt?: string;
  audioMode?: AudioMode;
  audioRationale?: string;
  needsImage?: boolean;
  imageFocus?: ImageFocus;
  imageRationale?: string;
  visualCue?: string;
  characterNames?: string[];
  characterStates?: SceneCharacterState[];
  musicalBrief?: MusicalBrief | null;
  activeTakeId?: string | null;
  activeImageId?: string | null;
}

function makeId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

function parseBrief(raw: string | null): MusicalBrief | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MusicalBrief;
  } catch {
    return null;
  }
}

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function normalizeBookCategory(raw: unknown): BookCategory {
  return raw === "test" ? "test" : "promoted";
}

function normalizeImageFocus(raw: unknown): ImageFocus {
  if (raw === "environment" || raw === "character" || raw === "moment") {
    return raw;
  }
  return "moment";
}

function parseCharacterStates(raw: string | null | undefined): SceneCharacterState[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        name: String(item?.name ?? "").trim(),
        stateLabel: String(item?.stateLabel ?? "").trim(),
        appearanceDelta: String(item?.appearanceDelta ?? "").trim(),
      }))
      .filter((item) => item.name.length > 0 && (item.stateLabel.length > 0 || item.appearanceDelta.length > 0));
  } catch {
    return [];
  }
}

function rowToCharacterState(row: CharacterStateRow): CharacterTimelineState {
  return {
    id: row.id,
    characterId: row.character_id,
    chapterId: row.chapter_id,
    chapterPosition: Number(row.chapter_position ?? 1),
    scenePosition: Number(row.scene_position ?? 1),
    stateLabel: row.state_label,
    appearanceDelta: row.appearance_delta,
    referenceImageFilename: row.reference_image_filename || null,
    createdAt: row.created_at,
  };
}

function rowToCharacter(row: BookCharacterRow, states: CharacterTimelineState[] = []): BookCharacter {
  return {
    id: row.id,
    bookId: row.book_id,
    name: row.name,
    aliases: parseStringArray(row.aliases_json),
    visualProfile: row.visual_profile,
    states,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function deriveChapterTitle(text: string, fallbackPos: number, explicit?: string): string {
  const trimmed = (explicit ?? "").trim();
  if (trimmed) return trimmed.slice(0, 140);
  const firstLine = text
    .trim()
    .split(/\r?\n/)
    .find((line) => line.trim().length > 0);
  if (!firstLine) return `Chapter ${fallbackPos}`;
  const clean = firstLine.replace(/^#+\s*/, "").trim();
  return clean.length > 72 ? `${clean.slice(0, 69)}...` : clean;
}

function rowToAudioTake(row: AudioTakeRow): ChapterAudioTake {
  return {
    id: row.id,
    chapterSceneId: row.chapter_scene_id,
    version: Number(row.version),
    interactionId: row.interaction_id,
    prompt: row.prompt,
    songPlan: row.song_plan,
    audioFilename: row.audio_filename,
    mimeType: row.mime_type || "audio/mpeg",
    byteSize: Number(row.byte_size ?? 0),
    durationSeconds:
      typeof row.duration_seconds === "number" && Number.isFinite(row.duration_seconds)
        ? row.duration_seconds
        : null,
    estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd ?? 0)),
    costUsd: roundUsd(Number(row.cost_usd ?? 0)),
    createdAt: row.created_at,
  };
}

function rowToImageTake(row: ImageTakeRow): ChapterImageTake {
  return {
    id: row.id,
    chapterSceneId: row.chapter_scene_id,
    version: Number(row.version),
    interactionId: row.interaction_id,
    prompt: row.prompt,
    filename: row.filename,
    mimeType: row.mime_type || "image/png",
    byteSize: Number(row.byte_size ?? 0),
    estimatedCostUsd: roundUsd(Number(row.estimated_cost_usd ?? 0)),
    costUsd: roundUsd(Number(row.cost_usd ?? 0)),
    createdAt: row.created_at,
  };
}

function rowToBookCommentReply(row: BookCommentReplyRow): BookCommentReply {
  return {
    id: row.id,
    commentId: row.comment_id,
    body: row.body,
    authorName: row.author_name || "Anonymous",
    createdAt: row.created_at,
  };
}

function rowToBookComment(row: BookCommentRow, replies: BookCommentReply[] = []): BookComment {
  const normalizedColor = normalizeCommentColor(row.color);
  return {
    id: row.id,
    bookId: row.book_id,
    chapterId: row.chapter_id,
    sceneId: row.scene_id ?? null,
    paragraphIndex: Math.max(0, Number(row.paragraph_index ?? 0)),
    startOffset: Math.max(0, Number(row.start_offset ?? 0)),
    endOffset: Math.max(0, Number(row.end_offset ?? 0)),
    quote: row.quote,
    body: row.body,
    authorName: row.author_name || "Anonymous",
    color: normalizedColor ?? null,
    resolved: Number(row.resolved) === 1,
    replies,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class BooksStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS series (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        synopsis TEXT NOT NULL DEFAULT '',
        art_style TEXT NOT NULL DEFAULT '',
        musical_palette TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'promoted' CHECK (category IN ('promoted', 'test')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS books (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        synopsis TEXT NOT NULL DEFAULT '',
        art_style TEXT NOT NULL DEFAULT '',
        musical_palette TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'promoted' CHECK (category IN ('promoted', 'test')),
        series_id TEXT REFERENCES series(id) ON DELETE SET NULL,
        series_position INTEGER,
        reading_wpm INTEGER NOT NULL DEFAULT ${DEFAULT_READING_WPM},
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS book_characters (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        aliases_json TEXT NOT NULL DEFAULT '[]',
        visual_profile TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS book_character_states (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES book_characters(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        chapter_position INTEGER NOT NULL DEFAULT 1,
        scene_position INTEGER NOT NULL DEFAULT 1,
        state_label TEXT NOT NULL DEFAULT '',
        appearance_delta TEXT NOT NULL DEFAULT '',
        reference_image_filename TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(character_id, chapter_id, scene_position)
      );

      CREATE TABLE IF NOT EXISTS chapters (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        raw_text TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'chapter' CHECK (kind IN ('chapter', 'scene')),
        direction TEXT NOT NULL DEFAULT '',
        story_summary TEXT NOT NULL DEFAULT '',
        ending_tone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'analyzing', 'producing', 'ready', 'failed')),
        progress_label TEXT NOT NULL DEFAULT '',
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chapter_scenes (
        id TEXT PRIMARY KEY,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        shift_reason TEXT NOT NULL DEFAULT '',
        word_count INTEGER NOT NULL DEFAULT 0,
        target_seconds INTEGER NOT NULL DEFAULT 60,
        audio_mode TEXT NOT NULL DEFAULT 'score' CHECK (audio_mode IN ('score', 'ambience', 'silence')),
        audio_rationale TEXT NOT NULL DEFAULT '',
        needs_image INTEGER NOT NULL DEFAULT 0,
        image_focus TEXT NOT NULL DEFAULT 'moment',
        image_rationale TEXT NOT NULL DEFAULT '',
        visual_cue TEXT NOT NULL DEFAULT '',
        character_names_json TEXT NOT NULL DEFAULT '[]',
        character_states_json TEXT NOT NULL DEFAULT '[]',
        musical_brief_json TEXT,
        audio_status TEXT NOT NULL DEFAULT 'idle' CHECK (audio_status IN ('idle', 'generating', 'ready', 'skipped', 'failed')),
        image_status TEXT NOT NULL DEFAULT 'idle' CHECK (image_status IN ('idle', 'generating', 'ready', 'skipped', 'failed')),
        last_error TEXT,
        active_take_id TEXT,
        active_image_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(chapter_id, position)
      );

      CREATE TABLE IF NOT EXISTS scene_audio_takes (
        id TEXT PRIMARY KEY,
        chapter_scene_id TEXT NOT NULL REFERENCES chapter_scenes(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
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
        UNIQUE(chapter_scene_id, version)
      );

      CREATE TABLE IF NOT EXISTS scene_image_takes (
        id TEXT PRIMARY KEY,
        chapter_scene_id TEXT NOT NULL REFERENCES chapter_scenes(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        interaction_id TEXT,
        prompt TEXT NOT NULL DEFAULT '',
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'image/png',
        byte_size INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(chapter_scene_id, version)
      );

      CREATE TABLE IF NOT EXISTS book_comments (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        scene_id TEXT REFERENCES chapter_scenes(id) ON DELETE SET NULL,
        paragraph_index INTEGER NOT NULL DEFAULT 0,
        start_offset INTEGER NOT NULL DEFAULT 0,
        end_offset INTEGER NOT NULL DEFAULT 0,
        quote TEXT NOT NULL,
        body TEXT NOT NULL,
        author_name TEXT NOT NULL DEFAULT 'Anonymous',
        color TEXT,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS book_comment_replies (
        id TEXT PRIMARY KEY,
        comment_id TEXT NOT NULL REFERENCES book_comments(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        author_name TEXT NOT NULL DEFAULT 'Anonymous',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chapters_book_id ON chapters(book_id, position);
      CREATE INDEX IF NOT EXISTS idx_book_characters_book_id ON book_characters(book_id, name);
      CREATE INDEX IF NOT EXISTS idx_book_character_states_char ON book_character_states(character_id, chapter_position, scene_position);
      CREATE INDEX IF NOT EXISTS idx_chapter_scenes_chapter_id ON chapter_scenes(chapter_id, position);
      CREATE INDEX IF NOT EXISTS idx_scene_audio_takes_scene ON scene_audio_takes(chapter_scene_id, version);
      CREATE INDEX IF NOT EXISTS idx_scene_image_takes_scene ON scene_image_takes(chapter_scene_id, version);
      CREATE INDEX IF NOT EXISTS idx_book_comments_book ON book_comments(book_id, chapter_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_book_comment_replies_comment ON book_comment_replies(comment_id, created_at);
    `);

    this.ensureMigrations();
    this.recoverInterrupted();
  }

  private hasColumn(table: string, colName: string): boolean {
    const cols = this.db
      .prepare(`PRAGMA table_info(${table})`)
      .all() as unknown as Array<{ name: string }>;
    return cols.some((c) => c.name === colName);
  }

  private ensureMigrations(): void {
    if (!this.hasColumn("books", "art_style")) {
      this.db.exec(`ALTER TABLE books ADD COLUMN art_style TEXT NOT NULL DEFAULT ''`);
    }
    if (!this.hasColumn("books", "musical_palette")) {
      this.db.exec(`ALTER TABLE books ADD COLUMN musical_palette TEXT NOT NULL DEFAULT ''`);
    }
    if (!this.hasColumn("books", "category")) {
      this.db.exec(
        `ALTER TABLE books ADD COLUMN category TEXT NOT NULL DEFAULT 'promoted' CHECK (category IN ('promoted', 'test'))`,
      );
    }
    if (!this.hasColumn("books", "series_id")) {
      this.db.exec(`ALTER TABLE books ADD COLUMN series_id TEXT REFERENCES series(id) ON DELETE SET NULL`);
    }
    if (!this.hasColumn("books", "series_position")) {
      this.db.exec(`ALTER TABLE books ADD COLUMN series_position INTEGER`);
    }
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_books_series_id ON books(series_id, series_position)`);
    if (!this.hasColumn("chapters", "story_summary")) {
      this.db.exec(`ALTER TABLE chapters ADD COLUMN story_summary TEXT NOT NULL DEFAULT ''`);
    }
    if (!this.hasColumn("chapters", "ending_tone")) {
      this.db.exec(`ALTER TABLE chapters ADD COLUMN ending_tone TEXT NOT NULL DEFAULT ''`);
    }
    if (!this.hasColumn("chapter_scenes", "character_names_json")) {
      this.db.exec(
        `ALTER TABLE chapter_scenes ADD COLUMN character_names_json TEXT NOT NULL DEFAULT '[]'`,
      );
    }
    if (!this.hasColumn("chapter_scenes", "image_focus")) {
      this.db.exec(
        `ALTER TABLE chapter_scenes ADD COLUMN image_focus TEXT NOT NULL DEFAULT 'moment'`,
      );
    }
    if (!this.hasColumn("chapter_scenes", "character_states_json")) {
      this.db.exec(
        `ALTER TABLE chapter_scenes ADD COLUMN character_states_json TEXT NOT NULL DEFAULT '[]'`,
      );
    }
    if (!this.hasColumn("book_comments", "color")) {
      this.db.exec(`ALTER TABLE book_comments ADD COLUMN color TEXT`);
    }
  }

  recoverInterrupted(): number {
    const now = new Date().toISOString();
    const ch = this.db
      .prepare(`
        UPDATE chapters
        SET status = 'failed',
            progress_label = 'Interrupted by server restart',
            last_error = 'Production interrupted by server restart.',
            updated_at = ?
        WHERE status IN ('analyzing', 'producing')
      `)
      .run(now);
    const sa = this.db
      .prepare(`
        UPDATE chapter_scenes
        SET audio_status = 'failed',
            last_error = 'Interrupted by server restart.',
            updated_at = ?
        WHERE audio_status = 'generating'
      `)
      .run(now);
    const si = this.db
      .prepare(`
        UPDATE chapter_scenes
        SET image_status = 'failed',
            last_error = 'Interrupted by server restart.',
            updated_at = ?
        WHERE image_status = 'generating'
      `)
      .run(now);
    return Number(ch.changes) + Number(sa.changes) + Number(si.changes);
  }

  private getChapterSummariesForBook(bookId: string): ChapterSummary[] {
    const rows = this.db
      .prepare(`
        SELECT c.id, c.book_id, c.position, c.title, c.raw_text, c.kind, c.status, c.progress_label, c.updated_at,
               (SELECT COUNT(*) FROM chapter_scenes cs WHERE cs.chapter_id = c.id) AS scene_count,
               (SELECT COUNT(*) FROM chapter_scenes cs WHERE cs.chapter_id = c.id AND cs.audio_status = 'ready') AS ready_audio_count,
               (SELECT COUNT(*) FROM chapter_scenes cs WHERE cs.chapter_id = c.id AND cs.image_status = 'ready') AS ready_image_count,
               (SELECT COALESCE(SUM(ce.cost_usd), 0) FROM cost_events ce WHERE ce.scene_id = c.id) AS total_cost_usd
        FROM chapters c
        WHERE c.book_id = ?
        ORDER BY c.position ASC, c.created_at ASC
      `)
      .all(bookId) as unknown as Array<{
      id: string;
      book_id: string;
      position: number;
      title: string;
      raw_text: string;
      kind: string;
      status: string;
      progress_label: string;
      updated_at: string;
      scene_count: number;
      ready_audio_count: number;
      ready_image_count: number;
      total_cost_usd: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      bookId: row.book_id,
      position: Number(row.position),
      title: row.title,
      kind: row.kind === "scene" ? "scene" : "chapter",
      wordCount: countWords(row.raw_text),
      status: row.status as ChapterStatus,
      progressLabel: row.progress_label,
      sceneCount: Number(row.scene_count ?? 0),
      readyAudioCount: Number(row.ready_audio_count ?? 0),
      readyImageCount: Number(row.ready_image_count ?? 0),
      totalCostUsd: roundUsd(Number(row.total_cost_usd ?? 0)),
      updatedAt: row.updated_at,
    }));
  }

  listBookCharacters(bookId: string): BookCharacter[] {
    const rows = this.db
      .prepare(`SELECT * FROM book_characters WHERE book_id = ? ORDER BY created_at ASC, name ASC`)
      .all(bookId) as unknown as BookCharacterRow[];
    if (rows.length === 0) return [];
    const stateRows = this.db
      .prepare(`
        SELECT bcs.*
        FROM book_character_states bcs
        JOIN book_characters bc ON bc.id = bcs.character_id
        WHERE bc.book_id = ?
        ORDER BY bcs.chapter_position ASC, bcs.scene_position ASC, bcs.created_at ASC
      `)
      .all(bookId) as unknown as CharacterStateRow[];
    const byChar = new Map<string, CharacterTimelineState[]>();
    for (const sr of stateRows) {
      const list = byChar.get(sr.character_id) ?? [];
      list.push(rowToCharacterState(sr));
      byChar.set(sr.character_id, list);
    }
    return rows.map((r) => rowToCharacter(r, byChar.get(r.id) ?? []));
  }

  upsertCharacterTimelineState(input: {
    characterId: string;
    chapterId: string;
    chapterPosition: number;
    scenePosition: number;
    stateLabel: string;
    appearanceDelta: string;
    referenceImageFilename?: string | null;
  }): void {
    const now = new Date().toISOString();
    const id = makeId("cst");
    this.db
      .prepare(`
        INSERT INTO book_character_states (
          id, character_id, chapter_id, chapter_position, scene_position,
          state_label, appearance_delta, reference_image_filename, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(character_id, chapter_id, scene_position) DO UPDATE SET
          state_label = CASE WHEN LENGTH(excluded.state_label) > 0 THEN excluded.state_label ELSE book_character_states.state_label END,
          appearance_delta = CASE WHEN LENGTH(excluded.appearance_delta) > 0 THEN excluded.appearance_delta ELSE book_character_states.appearance_delta END,
          reference_image_filename = COALESCE(excluded.reference_image_filename, book_character_states.reference_image_filename)
      `)
      .run(
        id,
        input.characterId,
        input.chapterId,
        Math.max(1, Math.round(input.chapterPosition)),
        Math.max(1, Math.round(input.scenePosition)),
        input.stateLabel.trim().slice(0, 120),
        input.appearanceDelta.trim().slice(0, 600),
        input.referenceImageFilename ?? null,
        now,
      );
  }

  upsertBookCharacters(bookId: string, drafts: BookCharacterDraftInput[]): BookCharacter[] {
    const existing = this.listBookCharacters(bookId);
    const now = new Date().toISOString();

    for (const draft of drafts) {
      const name = draft.name.trim();
      const visualProfile = draft.visualProfile.trim();
      if (!name || !visualProfile) continue;

      const lower = name.toLowerCase();
      const match = existing.find(
        (c) =>
          c.name.toLowerCase() === lower ||
          c.aliases.some((a) => a.toLowerCase() === lower),
      );
      const aliases = Array.from(
        new Set([...(match?.aliases ?? []), ...(draft.aliases ?? []).map((a) => a.trim()).filter(Boolean)]),
      );

      if (match) {
        this.db
          .prepare(`
            UPDATE book_characters
            SET aliases_json = ?,
                visual_profile = CASE WHEN LENGTH(visual_profile) < 20 THEN ? ELSE visual_profile END,
                updated_at = ?
            WHERE id = ?
          `)
          .run(JSON.stringify(aliases), visualProfile, now, match.id);
      } else {
        const id = makeId("chr");
        this.db
          .prepare(`
            INSERT INTO book_characters (id, book_id, name, aliases_json, visual_profile, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(id, bookId, name, JSON.stringify(aliases), visualProfile, now, now);
        existing.push({
          id,
          bookId,
          name,
          aliases,
          visualProfile,
          states: [],
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    return this.listBookCharacters(bookId);
  }

  updateBookCharacter(
    characterId: string,
    patch: { name?: string; aliases?: string[]; visualProfile?: string },
  ): BookCharacter | null {
    const row = this.db
      .prepare(`SELECT * FROM book_characters WHERE id = ?`)
      .get(characterId) as unknown as BookCharacterRow | undefined;
    if (!row) return null;
    const existing = rowToCharacter(row);
    const now = new Date().toISOString();
    const name = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
    const aliases = patch.aliases !== undefined ? patch.aliases : existing.aliases;
    const visualProfile =
      patch.visualProfile !== undefined ? patch.visualProfile.trim() : existing.visualProfile;

    this.db
      .prepare(`
        UPDATE book_characters
        SET name = ?, aliases_json = ?, visual_profile = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(name, JSON.stringify(aliases), visualProfile, now, characterId);

    const updated = this.db
      .prepare(`SELECT * FROM book_characters WHERE id = ?`)
      .get(characterId) as unknown as BookCharacterRow;
    return rowToCharacter(updated);
  }

  deleteBookCharacter(characterId: string): boolean {
    const res = this.db.prepare(`DELETE FROM book_characters WHERE id = ?`).run(characterId);
    return Number(res.changes) > 0;
  }

  private hydrateBookSummary(row: BookRow, seriesTitleMap?: Map<string, string>): BookSummary {
    const chapters = this.getChapterSummariesForBook(row.id);
    const characters = this.listBookCharacters(row.id);
    const totalCostUsd = roundUsd(chapters.reduce((sum, ch) => sum + ch.totalCostUsd, 0));
    const seriesId = row.series_id ?? null;
    let seriesTitle: string | null = null;
    if (seriesId) {
      if (seriesTitleMap) {
        seriesTitle = seriesTitleMap.get(seriesId) ?? null;
      } else {
        const sRow = this.db
          .prepare(`SELECT title FROM series WHERE id = ?`)
          .get(seriesId) as unknown as { title: string } | undefined;
        seriesTitle = sRow?.title ?? null;
      }
    }
    const seriesPosition =
      seriesId && typeof row.series_position === "number" && Number.isFinite(row.series_position)
        ? Math.max(1, Math.round(row.series_position))
        : null;
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      synopsis: row.synopsis,
      artStyle: row.art_style ?? "",
      musicalPalette: row.musical_palette ?? "",
      category: normalizeBookCategory(row.category),
      seriesId,
      seriesTitle,
      seriesPosition,
      readingWpm: normalizeReadingWpm(row.reading_wpm),
      chapterCount: chapters.length,
      characterCount: characters.length,
      totalCostUsd,
      updatedAt: row.updated_at,
      chapters,
    };
  }

  private nextSeriesPosition(seriesId: string): number {
    const row = this.db
      .prepare(`SELECT COALESCE(MAX(series_position), 0) + 1 AS next_pos FROM books WHERE series_id = ?`)
      .get(seriesId) as unknown as { next_pos: number };
    return Math.max(1, Number(row?.next_pos ?? 1));
  }

  private hydrateSeriesSummary(row: SeriesRow): SeriesSummary {
    const bookRows = this.db
      .prepare(`
        SELECT * FROM books
        WHERE series_id = ?
        ORDER BY COALESCE(series_position, 999999) ASC, created_at ASC
      `)
      .all(row.id) as unknown as BookRow[];
    const titleMap = new Map<string, string>([[row.id, row.title]]);
    const booksList = bookRows.map((b) => this.hydrateBookSummary(b, titleMap));
    const totalCostUsd = roundUsd(booksList.reduce((sum, b) => sum + b.totalCostUsd, 0));
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      synopsis: row.synopsis,
      artStyle: row.art_style ?? "",
      musicalPalette: row.musical_palette ?? "",
      category: normalizeBookCategory(row.category),
      bookCount: booksList.length,
      totalCostUsd,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      books: booksList,
    };
  }

  listSeries(): SeriesSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM series ORDER BY updated_at DESC`)
      .all() as unknown as SeriesRow[];
    return rows.map((row) => this.hydrateSeriesSummary(row));
  }

  getSeries(seriesId: string): SeriesSummary | null {
    const row = this.db
      .prepare(`SELECT * FROM series WHERE id = ?`)
      .get(seriesId) as unknown as SeriesRow | undefined;
    return row ? this.hydrateSeriesSummary(row) : null;
  }

  findSeriesByTitle(title: string): SeriesSummary | null {
    const row = this.db
      .prepare(`SELECT id FROM series WHERE LOWER(title) = LOWER(?) LIMIT 1`)
      .get(title.trim()) as unknown as { id: string } | undefined;
    return row ? this.getSeries(row.id) : null;
  }

  createSeries(input: CreateSeriesInput): SeriesSummary {
    const id = makeId("ser");
    const now = new Date().toISOString();
    const title = input.title.trim().slice(0, 140) || "Untitled Series";
    const author = (input.author ?? "").trim().slice(0, 120);
    const synopsis = (input.synopsis ?? "").trim();
    const artStyle = (input.artStyle ?? "").trim();
    const musicalPalette = (input.musicalPalette ?? "").trim();
    const category = normalizeBookCategory(input.category);

    this.db
      .prepare(`
        INSERT INTO series (id, title, author, synopsis, art_style, musical_palette, category, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(id, title, author, synopsis, artStyle, musicalPalette, category, now, now);

    return this.getSeries(id)!;
  }

  updateSeries(seriesId: string, patch: UpdateSeriesInput): SeriesSummary | null {
    const existing = this.getSeries(seriesId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const title =
      patch.title !== undefined
        ? patch.title.trim().slice(0, 140) || existing.title
        : existing.title;
    const author = patch.author !== undefined ? patch.author.trim().slice(0, 120) : existing.author;
    const synopsis = patch.synopsis !== undefined ? patch.synopsis.trim() : existing.synopsis;
    const artStyle = patch.artStyle !== undefined ? patch.artStyle.trim() : existing.artStyle;
    const musicalPalette =
      patch.musicalPalette !== undefined ? patch.musicalPalette.trim() : existing.musicalPalette;
    const category =
      patch.category !== undefined ? normalizeBookCategory(patch.category) : existing.category;

    this.db
      .prepare(`
        UPDATE series
        SET title = ?, author = ?, synopsis = ?, art_style = ?, musical_palette = ?, category = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(title, author, synopsis, artStyle, musicalPalette, category, now, seriesId);

    if (patch.category !== undefined) {
      this.db
        .prepare(`UPDATE books SET category = ?, updated_at = ? WHERE series_id = ?`)
        .run(category, now, seriesId);
    }

    return this.getSeries(seriesId);
  }

  resetSeriesContext(
    seriesId: string,
    opts: { includeBooks?: boolean } = {},
  ): SeriesSummary | null {
    const existing = this.getSeries(seriesId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE series SET art_style = '', musical_palette = '', updated_at = ? WHERE id = ?`)
      .run(now, seriesId);
    if (opts.includeBooks) {
      for (const b of existing.books) {
        this.resetBookContext(b.id);
      }
    }
    return this.getSeries(seriesId);
  }

  deleteSeries(seriesId: string): boolean {
    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`UPDATE books SET series_id = NULL, series_position = NULL, updated_at = ? WHERE series_id = ?`)
        .run(now, seriesId);
      const res = this.db.prepare(`DELETE FROM series WHERE id = ?`).run(seriesId);
      this.db.exec("COMMIT");
      return Number(res.changes) > 0;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getSeriesContextForBook(bookId: string): SeriesContextForBook {
    const book = this.getBook(bookId);
    if (!book) {
      return {
        series: null,
        effectiveArtStyle: "",
        effectiveMusicalPalette: "",
        effectiveCharacters: [],
        priorBookDigests: [],
        previousBookLastSceneNote: "",
      };
    }

    if (!book.seriesId) {
      return {
        series: null,
        effectiveArtStyle: book.artStyle,
        effectiveMusicalPalette: book.musicalPalette,
        effectiveCharacters: book.characters,
        priorBookDigests: [],
        previousBookLastSceneNote: "",
      };
    }

    const series = this.getSeries(book.seriesId);
    if (!series) {
      return {
        series: null,
        effectiveArtStyle: book.artStyle,
        effectiveMusicalPalette: book.musicalPalette,
        effectiveCharacters: book.characters,
        priorBookDigests: [],
        previousBookLastSceneNote: "",
      };
    }

    const currentPos = book.seriesPosition ?? Number.MAX_SAFE_INTEGER;
    const priorBooks = series.books.filter(
      (b) => b.id !== book.id && (b.seriesPosition ?? Number.MAX_SAFE_INTEGER) < currentPos,
    );

    const effectiveArtStyle =
      book.artStyle ||
      series.artStyle ||
      [...priorBooks].reverse().find((b) => b.artStyle)?.artStyle ||
      "";
    const effectiveMusicalPalette =
      book.musicalPalette ||
      series.musicalPalette ||
      [...priorBooks].reverse().find((b) => b.musicalPalette)?.musicalPalette ||
      "";

    // Merge recurring characters across earlier books in the series with current book's cast.
    // Carry forward the latest portrait reference from prior books at chapterPosition=0, scenePosition=0
    // so visual likeness locks cleanly on Book 2 Chapter 1.
    const mergedCharacters: BookCharacter[] = book.characters.map((ch) => ({
      ...ch,
      aliases: [...ch.aliases],
      states: [...ch.states],
    }));

    const findMergedCharacter = (name: string, aliases: string[]): BookCharacter | undefined => {
      const candidates = new Set([name, ...aliases].map((s) => s.trim().toLowerCase()).filter(Boolean));
      return mergedCharacters.find((c) => {
        const existingNames = [c.name, ...c.aliases].map((s) => s.trim().toLowerCase());
        return existingNames.some((n) => candidates.has(n));
      });
    };

    for (const priorBook of priorBooks) {
      const priorChars = this.listBookCharacters(priorBook.id);
      for (const pc of priorChars) {
        const latestStateWithRef = [...pc.states]
          .filter((st) => Boolean(st.referenceImageFilename))
          .at(-1);
        const latestState = pc.states.at(-1);
        const carryAnchor: CharacterTimelineState | null =
          latestStateWithRef || latestState
            ? {
                ...(latestStateWithRef ?? latestState)!,
                chapterPosition: 0,
                scenePosition: 0,
                stateLabel: `Book ${priorBook.seriesPosition ?? "?"}: ${(latestStateWithRef ?? latestState)!.stateLabel}`,
              }
            : null;

        const match = findMergedCharacter(pc.name, pc.aliases);
        if (match) {
          if (carryAnchor && !match.states.some((st) => st.chapterPosition === 0)) {
            match.states = [carryAnchor, ...match.states];
          }
          if (match.visualProfile.length < 20 && pc.visualProfile.length >= 20) {
            match.visualProfile = pc.visualProfile;
          }
        } else {
          mergedCharacters.push({
            ...pc,
            states: carryAnchor ? [carryAnchor] : [],
          });
        }
      }
    }

    const priorBookDigests: SeriesContextForBook["priorBookDigests"] = [];
    let previousBookLastSceneNote = "";

    for (const priorBook of priorBooks) {
      const priorChaptersList = priorBook.chapters
        .map((summary) => this.getChapter(summary.id))
        .filter((ch): ch is Chapter => ch !== null);
      if (priorChaptersList.length === 0) continue;
      const lastCh = priorChaptersList.at(-1)!;
      const lastSc = lastCh.scenes.at(-1);
      const chapterSummaries = priorChaptersList
        .map((ch) => ch.storySummary || `${ch.title}`)
        .filter(Boolean)
        .join(" | ");
      const summary = priorBook.synopsis
        ? `${priorBook.synopsis} (${chapterSummaries})`.slice(0, 650)
        : chapterSummaries.slice(0, 650);
      const endingTone =
        lastCh.endingTone ||
        lastSc?.musicalBrief?.authorTone ||
        lastSc?.musicalBrief?.mood ||
        "";

      priorBookDigests.push({
        chapterPosition: 0,
        title: `Book ${priorBook.seriesPosition ?? "?"}: ${priorBook.title}`,
        storySummary: summary,
        endingTone,
        lastSceneTitle: lastSc?.title,
        lastSceneAudioMode: lastSc?.audioMode,
        lastSceneMood: lastSc?.musicalBrief?.mood,
        lastSceneInstrumentation: lastSc?.musicalBrief?.instrumentation,
      });

      if (lastSc) {
        const parts = [
          `Book ${priorBook.seriesPosition ?? "?"} "${priorBook.title}" ended on "${lastSc.title}" (${lastSc.audioMode})`,
          lastSc.musicalBrief?.mood ? `Mood: ${lastSc.musicalBrief.mood}` : "",
          lastSc.musicalBrief?.instrumentation
            ? `Instruments: ${lastSc.musicalBrief.instrumentation}`
            : "",
          endingTone ? `Ending tone: ${endingTone}` : "",
        ].filter(Boolean);
        previousBookLastSceneNote = parts.join(" | ");
      }
    }

    return {
      series,
      effectiveArtStyle,
      effectiveMusicalPalette,
      effectiveCharacters: mergedCharacters,
      priorBookDigests,
      previousBookLastSceneNote,
    };
  }

  listBooks(): BookSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM books ORDER BY updated_at DESC`)
      .all() as unknown as BookRow[];
    const seriesRows = this.db
      .prepare(`SELECT id, title FROM series`)
      .all() as unknown as Array<{ id: string; title: string }>;
    const titleMap = new Map(seriesRows.map((s) => [s.id, s.title]));
    return rows.map((row) => this.hydrateBookSummary(row, titleMap));
  }

  getBook(bookId: string): Book | null {
    const row = this.db
      .prepare(`SELECT * FROM books WHERE id = ?`)
      .get(bookId) as unknown as BookRow | undefined;
    if (!row) return null;
    const summary = this.hydrateBookSummary(row);
    const characters = this.listBookCharacters(row.id);
    return {
      id: summary.id,
      title: summary.title,
      author: summary.author,
      synopsis: summary.synopsis,
      artStyle: summary.artStyle,
      musicalPalette: summary.musicalPalette,
      category: summary.category,
      seriesId: summary.seriesId,
      seriesTitle: summary.seriesTitle,
      seriesPosition: summary.seriesPosition,
      readingWpm: summary.readingWpm,
      totalCostUsd: summary.totalCostUsd,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      characters,
      chapters: summary.chapters,
    };
  }

  getBookWithChapters(bookId: string): BookReadBundle | null {
    const book = this.getBook(bookId);
    if (!book) return null;
    const chapters: Chapter[] = [];
    for (const summary of book.chapters) {
      const ch = this.getChapter(summary.id);
      if (ch) chapters.push(ch);
    }

    let seriesInfo: BookReadBundle["series"] = null;
    if (book.seriesId) {
      const ser = this.getSeries(book.seriesId);
      if (ser) {
        const seriesCtx = this.getSeriesContextForBook(book.id);
        const idx = ser.books.findIndex((b) => b.id === book.id);
        const prev = idx > 0 ? ser.books[idx - 1] : null;
        const next = idx >= 0 && idx + 1 < ser.books.length ? ser.books[idx + 1] : null;
        const toLink = (b: BookSummary | null): SeriesBookLink | null =>
          b
            ? {
                id: b.id,
                title: b.title,
                seriesPosition: b.seriesPosition ?? 1,
                chapterCount: b.chapterCount,
              }
            : null;
        seriesInfo = {
          id: ser.id,
          title: ser.title,
          author: ser.author,
          synopsis: ser.synopsis,
          artStyle: ser.artStyle,
          musicalPalette: ser.musicalPalette,
          bookCount: ser.bookCount,
          books: ser.books.map((b) => ({
            id: b.id,
            title: b.title,
            seriesPosition: b.seriesPosition ?? 1,
            chapterCount: b.chapterCount,
          })),
          inheritedCharacters: seriesCtx.effectiveCharacters,
          priorBookDigests: seriesCtx.priorBookDigests.map((d) => ({
            bookTitle: d.title,
            storySummary: d.storySummary,
            endingTone: d.endingTone,
            lastSceneTitle: d.lastSceneTitle,
            lastSceneAudioMode: d.lastSceneAudioMode,
            lastSceneMood: d.lastSceneMood,
            lastSceneInstrumentation: d.lastSceneInstrumentation,
          })),
          prevBook: toLink(prev),
          nextBook: toLink(next),
        };
      }
    }

    return { book, chapters, comments: this.listBookComments(book.id), series: seriesInfo };
  }

  private listRepliesByCommentIds(commentIds: string[]): Map<string, BookCommentReply[]> {
    const map = new Map<string, BookCommentReply[]>();
    if (commentIds.length === 0) return map;
    const placeholders = commentIds.map(() => "?").join(", ");
    const rows = this.db
      .prepare(`
        SELECT * FROM book_comment_replies
        WHERE comment_id IN (${placeholders})
        ORDER BY created_at ASC
      `)
      .all(...commentIds) as unknown as BookCommentReplyRow[];
    for (const row of rows) {
      const list = map.get(row.comment_id) ?? [];
      list.push(rowToBookCommentReply(row));
      map.set(row.comment_id, list);
    }
    return map;
  }

  listBookComments(
    bookId: string,
    opts: { status?: "open" | "resolved" | "all"; chapterId?: string; color?: string } = {},
  ): BookComment[] {
    const clauses = ["book_id = ?"];
    const params: Array<string | number> = [bookId];
    if (opts.status === "open") {
      clauses.push("resolved = 0");
    } else if (opts.status === "resolved") {
      clauses.push("resolved = 1");
    }
    if (opts.chapterId) {
      clauses.push("chapter_id = ?");
      params.push(opts.chapterId);
    }
    if (opts.color) {
      clauses.push("LOWER(COALESCE(color, '')) = LOWER(?)");
      params.push(opts.color);
    }
    const rows = this.db
      .prepare(`
        SELECT * FROM book_comments
        WHERE ${clauses.join(" AND ")}
        ORDER BY created_at ASC
      `)
      .all(...params) as unknown as BookCommentRow[];
    const replyMap = this.listRepliesByCommentIds(rows.map((r) => r.id));
    return rows.map((row) => rowToBookComment(row, replyMap.get(row.id) ?? []));
  }

  listAllComments(
    opts: {
      status?: "open" | "resolved" | "all";
      bookId?: string;
      chapterId?: string;
      color?: string;
    } = {},
  ): BookCommentWithContext[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (opts.status === "open") {
      clauses.push("bc.resolved = 0");
    } else if (opts.status === "resolved") {
      clauses.push("bc.resolved = 1");
    }
    if (opts.bookId) {
      clauses.push("bc.book_id = ?");
      params.push(opts.bookId);
    }
    if (opts.chapterId) {
      clauses.push("bc.chapter_id = ?");
      params.push(opts.chapterId);
    }
    if (opts.color) {
      clauses.push("LOWER(COALESCE(bc.color, '')) = LOWER(?)");
      params.push(opts.color);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`
        SELECT bc.*, b.title AS book_title, c.title AS chapter_title, c.position AS chapter_position
        FROM book_comments bc
        JOIN books b ON b.id = bc.book_id
        JOIN chapters c ON c.id = bc.chapter_id
        ${whereSql}
        ORDER BY bc.created_at ASC
      `)
      .all(...params) as unknown as Array<
      BookCommentRow & {
        book_title: string;
        chapter_title: string;
        chapter_position: number;
      }
    >;
    const replyMap = this.listRepliesByCommentIds(rows.map((r) => r.id));
    return rows.map((row) => ({
      ...rowToBookComment(row, replyMap.get(row.id) ?? []),
      bookTitle: row.book_title,
      chapterTitle: row.chapter_title,
      chapterPosition: Number(row.chapter_position ?? 1),
    }));
  }

  getBookComment(commentId: string): BookComment | null {
    const row = this.db
      .prepare(`SELECT * FROM book_comments WHERE id = ?`)
      .get(commentId) as unknown as BookCommentRow | undefined;
    if (!row) return null;
    const replyMap = this.listRepliesByCommentIds([row.id]);
    return rowToBookComment(row, replyMap.get(row.id) ?? []);
  }

  createBookComment(bookId: string, input: CreateBookCommentInput): BookComment | null {
    const ch = this.db
      .prepare(`SELECT id, book_id FROM chapters WHERE id = ? AND book_id = ?`)
      .get(input.chapterId, bookId) as unknown as { id: string; book_id: string } | undefined;
    if (!ch) return null;

    let validSceneId: string | null = null;
    if (input.sceneId) {
      const sc = this.db
        .prepare(`SELECT id FROM chapter_scenes WHERE id = ? AND chapter_id = ?`)
        .get(input.sceneId, input.chapterId) as unknown as { id: string } | undefined;
      if (sc) validSceneId = sc.id;
    }

    const id = makeId("cmt");
    const now = new Date().toISOString();
    const quote = input.quote.trim().slice(0, 1200);
    const body = input.body.trim().slice(0, 2000);
    const authorName = (input.authorName ?? "").trim().slice(0, 60) || "Anonymous";
    const normalizedColor = normalizeCommentColor(input.color);
    const color = normalizedColor === undefined ? null : normalizedColor;
    const paragraphIndex = Math.max(0, Math.round(Number(input.paragraphIndex ?? 0) || 0));
    const startOffset = Math.max(0, Math.round(Number(input.startOffset ?? 0) || 0));
    const endOffset = Math.max(startOffset, Math.round(Number(input.endOffset ?? startOffset) || startOffset));

    this.db
      .prepare(`
        INSERT INTO book_comments (
          id, book_id, chapter_id, scene_id, paragraph_index,
          start_offset, end_offset, quote, body, author_name, color,
          resolved, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `)
      .run(
        id,
        bookId,
        input.chapterId,
        validSceneId,
        paragraphIndex,
        startOffset,
        endOffset,
        quote,
        body,
        authorName,
        color,
        now,
        now,
      );

    return this.getBookComment(id);
  }

  updateBookComment(commentId: string, patch: UpdateBookCommentInput): BookComment | null {
    const existing = this.getBookComment(commentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const body =
      patch.body !== undefined ? patch.body.trim().slice(0, 2000) || existing.body : existing.body;
    const resolved = patch.resolved !== undefined ? (patch.resolved ? 1 : 0) : existing.resolved ? 1 : 0;
    let color = existing.color;
    if (patch.color !== undefined) {
      const normalized = normalizeCommentColor(patch.color);
      if (normalized !== undefined) {
        color = normalized;
      }
    }

    this.db
      .prepare(`UPDATE book_comments SET body = ?, color = ?, resolved = ?, updated_at = ? WHERE id = ?`)
      .run(body, color, resolved, now, commentId);

    return this.getBookComment(commentId);
  }

  deleteBookComment(commentId: string): boolean {
    const res = this.db.prepare(`DELETE FROM book_comments WHERE id = ?`).run(commentId);
    return Number(res.changes) > 0;
  }

  createBookCommentReply(
    commentId: string,
    input: CreateBookCommentReplyInput,
  ): { reply: BookCommentReply; comment: BookComment } | null {
    const existing = this.getBookComment(commentId);
    if (!existing) return null;
    const id = makeId("cmr");
    const now = new Date().toISOString();
    const body = input.body.trim().slice(0, 2000);
    const authorName = (input.authorName ?? "").trim().slice(0, 60) || "Anonymous";

    this.db
      .prepare(`
        INSERT INTO book_comment_replies (id, comment_id, body, author_name, created_at)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(id, commentId, body, authorName, now);

    this.db
      .prepare(`UPDATE book_comments SET updated_at = ? WHERE id = ?`)
      .run(now, commentId);

    const updatedComment = this.getBookComment(commentId)!;
    const reply = updatedComment.replies.find((r) => r.id === id) ?? {
      id,
      commentId,
      body,
      authorName,
      createdAt: now,
    };
    return { reply, comment: updatedComment };
  }

  deleteBookCommentReply(replyId: string): boolean {
    const res = this.db.prepare(`DELETE FROM book_comment_replies WHERE id = ?`).run(replyId);
    return Number(res.changes) > 0;
  }

  findBookByTitle(title: string): Book | null {
    const row = this.db
      .prepare(`SELECT id FROM books WHERE LOWER(title) = LOWER(?) LIMIT 1`)
      .get(title.trim()) as unknown as { id: string } | undefined;
    return row ? this.getBook(row.id) : null;
  }

  createBook(input: CreateBookInput): Book {
    const id = makeId("bk");
    const now = new Date().toISOString();
    const title = input.title.trim().slice(0, 140) || "Untitled Book";
    const author = (input.author ?? "").trim().slice(0, 120);
    const synopsis = (input.synopsis ?? "").trim();
    const artStyle = (input.artStyle ?? "").trim();
    const musicalPalette = (input.musicalPalette ?? "").trim();
    const category = normalizeBookCategory(input.category);
    const readingWpm = normalizeReadingWpm(input.readingWpm);
    const seriesId = input.seriesId && input.seriesId.trim() ? input.seriesId.trim() : null;
    const seriesPosition = seriesId
      ? typeof input.seriesPosition === "number" && Number.isFinite(input.seriesPosition) && input.seriesPosition >= 1
        ? Math.round(input.seriesPosition)
        : this.nextSeriesPosition(seriesId)
      : null;

    this.db
      .prepare(`
        INSERT INTO books (
          id, title, author, synopsis, art_style, musical_palette,
          category, series_id, series_position, reading_wpm, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        title,
        author,
        synopsis,
        artStyle,
        musicalPalette,
        category,
        seriesId,
        seriesPosition,
        readingWpm,
        now,
        now,
      );

    if (seriesId) {
      this.db.prepare(`UPDATE series SET updated_at = ? WHERE id = ?`).run(now, seriesId);
    }

    return this.getBook(id)!;
  }

  updateBook(bookId: string, patch: UpdateBookInput): Book | null {
    const existing = this.getBook(bookId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const title = patch.title !== undefined ? patch.title.trim().slice(0, 140) || existing.title : existing.title;
    const author = patch.author !== undefined ? patch.author.trim().slice(0, 120) : existing.author;
    const synopsis = patch.synopsis !== undefined ? patch.synopsis.trim() : existing.synopsis;
    const artStyle = patch.artStyle !== undefined ? patch.artStyle.trim() : existing.artStyle;
    const musicalPalette =
      patch.musicalPalette !== undefined ? patch.musicalPalette.trim() : existing.musicalPalette;
    const category =
      patch.category !== undefined ? normalizeBookCategory(patch.category) : existing.category;
    const readingWpm =
      patch.readingWpm !== undefined ? normalizeReadingWpm(patch.readingWpm) : existing.readingWpm;

    let seriesId = existing.seriesId;
    let seriesPosition = existing.seriesPosition;
    if (patch.seriesId !== undefined) {
      const nextSeriesId = patch.seriesId && patch.seriesId.trim() ? patch.seriesId.trim() : null;
      if (!nextSeriesId) {
        seriesId = null;
        seriesPosition = null;
      } else {
        seriesId = nextSeriesId;
        if (typeof patch.seriesPosition === "number" && Number.isFinite(patch.seriesPosition) && patch.seriesPosition >= 1) {
          seriesPosition = Math.round(patch.seriesPosition);
        } else if (nextSeriesId !== existing.seriesId || !existing.seriesPosition) {
          seriesPosition = this.nextSeriesPosition(nextSeriesId);
        }
      }
    } else if (patch.seriesPosition !== undefined && seriesId) {
      seriesPosition =
        typeof patch.seriesPosition === "number" && Number.isFinite(patch.seriesPosition) && patch.seriesPosition >= 1
          ? Math.round(patch.seriesPosition)
          : existing.seriesPosition ?? this.nextSeriesPosition(seriesId);
    }

    this.db
      .prepare(`
        UPDATE books
        SET title = ?, author = ?, synopsis = ?, art_style = ?, musical_palette = ?,
            category = ?, series_id = ?, series_position = ?, reading_wpm = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        title,
        author,
        synopsis,
        artStyle,
        musicalPalette,
        category,
        seriesId,
        seriesPosition,
        readingWpm,
        now,
        bookId,
      );

    if (seriesId) {
      this.db.prepare(`UPDATE series SET updated_at = ? WHERE id = ?`).run(now, seriesId);
    }
    if (existing.seriesId && existing.seriesId !== seriesId) {
      this.db.prepare(`UPDATE series SET updated_at = ? WHERE id = ?`).run(now, existing.seriesId);
    }

    return this.getBook(bookId);
  }

  resetBookContext(bookId: string): Book | null {
    const existing = this.getBook(bookId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`UPDATE books SET art_style = '', musical_palette = '', updated_at = ? WHERE id = ?`)
        .run(now, bookId);
      this.db.prepare(`DELETE FROM book_characters WHERE book_id = ?`).run(bookId);
      this.db
        .prepare(`UPDATE chapters SET story_summary = '', ending_tone = '', updated_at = ? WHERE book_id = ?`)
        .run(now, bookId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return this.getBook(bookId);
  }

  deleteBook(bookId: string): {
    deleted: boolean;
    audioFilenames: string[];
    imageFilenames: string[];
  } {
    const audioRows = this.db
      .prepare(`
        SELECT sat.audio_filename
        FROM scene_audio_takes sat
        JOIN chapter_scenes cs ON cs.id = sat.chapter_scene_id
        JOIN chapters c ON c.id = cs.chapter_id
        WHERE c.book_id = ?
      `)
      .all(bookId) as unknown as Array<{ audio_filename: string }>;

    const imageRows = this.db
      .prepare(`
        SELECT sit.filename
        FROM scene_image_takes sit
        JOIN chapter_scenes cs ON cs.id = sit.chapter_scene_id
        JOIN chapters c ON c.id = cs.chapter_id
        WHERE c.book_id = ?
      `)
      .all(bookId) as unknown as Array<{ filename: string }>;

    const result = this.db.prepare(`DELETE FROM books WHERE id = ?`).run(bookId);
    return {
      deleted: Number(result.changes) > 0,
      audioFilenames: audioRows.map((r) => r.audio_filename),
      imageFilenames: imageRows.map((r) => r.filename),
    };
  }

  private hydrateChapterScene(row: ChapterSceneRow): ChapterScene {
    const audioTakes = (
      this.db
        .prepare(`SELECT * FROM scene_audio_takes WHERE chapter_scene_id = ? ORDER BY version ASC`)
        .all(row.id) as unknown as AudioTakeRow[]
    ).map(rowToAudioTake);

    const imageTakes = (
      this.db
        .prepare(`SELECT * FROM scene_image_takes WHERE chapter_scene_id = ? ORDER BY version ASC`)
        .all(row.id) as unknown as ImageTakeRow[]
    ).map(rowToImageTake);

    const activeAudio =
      audioTakes.find((t) => t.id === row.active_take_id) ?? audioTakes.at(-1) ?? null;
    const activeImage =
      imageTakes.find((i) => i.id === row.active_image_id) ?? imageTakes.at(-1) ?? null;

    return {
      id: row.id,
      chapterId: row.chapter_id,
      position: Number(row.position),
      title: row.title,
      excerpt: row.excerpt,
      shiftReason: row.shift_reason,
      wordCount: Number(row.word_count),
      targetSeconds: Number(row.target_seconds),
      audioMode: normalizeAudioMode(row.audio_mode),
      audioRationale: row.audio_rationale,
      needsImage: Number(row.needs_image) === 1,
      imageFocus: normalizeImageFocus(row.image_focus),
      imageRationale: row.image_rationale,
      visualCue: row.visual_cue,
      characterNames: parseStringArray(row.character_names_json),
      characterStates: parseCharacterStates(row.character_states_json),
      musicalBrief: parseBrief(row.musical_brief_json),
      audioStatus: row.audio_status as AssetStatus,
      imageStatus: row.image_status as AssetStatus,
      lastError: row.last_error,
      activeTakeId: activeAudio?.id ?? null,
      activeImageId: activeImage?.id ?? null,
      audioTake: activeAudio,
      audioTakes,
      imageTake: activeImage,
      imageTakes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getChapter(chapterId: string): Chapter | null {
    const row = this.db
      .prepare(`
        SELECT c.*, b.title AS book_title, b.art_style, b.musical_palette, b.reading_wpm,
               b.series_id, b.series_position, s.title AS series_title
        FROM chapters c
        JOIN books b ON b.id = c.book_id
        LEFT JOIN series s ON s.id = b.series_id
        WHERE c.id = ?
      `)
      .get(chapterId) as unknown as
      | (ChapterRow & {
          book_title: string;
          art_style: string;
          musical_palette: string;
          reading_wpm: number;
          series_id: string | null;
          series_position: number | null;
          series_title: string | null;
        })
      | undefined;
    if (!row) return null;

    const sceneRows = this.db
      .prepare(`SELECT * FROM chapter_scenes WHERE chapter_id = ? ORDER BY position ASC`)
      .all(chapterId) as unknown as ChapterSceneRow[];

    const costRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(estimated_cost_usd), 0) AS est, COALESCE(SUM(cost_usd), 0) AS real
        FROM cost_events
        WHERE scene_id = ?
      `)
      .get(chapterId) as unknown as { est: number; real: number };

    return {
      id: row.id,
      bookId: row.book_id,
      bookTitle: row.book_title,
      seriesId: row.series_id ?? null,
      seriesTitle: row.series_title ?? null,
      seriesPosition:
        row.series_id && typeof row.series_position === "number" && Number.isFinite(row.series_position)
          ? Math.max(1, Math.round(row.series_position))
          : null,
      artStyle: row.art_style ?? "",
      musicalPalette: row.musical_palette ?? "",
      characters: this.listBookCharacters(row.book_id),
      readingWpm: normalizeReadingWpm(row.reading_wpm),
      position: Number(row.position),
      title: row.title,
      kind: row.kind === "scene" ? "scene" : "chapter",
      rawText: row.raw_text,
      direction: row.direction,
      storySummary: row.story_summary ?? "",
      endingTone: row.ending_tone ?? "",
      status: row.status as ChapterStatus,
      progressLabel: row.progress_label,
      lastError: row.last_error,
      totalEstimatedCostUsd: roundUsd(Number(costRow?.est ?? 0)),
      totalCostUsd: roundUsd(Number(costRow?.real ?? 0)),
      scenes: sceneRows.map((sr) => this.hydrateChapterScene(sr)),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  createChapter(bookId: string, input: CreateChapterInput): Chapter | null {
    const book = this.getBook(bookId);
    if (!book) return null;

    const id = makeId("ch");
    const now = new Date().toISOString();
    const posRow = this.db
      .prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM chapters WHERE book_id = ?`)
      .get(bookId) as unknown as { next_pos: number };
    const position = Number(posRow.next_pos);
    const kind: ChapterKind = input.kind === "scene" ? "scene" : "chapter";
    const title = deriveChapterTitle(input.text, position, input.title);
    const direction = (input.direction ?? "").trim();

    this.db
      .prepare(`
        INSERT INTO chapters (
          id, book_id, position, title, raw_text, kind, direction,
          status, progress_label, last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'idle', '', NULL, ?, ?)
      `)
      .run(id, bookId, position, title, input.text.trim(), kind, direction, now, now);

    this.db.prepare(`UPDATE books SET updated_at = ? WHERE id = ?`).run(now, bookId);
    return this.getChapter(id);
  }

  updateChapter(chapterId: string, patch: UpdateChapterInput): Chapter | null {
    const existing = this.getChapter(chapterId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const title =
      patch.title !== undefined
        ? patch.title.trim().slice(0, 140) || existing.title
        : existing.title;
    const rawText = patch.rawText !== undefined ? patch.rawText.trim() : existing.rawText;
    const direction = patch.direction !== undefined ? patch.direction.trim() : existing.direction;

    this.db
      .prepare(`UPDATE chapters SET title = ?, raw_text = ?, direction = ?, updated_at = ? WHERE id = ?`)
      .run(title, rawText, direction, now, chapterId);
    this.db.prepare(`UPDATE books SET updated_at = ? WHERE id = ?`).run(now, existing.bookId);
    return this.getChapter(chapterId);
  }

  updateChapterNarrativeContext(
    chapterId: string,
    ctx: { storySummary?: string; endingTone?: string },
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE chapters
        SET story_summary = CASE WHEN LENGTH(?) > 0 THEN ? ELSE story_summary END,
            ending_tone = CASE WHEN LENGTH(?) > 0 THEN ? ELSE ending_tone END,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        (ctx.storySummary ?? "").trim(),
        (ctx.storySummary ?? "").trim().slice(0, 1200),
        (ctx.endingTone ?? "").trim(),
        (ctx.endingTone ?? "").trim().slice(0, 400),
        now,
        chapterId,
      );
  }

  deleteChapter(chapterId: string): {
    deleted: boolean;
    audioFilenames: string[];
    imageFilenames: string[];
  } {
    const audioRows = this.db
      .prepare(`
        SELECT sat.audio_filename
        FROM scene_audio_takes sat
        JOIN chapter_scenes cs ON cs.id = sat.chapter_scene_id
        WHERE cs.chapter_id = ?
      `)
      .all(chapterId) as unknown as Array<{ audio_filename: string }>;

    const imageRows = this.db
      .prepare(`
        SELECT sit.filename
        FROM scene_image_takes sit
        JOIN chapter_scenes cs ON cs.id = sit.chapter_scene_id
        WHERE cs.chapter_id = ?
      `)
      .all(chapterId) as unknown as Array<{ filename: string }>;

    const result = this.db.prepare(`DELETE FROM chapters WHERE id = ?`).run(chapterId);
    return {
      deleted: Number(result.changes) > 0,
      audioFilenames: audioRows.map((r) => r.audio_filename),
      imageFilenames: imageRows.map((r) => r.filename),
    };
  }

  tryBeginChapterProduction(chapterId: string): "started" | "not_found" | "conflict" {
    const row = this.db
      .prepare(`SELECT status FROM chapters WHERE id = ?`)
      .get(chapterId) as unknown as { status: string } | undefined;
    if (!row) return "not_found";

    const now = new Date().toISOString();
    const res = this.db
      .prepare(`
        UPDATE chapters
        SET status = 'analyzing',
            progress_label = 'Analyzing scenes and audio plan...',
            last_error = NULL,
            updated_at = ?
        WHERE id = ? AND status NOT IN ('analyzing', 'producing')
      `)
      .run(now, chapterId);
    return Number(res.changes) > 0 ? "started" : "conflict";
  }

  setChapterProgress(
    chapterId: string,
    status: ChapterStatus,
    progressLabel: string,
    lastError: string | null = null,
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE chapters
        SET status = ?, progress_label = ?, last_error = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(status, progressLabel, lastError ? lastError.slice(0, 1000) : null, now, chapterId);
  }

  replaceChapterScenes(
    chapterId: string,
    drafts: ChapterSceneDraftInput[],
  ): {
    chapter: Chapter | null;
    removedAudioFilenames: string[];
    removedImageFilenames: string[];
  } {
    const oldAudio = this.db
      .prepare(`
        SELECT sat.audio_filename
        FROM scene_audio_takes sat
        JOIN chapter_scenes cs ON cs.id = sat.chapter_scene_id
        WHERE cs.chapter_id = ?
      `)
      .all(chapterId) as unknown as Array<{ audio_filename: string }>;

    const oldImages = this.db
      .prepare(`
        SELECT sit.filename
        FROM scene_image_takes sit
        JOIN chapter_scenes cs ON cs.id = sit.chapter_scene_id
        WHERE cs.chapter_id = ?
      `)
      .all(chapterId) as unknown as Array<{ filename: string }>;

    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      this.db.prepare(`DELETE FROM chapter_scenes WHERE chapter_id = ?`).run(chapterId);
      const insert = this.db.prepare(`
        INSERT INTO chapter_scenes (
          id, chapter_id, position, title, excerpt, shift_reason, word_count, target_seconds,
          audio_mode, audio_rationale, needs_image, image_focus, image_rationale, visual_cue,
          character_names_json, character_states_json,
          musical_brief_json, audio_status, image_status, last_error,
          active_take_id, active_image_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
      `);

      for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        const mode = normalizeAudioMode(d.audioMode);
        const audioStatus: AssetStatus = mode === "silence" ? "skipped" : "idle";
        const imageStatus: AssetStatus = d.needsImage ? "idle" : "skipped";
        insert.run(
          makeId("cs"),
          chapterId,
          i + 1,
          d.title.slice(0, 120) || `Scene ${i + 1}`,
          d.excerpt,
          d.shiftReason,
          Math.max(0, Math.round(d.wordCount)),
          Math.max(45, Math.min(300, Math.round(d.targetSeconds))),
          mode,
          d.audioRationale,
          d.needsImage ? 1 : 0,
          normalizeImageFocus(d.imageFocus),
          d.imageRationale,
          d.visualCue,
          JSON.stringify(d.characterNames ?? []),
          JSON.stringify(d.characterStates ?? []),
          d.musicalBrief ? JSON.stringify(d.musicalBrief) : null,
          audioStatus,
          imageStatus,
          now,
          now,
        );
      }
      this.db.prepare(`UPDATE chapters SET updated_at = ? WHERE id = ?`).run(now, chapterId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return {
      chapter: this.getChapter(chapterId),
      removedAudioFilenames: oldAudio.map((r) => r.audio_filename),
      removedImageFilenames: oldImages.map((r) => r.filename),
    };
  }

  appendChapterScene(chapterId: string, draft: ChapterSceneDraftInput): ChapterScene | null {
    const chapter = this.getChapter(chapterId);
    if (!chapter) return null;
    const now = new Date().toISOString();
    const posRow = this.db
      .prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM chapter_scenes WHERE chapter_id = ?`)
      .get(chapterId) as unknown as { next_pos: number };
    const id = makeId("cs");
    const mode = normalizeAudioMode(draft.audioMode);

    this.db
      .prepare(`
        INSERT INTO chapter_scenes (
          id, chapter_id, position, title, excerpt, shift_reason, word_count, target_seconds,
          audio_mode, audio_rationale, needs_image, image_focus, image_rationale, visual_cue,
          character_names_json, character_states_json,
          musical_brief_json, audio_status, image_status, last_error,
          active_take_id, active_image_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
      `)
      .run(
        id,
        chapterId,
        Number(posRow.next_pos),
        draft.title.slice(0, 120) || `Scene ${posRow.next_pos}`,
        draft.excerpt,
        draft.shiftReason,
        Math.max(0, Math.round(draft.wordCount)),
        Math.max(45, Math.min(300, Math.round(draft.targetSeconds))),
        mode,
        draft.audioRationale,
        draft.needsImage ? 1 : 0,
        normalizeImageFocus(draft.imageFocus),
        draft.imageRationale,
        draft.visualCue,
        JSON.stringify(draft.characterNames ?? []),
        JSON.stringify(draft.characterStates ?? []),
        draft.musicalBrief ? JSON.stringify(draft.musicalBrief) : null,
        mode === "silence" ? "skipped" : "idle",
        draft.needsImage ? "idle" : "skipped",
        now,
        now,
      );

    // Keep raw_text in sync when appending scenes
    const nextRaw = chapter.rawText
      ? `${chapter.rawText}\n\n* * *\n\n${draft.excerpt}`
      : draft.excerpt;
    this.db
      .prepare(`UPDATE chapters SET raw_text = ?, updated_at = ? WHERE id = ?`)
      .run(nextRaw, now, chapterId);

    return this.getChapterScene(id);
  }

  getChapterScene(sceneId: string): ChapterScene | null {
    const row = this.db
      .prepare(`SELECT * FROM chapter_scenes WHERE id = ?`)
      .get(sceneId) as unknown as ChapterSceneRow | undefined;
    return row ? this.hydrateChapterScene(row) : null;
  }

  updateChapterScene(sceneId: string, patch: UpdateChapterSceneInput): ChapterScene | null {
    const existing = this.getChapterScene(sceneId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const title = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const excerpt = patch.excerpt !== undefined ? patch.excerpt.trim() : existing.excerpt;
    const audioMode =
      patch.audioMode !== undefined ? normalizeAudioMode(patch.audioMode) : existing.audioMode;
    const audioRationale =
      patch.audioRationale !== undefined ? patch.audioRationale : existing.audioRationale;
    const needsImage = patch.needsImage !== undefined ? patch.needsImage : existing.needsImage;
    const imageRationale =
      patch.imageRationale !== undefined ? patch.imageRationale : existing.imageRationale;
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

    const audioStatus: AssetStatus =
      audioMode === "silence"
        ? "skipped"
        : existing.audioTake
          ? "ready"
          : existing.audioStatus === "skipped"
            ? "idle"
            : existing.audioStatus;
    const imageStatus: AssetStatus = !needsImage
      ? "skipped"
      : existing.imageTake
        ? "ready"
        : existing.imageStatus === "skipped"
          ? "idle"
          : existing.imageStatus;

    this.db
      .prepare(`
        UPDATE chapter_scenes
        SET title = ?, excerpt = ?, word_count = ?, audio_mode = ?, audio_rationale = ?,
            needs_image = ?, image_rationale = ?, visual_cue = ?, musical_brief_json = ?,
            audio_status = ?, image_status = ?, active_take_id = ?, active_image_id = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        title,
        excerpt,
        countWords(excerpt),
        audioMode,
        audioRationale,
        needsImage ? 1 : 0,
        imageRationale,
        visualCue,
        briefJson,
        audioStatus,
        imageStatus,
        activeTakeId,
        activeImageId,
        now,
        sceneId,
      );

    return this.getChapterScene(sceneId);
  }

  setChapterSceneAssetStatus(
    sceneId: string,
    asset: "audio" | "image",
    status: AssetStatus,
    error: string | null = null,
  ): void {
    const now = new Date().toISOString();
    const col = asset === "audio" ? "audio_status" : "image_status";
    this.db
      .prepare(`UPDATE chapter_scenes SET ${col} = ?, last_error = COALESCE(?, last_error), updated_at = ? WHERE id = ?`)
      .run(status, error ? error.slice(0, 1000) : null, now, sceneId);
  }

  allocateAudioTakeId(): string {
    return makeId("cat");
  }

  allocateImageTakeId(): string {
    return makeId("cit");
  }

  addChapterSceneAudioTake(
    sceneId: string,
    input: {
      takeId?: string;
      interactionId: string;
      prompt: string;
      songPlan: string;
      audioFilename: string;
      mimeType: string;
      byteSize: number;
      durationSeconds?: number | null;
      estimatedCostUsd: number;
      costUsd: number;
    },
  ): ChapterAudioTake | null {
    const exists = this.db
      .prepare(`SELECT id FROM chapter_scenes WHERE id = ?`)
      .get(sceneId) as unknown as { id: string } | undefined;
    if (!exists) return null;

    const id = input.takeId ?? makeId("cat");
    const now = new Date().toISOString();
    const verRow = this.db
      .prepare(`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM scene_audio_takes WHERE chapter_scene_id = ?`)
      .get(sceneId) as unknown as { v: number };

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`
          INSERT INTO scene_audio_takes (
            id, chapter_scene_id, version, interaction_id, prompt, song_plan,
            audio_filename, mime_type, byte_size, duration_seconds,
            estimated_cost_usd, cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          id,
          sceneId,
          Number(verRow.v),
          input.interactionId,
          input.prompt,
          input.songPlan,
          input.audioFilename,
          input.mimeType || "audio/mpeg",
          Math.max(0, Math.round(input.byteSize)),
          input.durationSeconds ?? null,
          roundUsd(input.estimatedCostUsd),
          roundUsd(input.costUsd),
          now,
        );
      this.db
        .prepare(`
          UPDATE chapter_scenes
          SET active_take_id = ?, audio_status = 'ready', last_error = NULL, updated_at = ?
          WHERE id = ?
        `)
        .run(id, now, sceneId);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return this.getAudioTake(id);
  }

  addChapterSceneImageTake(
    sceneId: string,
    input: {
      imageId?: string;
      interactionId?: string | null;
      prompt: string;
      filename: string;
      mimeType: string;
      byteSize: number;
      estimatedCostUsd: number;
      costUsd: number;
    },
  ): ChapterImageTake | null {
    const exists = this.db
      .prepare(`SELECT id FROM chapter_scenes WHERE id = ?`)
      .get(sceneId) as unknown as { id: string } | undefined;
    if (!exists) return null;

    const id = input.imageId ?? makeId("cit");
    const now = new Date().toISOString();
    const verRow = this.db
      .prepare(`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM scene_image_takes WHERE chapter_scene_id = ?`)
      .get(sceneId) as unknown as { v: number };

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`
          INSERT INTO scene_image_takes (
            id, chapter_scene_id, version, interaction_id, prompt,
            filename, mime_type, byte_size, estimated_cost_usd, cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          id,
          sceneId,
          Number(verRow.v),
          input.interactionId ?? null,
          input.prompt,
          input.filename,
          input.mimeType || "image/png",
          Math.max(0, Math.round(input.byteSize)),
          roundUsd(input.estimatedCostUsd),
          roundUsd(input.costUsd),
          now,
        );
      this.db
        .prepare(`
          UPDATE chapter_scenes
          SET active_image_id = ?, image_status = 'ready', updated_at = ?
          WHERE id = ?
        `)
        .run(id, now, sceneId);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return this.getImageTake(id);
  }

  getAudioTake(takeId: string): ChapterAudioTake | null {
    const row = this.db
      .prepare(`SELECT * FROM scene_audio_takes WHERE id = ?`)
      .get(takeId) as unknown as AudioTakeRow | undefined;
    return row ? rowToAudioTake(row) : null;
  }

  getImageTake(imageId: string): ChapterImageTake | null {
    const row = this.db
      .prepare(`SELECT * FROM scene_image_takes WHERE id = ?`)
      .get(imageId) as unknown as ImageTakeRow | undefined;
    return row ? rowToImageTake(row) : null;
  }
}
