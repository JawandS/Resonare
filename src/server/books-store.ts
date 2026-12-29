import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_READING_WPM,
  countWords,
  normalizeReadingWpm,
  type AssetStatus,
  type AudioMode,
  type Book,
  type BookCategory,
  type BookCharacter,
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
} from "../shared/types.ts";
import { normalizeAudioMode } from "./db.ts";
import { roundUsd } from "./pricing.ts";

interface BookRow {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  art_style: string;
  musical_palette: string;
  category: string;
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

export interface CreateBookInput {
  title: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
  readingWpm?: number;
}

export interface UpdateBookInput {
  title?: string;
  author?: string;
  synopsis?: string;
  artStyle?: string;
  musicalPalette?: string;
  category?: BookCategory;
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

export class BooksStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS books (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        synopsis TEXT NOT NULL DEFAULT '',
        art_style TEXT NOT NULL DEFAULT '',
        musical_palette TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'promoted' CHECK (category IN ('promoted', 'test')),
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

      CREATE INDEX IF NOT EXISTS idx_chapters_book_id ON chapters(book_id, position);
      CREATE INDEX IF NOT EXISTS idx_book_characters_book_id ON book_characters(book_id, name);
      CREATE INDEX IF NOT EXISTS idx_book_character_states_char ON book_character_states(character_id, chapter_position, scene_position);
      CREATE INDEX IF NOT EXISTS idx_chapter_scenes_chapter_id ON chapter_scenes(chapter_id, position);
      CREATE INDEX IF NOT EXISTS idx_scene_audio_takes_scene ON scene_audio_takes(chapter_scene_id, version);
      CREATE INDEX IF NOT EXISTS idx_scene_image_takes_scene ON scene_image_takes(chapter_scene_id, version);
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

  listBooks(): BookSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM books ORDER BY updated_at DESC`)
      .all() as unknown as BookRow[];

    return rows.map((row) => {
      const chapters = this.getChapterSummariesForBook(row.id);
      const characters = this.listBookCharacters(row.id);
      const totalCostUsd = roundUsd(chapters.reduce((sum, ch) => sum + ch.totalCostUsd, 0));
      return {
        id: row.id,
        title: row.title,
        author: row.author,
        synopsis: row.synopsis,
        artStyle: row.art_style ?? "",
        musicalPalette: row.musical_palette ?? "",
        category: normalizeBookCategory(row.category),
        readingWpm: normalizeReadingWpm(row.reading_wpm),
        chapterCount: chapters.length,
        characterCount: characters.length,
        totalCostUsd,
        updatedAt: row.updated_at,
        chapters,
      };
    });
  }

  getBook(bookId: string): Book | null {
    const row = this.db
      .prepare(`SELECT * FROM books WHERE id = ?`)
      .get(bookId) as unknown as BookRow | undefined;
    if (!row) return null;
    const chapters = this.getChapterSummariesForBook(row.id);
    const characters = this.listBookCharacters(row.id);
    const totalCostUsd = roundUsd(chapters.reduce((sum, ch) => sum + ch.totalCostUsd, 0));
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      synopsis: row.synopsis,
      artStyle: row.art_style ?? "",
      musicalPalette: row.musical_palette ?? "",
      category: normalizeBookCategory(row.category),
      readingWpm: normalizeReadingWpm(row.reading_wpm),
      totalCostUsd,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      characters,
      chapters,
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
    return { book, chapters };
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

    this.db
      .prepare(`
        INSERT INTO books (id, title, author, synopsis, art_style, musical_palette, category, reading_wpm, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(id, title, author, synopsis, artStyle, musicalPalette, category, readingWpm, now, now);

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

    this.db
      .prepare(`
        UPDATE books
        SET title = ?, author = ?, synopsis = ?, art_style = ?, musical_palette = ?, category = ?, reading_wpm = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(title, author, synopsis, artStyle, musicalPalette, category, readingWpm, now, bookId);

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
        SELECT c.*, b.title AS book_title, b.art_style, b.musical_palette, b.reading_wpm
        FROM chapters c
        JOIN books b ON b.id = c.book_id
        WHERE c.id = ?
      `)
      .get(chapterId) as unknown as
      | (ChapterRow & {
          book_title: string;
          art_style: string;
          musical_palette: string;
          reading_wpm: number;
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
