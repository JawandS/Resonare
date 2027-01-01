import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  computeAdaptiveCrossfadeMs,
  computeLiveWpm,
  formatDuration,
  formatUsd,
  normalizeCommentColor,
  type Book,
  type BookComment,
  type BookReadBundle,
  type Chapter,
  type ChapterScene,
  type ReadingSample,
  type SeriesSummary,
} from "../shared/types";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  stripInlineMarkdown,
  type InlineStyle,
  type MarkdownBlock,
} from "../shared/markdown";
import { api } from "./api";
import { CrossfadeAudioEngine, type CrossfadeState } from "./crossfade";

interface ChapterReaderProps {
  book: Book;
  chapters: Chapter[];
  comments?: BookComment[];
  series?: BookReadBundle["series"];
  allSeries?: SeriesSummary[];
  focusChapterId: string | null;
  focusRequestSeq: number;
  debugMode: boolean;
  focusMode?: boolean;
  commentsOpen?: boolean;
  onCommentsOpenChange?: (open: boolean) => void;
  onExitFocusMode?: () => void;
  canEdit: boolean;
  onControlsVisibleChange?: (visible: boolean) => void;
  onActiveChapterChange?: (chapterId: string) => void;
  onSelectBook?: (bookId: string) => void;
  onAssignBookSeries?: (
    bookId: string,
    seriesId: string | null,
    seriesPosition?: number | null,
  ) => Promise<void>;
  onResetSeriesContext?: (seriesId: string, includeBooks: boolean) => Promise<void>;
  onCreateComment?: (payload: {
    chapterId: string;
    sceneId?: string | null;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
    quote: string;
    body: string;
    authorName?: string;
  }) => Promise<BookComment>;
  onUpdateComment?: (commentId: string, body: string) => Promise<void>;
  onToggleCommentResolved?: (comment: BookComment) => Promise<void>;
  onDeleteComment?: (commentId: string) => Promise<void>;
  onReplyToComment?: (commentId: string, body: string) => Promise<BookComment>;
  onDeleteCommentReply?: (commentId: string, replyId: string) => Promise<void>;
  onSaveWpm: (wpm: number) => Promise<void>;
  onOpenAddScene: (chapterId: string) => void;
  onDeleteChapter: (chapter: Chapter) => void;
  onRetryProduction: (chapterId: string) => void;
  onResetBookContext: (reproduce: boolean) => Promise<void>;
  onCopyChapterLink?: (chapter: Chapter) => Promise<boolean>;
  icons: {
    play: ReactNode;
    pause: ReactNode;
    trash: ReactNode;
    plus: ReactNode;
    info: ReactNode;
    close: ReactNode;
    focusExit?: ReactNode;
    link?: ReactNode;
    check?: ReactNode;
  };
}

interface FlattenedScene {
  chapter: Chapter;
  scene: ChapterScene;
  globalIndex: number;
}

interface SavedReadingPosition {
  bookId: string;
  chapterId: string;
  sceneId: string;
  scrollY: number;
  updatedAt: number;
}

function posStorageKey(bookId: string): string {
  return `resonare-reading-pos:${bookId}`;
}

function loadSavedPosition(bookId: string): SavedReadingPosition | null {
  try {
    const raw = localStorage.getItem(posStorageKey(bookId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedReadingPosition>;
    if (parsed.bookId !== bookId || !parsed.sceneId) return null;
    return {
      bookId,
      chapterId: String(parsed.chapterId ?? ""),
      sceneId: String(parsed.sceneId),
      scrollY:
        typeof parsed.scrollY === "number" && Number.isFinite(parsed.scrollY) ? parsed.scrollY : 0,
      updatedAt: Number(parsed.updatedAt ?? 0),
    };
  } catch {
    return null;
  }
}

function saveReadingPosition(pos: SavedReadingPosition): void {
  try {
    localStorage.setItem(posStorageKey(pos.bookId), JSON.stringify(pos));
  } catch {
    // Ignore storage quota / private mode
  }
}

type InspectorTab = "series" | "book" | "chapter" | "scene";
type PromptTab = "music" | "image";

function IconCopy() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="7" y="7" width="9" height="9" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13 7V4H4v9h3" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function IconCheckSmall() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4.5 10.5 8.2 14.2 15.8 6.2" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconComment() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.5 4.5h13v9.5H8l-3.5 3v-3h-1v-9.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconEdit() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M13.8 3.6 16.4 6.2 7.2 15.4 3.8 16.2 4.6 12.8 13.8 3.6Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconChevronLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M12.5 5 7.5 10l5 5" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M7.5 5 12.5 10l-5 5" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function isImeConfirmingEnter(ev: ReactKeyboardEvent): boolean {
  const native = ev.nativeEvent as KeyboardEvent & { keyCode?: number };
  return Boolean(native.isComposing || native.keyCode === 229);
}

interface PendingTextSelection {
  chapterId: string;
  sceneId: string | null;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  quote: string;
  anchorTop: number;
  anchorLeft: number;
  anchorCentered: boolean;
  paraOffsetY: number;
}

type CommentFilter = "open" | "resolved";
type MobileSheetMode = "single" | "list";

function formatCommentTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function resolveCommentSpan(
  paragraphPlainText: string,
  comment: BookComment,
): { start: number; end: number } | null {
  const normalizedQuote = comment.quote ? stripInlineMarkdown(comment.quote) : "";
  if (
    comment.endOffset > comment.startOffset &&
    comment.endOffset <= paragraphPlainText.length &&
    paragraphPlainText.slice(comment.startOffset, comment.endOffset) === normalizedQuote
  ) {
    return { start: comment.startOffset, end: comment.endOffset };
  }
  if (!normalizedQuote) return null;
  const idx = paragraphPlainText.indexOf(normalizedQuote);
  if (idx >= 0) {
    return { start: idx, end: idx + normalizedQuote.length };
  }
  return null;
}

function resolveCommentCssColor(color: string | null | undefined): string | undefined {
  const normalized = normalizeCommentColor(color);
  if (!normalized) return undefined;
  if (normalized.startsWith("#")) return normalized;
  switch (normalized) {
    case "amber":
    case "yellow":
      return "var(--rs-hl-amber)";
    case "coral":
    case "red":
      return "var(--rs-hl-red)";
    case "blue":
    case "cobalt":
      return "var(--rs-hl-blue)";
    case "violet":
    case "purple":
      return "var(--rs-hl-violet)";
    case "teal":
    case "cyan":
      return "var(--rs-hl-teal)";
    case "rose":
    case "pink":
      return "var(--rs-hl-rose)";
    case "mint":
    case "green":
    default:
      return "var(--rs-accent)";
  }
}

function wrapInlineStyle(content: string, style: InlineStyle | undefined, key: string): ReactNode {
  if (!style || (!style.bold && !style.italic && !style.strike && !style.code)) {
    return content;
  }
  let node: ReactNode = content;
  if (style.code) node = <code key={`${key}-c`} className="prose-inline-code">{node}</code>;
  if (style.strike) node = <del key={`${key}-s`}>{node}</del>;
  if (style.italic) node = <em key={`${key}-i`}>{node}</em>;
  if (style.bold) node = <strong key={`${key}-b`}>{node}</strong>;
  return node;
}

function renderFormattedTextSlice(
  plainText: string,
  runs: Array<{ start: number; end: number } & InlineStyle>,
  sliceStart: number,
  sliceEnd: number,
  keyPrefix: string,
): ReactNode {
  const parts: ReactNode[] = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    const start = Math.max(sliceStart, r.start);
    const end = Math.min(sliceEnd, r.end);
    if (end <= start) continue;
    parts.push(wrapInlineStyle(plainText.slice(start, end), r, `${keyPrefix}-${i}-${start}`));
  }
  if (parts.length === 0) return plainText.slice(sliceStart, sliceEnd);
  return parts.length === 1 ? parts[0] : parts;
}

function renderParagraphWithComments(
  text: string,
  paraComments: BookComment[],
  activeCommentId: string | null,
  onSelectComment: (comment: BookComment) => void,
  draftRange?: { start: number; end: number } | null,
): ReactNode {
  const { plainText, runs } = parseInlineMarkdown(text);

  const spans: Array<{ start: number; end: number; comment: BookComment | null }> = paraComments
    .map((comment) => {
      const range = resolveCommentSpan(plainText, comment);
      return range ? { ...range, comment } : null;
    })
    .filter((item): item is { start: number; end: number; comment: BookComment } => item !== null);

  if (draftRange && draftRange.end > draftRange.start) {
    spans.push({
      start: Math.max(0, Math.min(plainText.length, draftRange.start)),
      end: Math.max(0, Math.min(plainText.length, draftRange.end)),
      comment: null,
    });
  }

  if (spans.length === 0) {
    return renderFormattedTextSlice(plainText, runs, 0, plainText.length, "md");
  }

  const boundarySet = new Set<number>([0, plainText.length]);
  for (const s of spans) {
    boundarySet.add(Math.max(0, Math.min(plainText.length, s.start)));
    boundarySet.add(Math.max(0, Math.min(plainText.length, s.end)));
  }
  const boundaries = [...boundarySet].sort((a, b) => a - b);

  const nodes: ReactNode[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end <= start) continue;

    const covering = spans.filter((s) => s.start <= start && s.end >= end);
    if (covering.length === 0) {
      nodes.push(renderFormattedTextSlice(plainText, runs, start, end, `plain-${start}`));
      continue;
    }

    // Active draft highlight wins while typing; otherwise active comment, then shortest span
    covering.sort((a, b) => {
      const aDraft = a.comment === null ? 0 : 1;
      const bDraft = b.comment === null ? 0 : 1;
      if (aDraft !== bDraft) return aDraft - bDraft;
      const aActive = a.comment?.id === activeCommentId ? 0 : 1;
      const bActive = b.comment?.id === activeCommentId ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return (a.end - a.start) - (b.end - b.start);
    });

    const primary = covering[0];
    if (primary.comment === null) {
      nodes.push(
        <mark key={`draft-${start}`} className="debug-highlight debug-highlight-draft">
          {renderFormattedTextSlice(plainText, runs, start, end, `draft-${start}`)}
        </mark>,
      );
      continue;
    }

    const primaryComment = primary.comment;
    const isActive = covering.some((c) => c.comment?.id === activeCommentId);
    const cssColor = resolveCommentCssColor(primaryComment.color);
    nodes.push(
      <mark
        key={`${primaryComment.id}-${start}`}
        className={`debug-highlight${isActive ? " debug-highlight-active" : ""}`}
        style={cssColor ? ({ "--comment-color": cssColor } as CSSProperties) : undefined}
        data-comment-id={primaryComment.id}
        role="button"
        tabIndex={0}
        title={primaryComment.body}
        onClick={(ev) => {
          ev.stopPropagation();
          onSelectComment(primaryComment);
        }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            onSelectComment(primaryComment);
          }
        }}
      >
        {renderFormattedTextSlice(plainText, runs, start, end, `${primaryComment.id}-${start}`)}
      </mark>,
    );
  }
  return nodes;
}

function renderMarkdownBlockElement(
  block: MarkdownBlock,
  key: string,
  chapterId: string,
  sceneId: string | null,
  paraComments: BookComment[],
  activeCommentId: string | null,
  onSelectComment: (comment: BookComment) => void,
  draftRange?: { start: number; end: number } | null,
): ReactNode {
  if (block.type === "hr") {
    return (
      <div key={key} className="scene-break-rule" aria-hidden="true">
        <span>* * *</span>
      </div>
    );
  }
  if (block.type === "heading") {
    const HeadingTag = (`h${Math.min(6, Math.max(2, block.level + 1))}` as "h2" | "h3" | "h4" | "h5" | "h6");
    return (
      <HeadingTag
        key={key}
        className="prose-subheading"
        data-chapter-id={chapterId}
        data-scene-id={sceneId ?? ""}
        data-para-idx={block.paraIdx}
      >
        {renderParagraphWithComments(block.text, paraComments, activeCommentId, onSelectComment, draftRange)}
      </HeadingTag>
    );
  }
  if (block.type === "blockquote") {
    return (
      <blockquote
        key={key}
        className="prose-blockquote"
        data-chapter-id={chapterId}
        data-scene-id={sceneId ?? ""}
        data-para-idx={block.paraIdx}
      >
        {renderParagraphWithComments(block.text, paraComments, activeCommentId, onSelectComment, draftRange)}
      </blockquote>
    );
  }
  if (block.type === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag
        key={key}
        className="prose-list"
        data-chapter-id={chapterId}
        data-scene-id={sceneId ?? ""}
        data-para-idx={block.paraIdx}
      >
        {block.items.map((item, i) => (
          <li key={i}>{renderParagraphWithComments(item, [], null, onSelectComment, null)}</li>
        ))}
      </ListTag>
    );
  }
  return (
    <p
      key={key}
      data-chapter-id={chapterId}
      data-scene-id={sceneId ?? ""}
      data-para-idx={block.paraIdx}
    >
      {renderParagraphWithComments(block.text, paraComments, activeCommentId, onSelectComment, draftRange)}
    </p>
  );
}

async function copyPromptText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function formatSongPlanLines(plan: string): string[] {
  return plan
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const stripped = line.replace(/^>\s?/, "");
      return !/^(is_full_song|is_instrumental|mosic|duration_secs|bpm)\s*:/i.test(stripped);
    })
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/^>\s?/, "").replace(/\*\*/g, ""));
}

function audioModeBadge(mode: ChapterScene["audioMode"]): string {
  if (mode === "ambience") return "Ambience";
  if (mode === "silence") return "Silence";
  return "Score";
}

export function ChapterReader({
  book,
  chapters,
  comments = [],
  series = null,
  allSeries = [],
  focusChapterId,
  focusRequestSeq,
  debugMode,
  focusMode = false,
  commentsOpen: controlledCommentsOpen,
  onCommentsOpenChange,
  onExitFocusMode,
  canEdit,
  onControlsVisibleChange,
  onActiveChapterChange,
  onSelectBook,
  onAssignBookSeries,
  onResetSeriesContext,
  onCreateComment,
  onUpdateComment,
  onToggleCommentResolved,
  onDeleteComment,
  onReplyToComment,
  onDeleteCommentReply,
  onSaveWpm,
  onOpenAddScene,
  onDeleteChapter,
  onRetryProduction,
  onResetBookContext,
  onCopyChapterLink,
  icons,
}: ChapterReaderProps) {
  const [copiedChapterId, setCopiedChapterId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyChapterLink = async (ch: Chapter) => {
    let ok = false;
    if (onCopyChapterLink) {
      ok = await onCopyChapterLink(ch);
    } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      const url = `${window.location.origin}/?book=${encodeURIComponent(book.id)}&chapter=${encodeURIComponent(ch.id)}`;
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedChapterId(ch.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedChapterId((curr) => (curr === ch.id ? null : curr));
      }, 2000);
    }
  };
  const flatScenes = useMemo<FlattenedScene[]>(() => {
    const list: FlattenedScene[] = [];
    for (const ch of chapters) {
      for (const sc of ch.scenes) {
        list.push({ chapter: ch, scene: sc, globalIndex: list.length });
      }
    }
    return list;
  }, [chapters]);

  const [readingMode, setReadingMode] = useState(false);
  const [audioState, setAudioState] = useState<CrossfadeState>("idle");
  const [controlsVisible, setControlsVisible] = useState(true);
  const [visibleChapterId, setVisibleChapterId] = useState<string | null>(
    () => chapters[0]?.id ?? null,
  );
  const [chapterOverlayVisible, setChapterOverlayVisible] = useState(false);
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const [scrubChapterIdx, setScrubChapterIdx] = useState<number | null>(null);
  const [chapterMenuFallbackPos, setChapterMenuFallbackPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const chapterJumpMenuId = useId();
  const chapterJumpTriggerRef = useRef<HTMLButtonElement | null>(null);
  const chapterJumpPopoverRef = useRef<HTMLDivElement | null>(null);
  const chapterMenuOpenRef = useRef<boolean>(false);
  const isScrubbingChapterRef = useRef<boolean>(false);
  const chapterSwipeRef = useRef<{
    pointerId: number;
    startX: number;
    startIdx: number;
    lastIdx: number;
    didSwipe: boolean;
  } | null>(null);
  const suppressNextChapterClickRef = useRef<boolean>(false);
  const suppressChapterOverlayUntilRef = useRef<number>(0);
  chapterMenuOpenRef.current = chapterMenuOpen;
  const [activeSceneId, setActiveSceneId] = useState<string | null>(() => {
    const saved = loadSavedPosition(book.id);
    if (saved && flatScenes.some((f) => f.scene.id === saved.sceneId)) {
      return saved.sceneId;
    }
    return flatScenes[0]?.scene.id ?? null;
  });
  const [samples, setSamples] = useState<ReadingSample[]>([]);
  const [savingWpm, setSavingWpm] = useState(false);
  const [savedWpm, setSavedWpm] = useState<number | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("book");
  const [inspectorChapterId, setInspectorChapterId] = useState<string>("");
  const [inspectorSceneId, setInspectorSceneId] = useState<string>("");
  const [promptTarget, setPromptTarget] = useState<{
    chapterId: string;
    sceneId: string;
    tab: PromptTab;
    audioTakeId: string | null;
    imageTakeId: string | null;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingTextSelection | null>(null);
  const [draftSelection, setDraftSelection] = useState<PendingTextSelection | null>(null);
  const [commentBody, setCommentBody] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [submittingReplyId, setSubmittingReplyId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState("");
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [commentFilter, setCommentFilter] = useState<CommentFilter>("open");
  const [mobileSheetMode, setMobileSheetMode] = useState<MobileSheetMode>("list");
  const [keyboardInsetPx, setKeyboardInsetPx] = useState<number>(0);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [uncontrolledCommentsRailOpen, setUncontrolledCommentsRailOpen] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true,
  );
  const [anchoredPositions, setAnchoredPositions] = useState<Record<string, number>>({});
  const [railMinHeight, setRailMinHeight] = useState<number>(0);
  const commentsRailOpen = controlledCommentsOpen ?? uncontrolledCommentsRailOpen;
  const setCommentsRailOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(commentsRailOpen) : next;
    if (onCommentsOpenChange) {
      onCommentsOpenChange(resolved);
    } else {
      setUncontrolledCommentsRailOpen(resolved);
    }
  };

  const engineRef = useRef<CrossfadeAudioEngine | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const readingColumnRef = useRef<HTMLElement | null>(null);
  const commentsRailRef = useRef<HTMLElement | null>(null);
  const composerCardRef = useRef<HTMLFormElement | null>(null);
  const infoDialogRef = useRef<HTMLDialogElement | null>(null);
  const promptDialogRef = useRef<HTMLDialogElement | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);
  const commentCardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const sceneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const chapterRefs = useRef<Map<string, HTMLElement>>(new Map());

  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  const activeAudioUrlRef = useRef<string | null>(null);
  const flatScenesRef = useRef(flatScenes);
  const prevSceneWordCountRef = useRef<number | null>(null);
  const readingModeRef = useRef<boolean>(readingMode);
  const userPausedRef = useRef<boolean>(false);
  const pausedSnapshotRef = useRef<{
    sceneId: string | null;
    audioUrl: string | null;
    scrollY: number;
    offsetSec: number;
  } | null>(null);
  const pausePlaybackRef = useRef<() => void>(() => {});
  const startOrResumeFromPageRef = useRef<() => Promise<boolean>>(async () => false);
  const lastReportedChapterRef = useRef<string | null>(null);
  const lastScrolledSeqRef = useRef<number>(0);
  const restoredBookRef = useRef<string | null>(null);
  const sceneEnterTimeRef = useRef<number>(Date.now());
  const sceneDebounceRef = useRef<number | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const scrollAnchorYRef = useRef<number>(0);
  const latestPendingSelectionRef = useRef<PendingTextSelection | null>(null);

  activeSceneIdRef.current = activeSceneId;
  readingModeRef.current = readingMode;
  flatScenesRef.current = flatScenes;

  const activeEntry = useMemo(
    () => flatScenes.find((f) => f.scene.id === activeSceneId) ?? flatScenes[0] ?? null,
    [flatScenes, activeSceneId],
  );
  const activeScene = activeEntry?.scene ?? null;
  const activeChapter = useMemo(
    () =>
      chapters.find((c) => c.id === visibleChapterId) ??
      activeEntry?.chapter ??
      chapters[0] ??
      null,
    [chapters, visibleChapterId, activeEntry],
  );

  const activeAudioUrl = useMemo(() => {
    if (!activeScene || activeScene.audioMode === "silence" || !activeScene.audioTake) {
      return null;
    }
    return api.chapterSceneAudioUrl(activeScene.id, activeScene.audioTake.id);
  }, [activeScene]);

  const hasAnyAudio = useMemo(
    () => flatScenes.some((f) => f.scene.audioMode !== "silence" && Boolean(f.scene.audioTake)),
    [flatScenes],
  );

  activeAudioUrlRef.current = activeAudioUrl;

  const commentsEnabled = debugMode || focusMode;
  const showDebugChrome = debugMode && !focusMode;

  // Close director notes & prompt modals when leaving debug chrome; clear comments when comments disabled
  useEffect(() => {
    if (!showDebugChrome) {
      if (infoDialogRef.current?.open) infoDialogRef.current.close();
      if (promptDialogRef.current?.open) promptDialogRef.current.close();
    }
  }, [showDebugChrome]);

  useEffect(() => {
    if (!commentsEnabled) {
      setPendingSelection(null);
      latestPendingSelectionRef.current = null;
      setDraftSelection(null);
      setEditingCommentId(null);
      setActiveCommentId(null);
      setCommentsRailOpen(false);
    }
  }, [commentsEnabled]);

  // Keep mobile bottom sheet and selection bar lifted above the Android virtual keyboard
  useEffect(() => {
    if (isDesktopViewport || (!commentsRailOpen && !draftSelection && !pendingSelection)) {
      setKeyboardInsetPx(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewport = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardInsetPx(inset > 40 ? inset : 0);
    };
    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
    return () => {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
    };
  }, [isDesktopViewport, commentsRailOpen, draftSelection, pendingSelection]);

  // Track desktop (>= 1024px) breakpoint for spatial Google Docs margin anchoring
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktopViewport(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Auto-focus desktop right-margin comment composer whenever a draft opens
  useEffect(() => {
    if (draftSelection && isDesktopViewport) {
      window.requestAnimationFrame(() => {
        commentInputRef.current?.focus({ preventScroll: true });
      });
    }
  }, [draftSelection, isDesktopViewport]);

  // Listen to prose text selection in Debug Mode or Focused Reading Mode to allow commenting
  useEffect(() => {
    if (!commentsEnabled || !onCreateComment) {
      setPendingSelection(null);
      latestPendingSelectionRef.current = null;
      return;
    }

    let timer: number | null = null;
    let pointerActive = false;

    const findAnchorParagraph = (range: Range): HTMLParagraphElement | null => {
      const startEl =
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement;
      const startPara = startEl?.closest<HTMLParagraphElement>("p[data-para-idx]");
      if (startPara && startPara.closest(".chapter-prose")) return startPara;

      const endEl =
        range.endContainer instanceof Element
          ? range.endContainer
          : range.endContainer.parentElement;
      const endPara = endEl?.closest<HTMLParagraphElement>("p[data-para-idx]");
      if (endPara && endPara.closest(".chapter-prose")) return endPara;

      const commonEl =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement;
      const proseRoot =
        commonEl?.closest(".chapter-prose") ?? commonEl?.querySelector(".chapter-prose");
      if (!proseRoot) return null;
      const paragraphs = proseRoot.querySelectorAll<HTMLParagraphElement>("p[data-para-idx]");
      for (const p of paragraphs) {
        try {
          if (range.intersectsNode(p)) return p;
        } catch {
          // Continue checking sibling paragraphs
        }
      }
      return null;
    };

    const captureSelection = () => {
      if (document.querySelector("dialog[open]")) return;
      const sel = window.getSelection?.();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPendingSelection((prev) => (prev === null ? prev : null));
        return;
      }
      const rawSelected = sel.toString();
      if (!rawSelected.trim()) {
        setPendingSelection((prev) => (prev === null ? prev : null));
        return;
      }

      const range = sel.getRangeAt(0);
      const paraEl = findAnchorParagraph(range);
      if (!paraEl) {
        setPendingSelection((prev) => (prev === null ? prev : null));
        return;
      }

      const chapterId = paraEl.dataset.chapterId ?? "";
      const sceneId = paraEl.dataset.sceneId || null;
      const paragraphIndex = Number(paraEl.dataset.paraIdx ?? 0);
      if (!chapterId) {
        setPendingSelection((prev) => (prev === null ? prev : null));
        return;
      }

      const paraText = paraEl.textContent ?? "";
      try {
        let rawStart = 0;
        if (paraEl.contains(range.startContainer)) {
          const preRange = document.createRange();
          preRange.selectNodeContents(paraEl);
          preRange.setEnd(range.startContainer, range.startOffset);
          rawStart = preRange.toString().length;
        }

        let rawEnd: number;
        if (paraEl.contains(range.endContainer)) {
          const endRange = document.createRange();
          endRange.selectNodeContents(paraEl);
          endRange.setEnd(range.endContainer, range.endOffset);
          rawEnd = endRange.toString().length;
        } else {
          // Cross-paragraph selection: anchor cleanly to the remainder of the starting paragraph
          rawEnd = paraText.length;
        }

        const slice = paraText.slice(rawStart, rawEnd);
        const leadingTrim = slice.length - slice.trimStart().length;
        const trimmed = slice.trim();
        if (!trimmed) {
          setPendingSelection((prev) => (prev === null ? prev : null));
          return;
        }
        const startOffset = rawStart + leadingTrim;
        const endOffset = startOffset + trimmed.length;
        const rawRect = range.getBoundingClientRect();
        const rect =
          rawRect.width > 0 || rawRect.height > 0
            ? rawRect
            : range.getClientRects()[0] ?? paraEl.getBoundingClientRect();
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        if (rect.bottom < 0 || rect.top > vh) {
          setPendingSelection((prev) => (prev === null ? prev : null));
          return;
        }
        const isDesktop = vw >= 1024;
        const columnRect =
          paraEl.closest(".chapter-reading-column")?.getBoundingClientRect() ?? rect;
        const anchorTop = isDesktop
          ? Math.max(12, Math.min(vh - 56, Math.round(rect.top - 4)))
          : rect.bottom + 64 <= vh
            ? Math.round(rect.bottom + 14)
            : Math.max(12, Math.round(rect.top - 56));
        const anchorLeft = isDesktop
          ? Math.max(12, Math.min(vw - 140, Math.round(columnRect.right + 14)))
          : Math.max(76, Math.min(vw - 76, Math.round(rect.left + rect.width / 2)));

        const paraRect = paraEl.getBoundingClientRect();
        const paraOffsetY = Math.max(0, Math.round(rect.top - paraRect.top));

        const nextSelection: PendingTextSelection = {
          chapterId,
          sceneId,
          paragraphIndex,
          startOffset,
          endOffset,
          quote: trimmed.slice(0, 1200),
          anchorTop,
          anchorLeft,
          anchorCentered: !isDesktop,
          paraOffsetY,
        };
        latestPendingSelectionRef.current = nextSelection;
        setPendingSelection((prev) => {
          if (
            prev &&
            prev.chapterId === nextSelection.chapterId &&
            prev.sceneId === nextSelection.sceneId &&
            prev.paragraphIndex === nextSelection.paragraphIndex &&
            prev.startOffset === nextSelection.startOffset &&
            prev.endOffset === nextSelection.endOffset &&
            (!isDesktop ||
              (prev.anchorTop === nextSelection.anchorTop &&
                prev.anchorLeft === nextSelection.anchorLeft))
          ) {
            return prev;
          }
          return nextSelection;
        });
      } catch {
        latestPendingSelectionRef.current = null;
        setPendingSelection((prev) => (prev === null ? prev : null));
      }
    };

    const scheduleCapture = (delayMs: number) => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        captureSelection();
      }, delayMs);
    };

    const onSelectionChange = () => {
      // Avoid mid-drag React re-renders while the user drags Android selection handles
      scheduleCapture(pointerActive ? 220 : 80);
    };

    const onTouchOrPointerStart = () => {
      pointerActive = true;
    };

    const onTouchOrPointerEnd = () => {
      pointerActive = false;
      scheduleCapture(40);
    };

    const onReposition = () => {
      if (!window.getSelection?.()?.isCollapsed) {
        captureSelection();
      }
    };

    const onShortcut = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.altKey && ev.key.toLowerCase() === "m") {
        if (!window.getSelection?.()?.isCollapsed) {
          ev.preventDefault();
          captureSelection();
          setPendingSelection((current) => {
            if (current) {
              setDraftSelection(current);
              setCommentBody("");
              setCommentError(null);
              setCommentFilter("open");
              setCommentsRailOpen(true);
            }
            return current;
          });
        }
      }
    };

    const scrollEl = scrollContainerRef.current;
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("touchstart", onTouchOrPointerStart, { passive: true });
    document.addEventListener("touchend", onTouchOrPointerEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchOrPointerEnd, { passive: true });
    window.addEventListener("scroll", onReposition, { passive: true });
    scrollEl?.addEventListener("scroll", onReposition, { passive: true });
    window.addEventListener("resize", onReposition, { passive: true });
    window.addEventListener("keydown", onShortcut);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("touchstart", onTouchOrPointerStart);
      document.removeEventListener("touchend", onTouchOrPointerEnd);
      document.removeEventListener("touchcancel", onTouchOrPointerEnd);
      window.removeEventListener("scroll", onReposition);
      scrollEl?.removeEventListener("scroll", onReposition);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("keydown", onShortcut);
    };
  }, [commentsEnabled, onCreateComment]);

  // Reset reader state only when switching to a different book
  useEffect(() => {
    const saved = loadSavedPosition(book.id);
    const initialScene =
      saved && flatScenes.some((f) => f.scene.id === saved.sceneId)
        ? saved.sceneId
        : flatScenes[0]?.scene.id ?? null;
    setActiveSceneId(initialScene);
    setSamples([]);
    setSavedWpm(null);
    setReadingMode(false);
    setControlsVisible(true);
    userPausedRef.current = false;
    lastScrolledSeqRef.current = 0;
    lastReportedChapterRef.current = chapters[0]?.id ?? null;
    sceneEnterTimeRef.current = Date.now();
    if (sceneDebounceRef.current !== null) {
      window.clearTimeout(sceneDebounceRef.current);
      sceneDebounceRef.current = null;
    }
    engineRef.current?.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  // Restore saved reading location once per book load (unless an explicit chapter jump was requested)
  useEffect(() => {
    if (restoredBookRef.current === book.id || flatScenes.length === 0) return;
    restoredBookRef.current = book.id;
    if (focusRequestSeq > 0) return;

    const saved = loadSavedPosition(book.id);
    if (!saved) return;

    const desktopPane =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches &&
      scrollContainerRef.current;

    window.requestAnimationFrame(() => {
      if (saved.scrollY > 24) {
        if (desktopPane && scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = saved.scrollY;
        } else {
          window.scrollTo({ top: saved.scrollY, behavior: "auto" });
        }
        lastScrollYRef.current = saved.scrollY;
        scrollAnchorYRef.current = saved.scrollY;
      } else if (saved.sceneId) {
        sceneRefs.current.get(saved.sceneId)?.scrollIntoView({ behavior: "auto", block: "start" });
        const top = Math.max(
          scrollContainerRef.current?.scrollTop ?? 0,
          window.scrollY || document.documentElement.scrollTop || 0,
        );
        lastScrollYRef.current = top;
        scrollAnchorYRef.current = top;
      }
    });
  }, [book.id, flatScenes.length, focusRequestSeq]);

  // Keep activeSceneId valid once scenes arrive from automated production
  useEffect(() => {
    if (
      (!activeSceneId || !flatScenes.some((f) => f.scene.id === activeSceneId)) &&
      flatScenes.length > 0
    ) {
      setActiveSceneId(flatScenes[0].scene.id);
    }
  }, [activeSceneId, flatScenes]);

  // Scroll cleanly ONLY when user explicitly requests a chapter jump
  useEffect(() => {
    if (!focusChapterId || focusRequestSeq === 0) return;
    if (focusRequestSeq <= lastScrolledSeqRef.current) return;
    const el = chapterRefs.current.get(focusChapterId);
    if (!el) return;
    lastScrolledSeqRef.current = focusRequestSeq;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    const targetChapter = chapters.find((c) => c.id === focusChapterId);
    if (targetChapter?.scenes[0]) {
      setActiveSceneId(targetChapter.scenes[0].id);
    }
  }, [focusChapterId, focusRequestSeq, chapters]);

  // Auto-hide floating control dock on initial downward scroll; reveal chapter scrubber on scroll-up
  // and keep visibleChapterId synced directly to chapter DOM headers (zero debounce lag)
  useEffect(() => {
    const getScrollTop = () =>
      Math.max(
        scrollContainerRef.current?.scrollTop ?? 0,
        window.scrollY || document.documentElement.scrollTop || 0,
      );

    const syncVisibleChapter = () => {
      if (chapters.length === 0 || isScrubbingChapterRef.current) return;
      const scrollEl = scrollContainerRef.current;
      const isDesktopPane =
        typeof window !== "undefined" &&
        window.matchMedia("(min-width: 1024px)").matches &&
        Boolean(scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight);
      const viewportTop =
        isDesktopPane && scrollEl ? scrollEl.getBoundingClientRect().top : 0;
      const viewportHeight =
        isDesktopPane && scrollEl ? scrollEl.clientHeight : window.innerHeight;
      const thresholdY = viewportTop + Math.min(240, viewportHeight * 0.36);

      let foundId = chapters[0].id;
      for (const ch of chapters) {
        const el = chapterRefs.current.get(ch.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= thresholdY) {
          foundId = ch.id;
        } else {
          break;
        }
      }
      setVisibleChapterId((prev) => (prev === foundId ? prev : foundId));
    };

    const initialTop = getScrollTop();
    lastScrollYRef.current = initialTop;
    scrollAnchorYRef.current = initialTop;
    let lastDir = 0;

    const handleScroll = () => {
      syncVisibleChapter();
      const current = getScrollTop();
      const step = current - lastScrollYRef.current;
      if (step === 0) return;

      const dir = step > 0 ? 1 : -1;
      if (dir !== lastDir) {
        scrollAnchorYRef.current = lastScrollYRef.current;
        lastDir = dir;
      }

      const travel = current - scrollAnchorYRef.current;
      if (isScrubbingChapterRef.current) {
        lastScrollYRef.current = current;
        scrollAnchorYRef.current = current;
        return;
      }

      if (current <= 4) {
        setControlsVisible(true);
        onControlsVisibleChange?.(true);
        if (!chapterMenuOpenRef.current) {
          setChapterOverlayVisible(false);
        }
        scrollAnchorYRef.current = current;
      } else if (dir > 0 && travel >= 8) {
        setControlsVisible(false);
        onControlsVisibleChange?.(false);
        if (!chapterMenuOpenRef.current) {
          setChapterOverlayVisible(false);
        }
        scrollAnchorYRef.current = current;
      } else if (dir < 0 && travel <= -24) {
        setControlsVisible(true);
        onControlsVisibleChange?.(true);
        if (current > 24 && Date.now() >= suppressChapterOverlayUntilRef.current) {
          setChapterOverlayVisible(true);
        }
        scrollAnchorYRef.current = current;
      }
      lastScrollYRef.current = current;
    };

    syncVisibleChapter();
    const rafId = window.requestAnimationFrame(syncVisibleChapter);
    onControlsVisibleChange?.(true);
    const scrollEl = scrollContainerRef.current;
    window.addEventListener("scroll", handleScroll, { passive: true });
    scrollEl?.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", syncVisibleChapter, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", handleScroll);
      scrollEl?.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", syncVisibleChapter);
    };
  }, [book.id, chapters, onControlsVisibleChange]);

  const getCurrentScrollY = (): number => {
    const scrollEl = scrollContainerRef.current;
    const isDesktopPane =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches &&
      scrollEl &&
      scrollEl.scrollHeight > scrollEl.clientHeight;
    return isDesktopPane && scrollEl
      ? scrollEl.scrollTop
      : window.scrollY || document.documentElement.scrollTop || 0;
  };

  /**
   * Resolves which scene currently sits at the reader's focal line (~28% down the viewport)
   * and how far through that scene's prose the reader has scrolled (0..1).
   */
  const resolvePageReadingPosition = (): {
    sceneId: string | null;
    audioUrl: string | null;
    progress: number;
    scrollY: number;
  } => {
    const scrollY = getCurrentScrollY();
    const scenes = flatScenesRef.current;
    const scrollEl = scrollContainerRef.current;
    const isDesktopPane =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches &&
      scrollEl &&
      scrollEl.scrollHeight > scrollEl.clientHeight;
    const containerRect = isDesktopPane && scrollEl ? scrollEl.getBoundingClientRect() : null;
    const focalY = containerRect
      ? containerRect.top + containerRect.height * 0.28
      : window.innerHeight * 0.28;

    let chosen = scenes.find((f) => f.scene.id === activeSceneIdRef.current) ?? scenes[0] ?? null;
    let bestDist = Number.POSITIVE_INFINITY;
    let chosenRect: DOMRect | null = null;

    for (const entry of scenes) {
      const el = sceneRefs.current.get(entry.scene.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) continue;
      if (focalY >= rect.top && focalY <= rect.bottom) {
        chosen = entry;
        chosenRect = rect;
        bestDist = 0;
        break;
      }
      const dist = focalY < rect.top ? rect.top - focalY : focalY - rect.bottom;
      if (dist < bestDist) {
        bestDist = dist;
        chosen = entry;
        chosenRect = rect;
      }
    }

    const audioUrl =
      chosen && chosen.scene.audioMode !== "silence" && chosen.scene.audioTake
        ? api.chapterSceneAudioUrl(chosen.scene.id, chosen.scene.audioTake.id)
        : null;

    // At the top of the page, start cleanly from the beginning of the opening track
    let progress = 0;
    if (scrollY > 24 && chosenRect && chosenRect.height > 0) {
      progress = Math.min(0.92, Math.max(0, (focalY - chosenRect.top) / chosenRect.height));
    }

    return {
      sceneId: chosen?.scene.id ?? null,
      audioUrl,
      progress,
      scrollY,
    };
  };

  pausePlaybackRef.current = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const livePos = engine.getCurrentPlaybackPosition();
    pausedSnapshotRef.current = {
      sceneId: activeSceneIdRef.current,
      audioUrl: livePos?.src ?? activeAudioUrlRef.current,
      scrollY: getCurrentScrollY(),
      offsetSec: livePos?.offsetSec ?? 0,
    };
    userPausedRef.current = true;
    engine.pause();
    setReadingMode(false);
  };

  startOrResumeFromPageRef.current = async (): Promise<boolean> => {
    const engine = engineRef.current;
    if (!engine) return false;
    userPausedRef.current = false;
    engine.tryUnlock();

    const pagePos = resolvePageReadingPosition();
    if (sceneDebounceRef.current !== null) {
      window.clearTimeout(sceneDebounceRef.current);
      sceneDebounceRef.current = null;
    }
    if (pagePos.sceneId && pagePos.sceneId !== activeSceneIdRef.current) {
      activeSceneIdRef.current = pagePos.sceneId;
      activeAudioUrlRef.current = pagePos.audioUrl;
      setActiveSceneId(pagePos.sceneId);
    }

    const paused = pausedSnapshotRef.current;
    const sameUnmovedSpot =
      Boolean(paused) &&
      paused!.sceneId === pagePos.sceneId &&
      paused!.audioUrl === pagePos.audioUrl &&
      paused!.offsetSec > 0 &&
      Math.abs(pagePos.scrollY - paused!.scrollY) < 40;

    sceneEnterTimeRef.current = Date.now();
    const ok = await engine.playOrTransition(
      pagePos.audioUrl,
      1200,
      sameUnmovedSpot
        ? { startOffsetSec: paused!.offsetSec }
        : { startProgress: pagePos.progress },
    );
    if (ok && !userPausedRef.current) {
      pausedSnapshotRef.current = null;
      setReadingMode(true);
    }
    return ok;
  };

  // Initialize Web Audio engine; playback starts and pauses via the Play/Pause control
  useEffect(() => {
    const engine = new CrossfadeAudioEngine((state) => {
      setAudioState(state);
      if (state === "idle") {
        setReadingMode(false);
      }
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync OS lockscreen/media-notification metadata & hardware play/pause buttons
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !activeChapter) return;
    engine.setMediaMetadata({
      title: activeChapter.title,
      artist: book.author || book.title,
      album: book.title,
    });
  }, [book.title, book.author, activeChapter]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("pause", () => {
        pausePlaybackRef.current();
      });
      navigator.mediaSession.setActionHandler("play", () => {
        void startOrResumeFromPageRef.current();
      });
    } catch {
      // Unsupported MediaSession action
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler("pause", null);
        navigator.mediaSession.setActionHandler("play", null);
      } catch {
        // Ignore
      }
    };
  }, []);

  // Keep sidebar highlight & URL synced as reader scrolls across chapters
  useEffect(() => {
    if (!activeChapter) return;
    if (lastReportedChapterRef.current !== activeChapter.id) {
      lastReportedChapterRef.current = activeChapter.id;
      onActiveChapterChange?.(activeChapter.id);
    }
  }, [activeChapter, onActiveChapterChange]);

  // Save current reading location continuously on scroll & scene changes
  useEffect(() => {
    if (!activeChapter || !activeScene) return;
    let saveTimer: number | null = null;

    const persistNow = () => {
      const desktopPane =
        typeof window !== "undefined" &&
        window.matchMedia("(min-width: 1024px)").matches &&
        scrollContainerRef.current;
      const scrollY =
        desktopPane && scrollContainerRef.current
          ? Math.round(scrollContainerRef.current.scrollTop)
          : Math.round(window.scrollY || document.documentElement.scrollTop || 0);
      saveReadingPosition({
        bookId: book.id,
        chapterId: activeChapter.id,
        sceneId: activeScene.id,
        scrollY,
        updatedAt: Date.now(),
      });
    };

    const schedulePersist = () => {
      if (saveTimer !== null) return;
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        persistNow();
      }, 400);
    };

    persistNow();
    const scrollEl = scrollContainerRef.current;
    window.addEventListener("scroll", schedulePersist, { passive: true });
    scrollEl?.addEventListener("scroll", schedulePersist, { passive: true });
    window.addEventListener("pagehide", persistNow);
    return () => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      window.removeEventListener("scroll", schedulePersist);
      scrollEl?.removeEventListener("scroll", schedulePersist);
      window.removeEventListener("pagehide", persistNow);
    };
  }, [book.id, activeChapter, activeScene]);

  // Preload audio files across the book so transitions crossfade with zero buffer gap
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const urls = flatScenes
      .filter((f) => f.scene.audioMode !== "silence" && Boolean(f.scene.audioTake))
      .map((f) => api.chapterSceneAudioUrl(f.scene.id, f.scene.audioTake!.id));
    engine.preload(urls);
  }, [flatScenes]);

  // Adaptive Web Audio crossfade scaled to the shorter of the outgoing and incoming scenes
  useEffect(() => {
    if (!readingMode || !engineRef.current) return;
    const { fadeMs } = computeAdaptiveCrossfadeMs({
      prevWordCount: prevSceneWordCountRef.current,
      nextWordCount: activeScene?.wordCount ?? null,
      readingWpm: book.readingWpm,
    });
    prevSceneWordCountRef.current = activeScene?.wordCount ?? null;
    void engineRef.current.playOrTransition(activeAudioUrl, fadeMs);
  }, [readingMode, activeAudioUrl, activeScene?.wordCount, book.readingWpm]);

  // Infinite-scroll observer across every scene of every chapter in the book
  useEffect(() => {
    if (flatScenes.length === 0) return;
    const rootEl = scrollContainerRef.current;
    const isDesktopPane =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches &&
      rootEl &&
      rootEl.scrollHeight > rootEl.clientHeight;
    const observer = new IntersectionObserver(
      (entries) => {
        let best: { id: string; ratio: number } | null = null;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.sceneId;
          if (!id || !entry.isIntersecting) continue;
          if (!best || entry.intersectionRatio > best.ratio) {
            best = { id, ratio: entry.intersectionRatio };
          }
        }
        if (best && best.id !== activeSceneIdRef.current) {
          const nextId = best.id;
          const prevEntry = flatScenes.find((f) => f.scene.id === activeSceneIdRef.current);
          const nextEntry = flatScenes.find((f) => f.scene.id === nextId);
          const { debounceMs } = computeAdaptiveCrossfadeMs({
            prevWordCount: prevEntry?.scene.wordCount ?? null,
            nextWordCount: nextEntry?.scene.wordCount ?? null,
            readingWpm: book.readingWpm,
          });
          if (sceneDebounceRef.current !== null) {
            window.clearTimeout(sceneDebounceRef.current);
          }
          sceneDebounceRef.current = window.setTimeout(() => {
            sceneDebounceRef.current = null;
            if (nextId === activeSceneIdRef.current) return;
            const currentPrev = flatScenes.find((f) => f.scene.id === activeSceneIdRef.current);
            const now = Date.now();
            if (readingMode && currentPrev) {
              setSamples((prev) => [
                ...prev.slice(-11),
                { words: currentPrev.scene.wordCount, durationMs: now - sceneEnterTimeRef.current },
              ]);
            }
            sceneEnterTimeRef.current = now;
            setActiveSceneId(nextId);
          }, debounceMs);
        }
      },
      {
        root: isDesktopPane ? rootEl : null,
        rootMargin: "-18% 0px -48% 0px",
        threshold: [0.05, 0.2, 0.5, 0.8],
      },
    );

    for (const el of sceneRefs.current.values()) {
      observer.observe(el);
    }
    return () => {
      observer.disconnect();
      if (sceneDebounceRef.current !== null) {
        window.clearTimeout(sceneDebounceRef.current);
        sceneDebounceRef.current = null;
      }
    };
  }, [flatScenes, readingMode, book.readingWpm]);

  const toggleReadingMode = async () => {
    if (readingMode) {
      pausePlaybackRef.current();
    } else {
      await startOrResumeFromPageRef.current();
    }
  };

  const liveWpm = useMemo(() => computeLiveWpm(samples), [samples]);

  const handleSaveLiveWpm = async () => {
    if (!liveWpm || savingWpm) return;
    setSavingWpm(true);
    try {
      await onSaveWpm(liveWpm);
      setSavedWpm(liveWpm);
    } finally {
      setSavingWpm(false);
    }
  };

  const producingChapter = chapters.find(
    (ch) => ch.status === "analyzing" || ch.status === "producing",
  );
  const showAuthorTools = showDebugChrome && canEdit;
  const dockVisible = controlsVisible;

  const openContextInspector = (
    tab?: InspectorTab,
    target?: { chapterId?: string; sceneId?: string },
  ) => {
    const chId = target?.chapterId ?? activeChapter?.id ?? chapters[0]?.id ?? "";
    const scId = target?.sceneId ?? activeScene?.id ?? flatScenes[0]?.scene.id ?? "";
    setInspectorChapterId(chId);
    setInspectorSceneId(scId);
    setInspectorTab(tab ?? (series ? "series" : "book"));
    if (promptDialogRef.current?.open) promptDialogRef.current.close();
    infoDialogRef.current?.showModal();
  };

  const openPromptModal = (chapterId: string, scene: ChapterScene, tab: PromptTab) => {
    setPromptTarget({
      chapterId,
      sceneId: scene.id,
      tab,
      audioTakeId: scene.audioTake?.id ?? scene.audioTakes.at(-1)?.id ?? null,
      imageTakeId: scene.imageTake?.id ?? scene.imageTakes.at(-1)?.id ?? null,
    });
    setCopiedKey(null);
    if (infoDialogRef.current?.open) infoDialogRef.current.close();
    promptDialogRef.current?.showModal();
  };

  const handleCopyPrompt = async (key: string, text: string) => {
    if (!text.trim()) return;
    const ok = await copyPromptText(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    }
  };

  const inspectedChapter =
    chapters.find((c) => c.id === inspectorChapterId) ?? activeChapter ?? chapters[0] ?? null;
  const inspectedSceneEntry =
    flatScenes.find((f) => f.scene.id === inspectorSceneId) ?? activeEntry ?? flatScenes[0] ?? null;

  const visualMediaItems = useMemo(() => {
    const items: Array<{ chapter: Chapter; scene: ChapterScene }> = [];
    for (const ch of chapters) {
      for (const sc of ch.scenes) {
        if (sc.imageTake || sc.needsImage) {
          items.push({ chapter: ch, scene: sc });
        }
      }
    }
    return items;
  }, [chapters]);

  const promptModalEntry = useMemo(() => {
    if (!promptTarget) return null;
    return flatScenes.find((f) => f.scene.id === promptTarget.sceneId) ?? null;
  }, [flatScenes, promptTarget]);

  const promptAudioTake = useMemo(() => {
    if (!promptModalEntry || !promptTarget) return null;
    const sc = promptModalEntry.scene;
    return (
      sc.audioTakes.find((t) => t.id === promptTarget.audioTakeId) ??
      sc.audioTake ??
      sc.audioTakes.at(-1) ??
      null
    );
  }, [promptModalEntry, promptTarget]);

  const promptImageTake = useMemo(() => {
    if (!promptModalEntry || !promptTarget) return null;
    const sc = promptModalEntry.scene;
    return (
      sc.imageTakes.find((i) => i.id === promptTarget.imageTakeId) ??
      sc.imageTake ??
      sc.imageTakes.at(-1) ??
      null
    );
  }, [promptModalEntry, promptTarget]);

  const scrollHighlightIntoView = (comment: BookComment) => {
    const markEl = document.querySelector(`mark[data-comment-id="${CSS.escape(comment.id)}"]`);
    if (markEl) {
      if (!isDesktopViewport) {
        const rect = markEl.getBoundingClientRect();
        if (rect.top < 64 || rect.bottom > window.innerHeight * 0.44) {
          markEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } else {
        markEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    const selector = `p[data-chapter-id="${CSS.escape(comment.chapterId)}"][data-scene-id="${CSS.escape(
      comment.sceneId ?? "",
    )}"][data-para-idx="${comment.paragraphIndex}"]`;
    const el = document.querySelector(selector);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: isDesktopViewport ? "center" : "start" });
      return;
    }
    if (comment.sceneId) {
      sceneRefs.current.get(comment.sceneId)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      chapterRefs.current.get(comment.chapterId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const selectCommentInMargin = (comment: BookComment) => {
    setDraftSelection(null);
    setEditingCommentId(null);
    setActiveCommentId(comment.id);
    setCommentFilter(comment.resolved ? "resolved" : "open");
    if (!isDesktopViewport) {
      setMobileSheetMode("single");
      scrollHighlightIntoView(comment);
    }
    setCommentsRailOpen(true);
    if (isDesktopViewport) {
      window.requestAnimationFrame(() => {
        commentCardRefs.current
          .get(comment.id)
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  const lockMobileDraft = () => {
    if (draftSelection) return;
    const source = pendingSelection ?? latestPendingSelectionRef.current;
    if (!source) return;
    setEditingCommentId(null);
    setDraftSelection(source);
    setCommentError(null);
    setCommentFilter("open");
    setCommentsRailOpen(false);
  };

  const startCommentDraft = () => {
    const source = pendingSelection ?? latestPendingSelectionRef.current;
    if (!source) return;
    setEditingCommentId(null);
    setDraftSelection(source);
    setPendingSelection(null);
    latestPendingSelectionRef.current = null;
    setCommentBody("");
    setCommentError(null);
    setCommentFilter("open");
    if (isDesktopViewport) {
      setCommentsRailOpen(true);
    }
    window.getSelection?.()?.removeAllRanges();
  };

  const cancelCommentDraft = () => {
    setDraftSelection(null);
    setPendingSelection(null);
    latestPendingSelectionRef.current = null;
    setCommentBody("");
    setCommentError(null);
    window.getSelection?.()?.removeAllRanges();
    if (!isDesktopViewport) {
      setCommentsRailOpen(false);
    }
  };

  const submitCommentDraft = async () => {
    const target = draftSelection ?? pendingSelection ?? latestPendingSelectionRef.current;
    if (!target || !commentBody.trim() || !onCreateComment || submittingComment) return;
    setSubmittingComment(true);
    setCommentError(null);
    try {
      const created = await onCreateComment({
        chapterId: target.chapterId,
        sceneId: target.sceneId,
        paragraphIndex: target.paragraphIndex,
        startOffset: target.startOffset,
        endOffset: target.endOffset,
        quote: target.quote,
        body: commentBody.trim(),
      });
      setCommentBody("");
      setDraftSelection(null);
      setPendingSelection(null);
      latestPendingSelectionRef.current = null;
      setActiveCommentId(created.id);
      if (!isDesktopViewport) {
        setCommentsRailOpen(false);
      }
      window.getSelection?.()?.removeAllRanges();
      (document.activeElement as HTMLElement | null)?.blur?.();
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : "Failed to save comment.");
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    await submitCommentDraft();
  };

  const startEditComment = (comment: BookComment) => {
    setEditingCommentId(comment.id);
    setEditingBody(comment.body);
    setActiveCommentId(comment.id);
  };

  const cancelEditComment = () => {
    setEditingCommentId(null);
    setEditingBody("");
  };

  const saveEditComment = async (commentId: string) => {
    const trimmed = editingBody.trim();
    if (!trimmed || !onUpdateComment || savingEditId === commentId) return;
    setSavingEditId(commentId);
    try {
      await onUpdateComment(commentId, trimmed);
      setEditingCommentId(null);
      setEditingBody("");
    } finally {
      setSavingEditId(null);
    }
  };

  const submitReply = async (commentId: string) => {
    const text = (replyDrafts[commentId] ?? "").trim();
    if (!text || !onReplyToComment || submittingReplyId === commentId) return;
    setSubmittingReplyId(commentId);
    try {
      await onReplyToComment(commentId, text);
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[commentId];
        return next;
      });
    } finally {
      setSubmittingReplyId(null);
    }
  };

  const jumpToComment = (comment: BookComment) => {
    setActiveCommentId(comment.id);
    if (!isDesktopViewport) {
      setMobileSheetMode("single");
    }
    scrollHighlightIntoView(comment);
  };

  const openComments = useMemo(() => comments.filter((c) => !c.resolved), [comments]);
  const resolvedComments = useMemo(() => comments.filter((c) => c.resolved), [comments]);
  const openCommentCount = openComments.length;

  // Google Docs behavior: only unresolved comments stay highlighted in the prose body
  const commentsByParagraph = useMemo(() => {
    const map = new Map<string, BookComment[]>();
    if (!commentsEnabled) return map;
    for (const c of openComments) {
      const key = `${c.chapterId}|${c.sceneId ?? ""}|${c.paragraphIndex}`;
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [openComments, commentsEnabled]);

  const railComments = commentFilter === "resolved" ? resolvedComments : openComments;
  const activeRailIndex = useMemo(
    () => railComments.findIndex((c) => c.id === activeCommentId),
    [railComments, activeCommentId],
  );
  const activeRailComment = activeRailIndex >= 0 ? railComments[activeRailIndex] : null;
  const showDesktopMargin =
    commentsEnabled && (openCommentCount > 0 || Boolean(draftSelection) || commentsRailOpen);
  const showMobileDrawer = commentsEnabled && commentsRailOpen;
  const useAnchoredMargin = showDesktopMargin && isDesktopViewport && commentFilter === "open";
  const activeMobileTarget = !isDesktopViewport ? (draftSelection ?? pendingSelection) : null;
  const isMobileSingleThread =
    !isDesktopViewport &&
    mobileSheetMode === "single" &&
    Boolean(activeRailComment);
  const visibleRailComments =
    isMobileSingleThread && activeRailComment ? [activeRailComment] : railComments;

  const stepComment = (delta: -1 | 1) => {
    if (railComments.length === 0) return;
    const baseIndex = activeRailIndex >= 0 ? activeRailIndex : delta > 0 ? -1 : 0;
    const nextIndex = (baseIndex + delta + railComments.length) % railComments.length;
    const next = railComments[nextIndex];
    if (!next) return;
    setEditingCommentId(null);
    setActiveCommentId(next.id);
    if (!isDesktopViewport) {
      setMobileSheetMode("single");
    }
    scrollHighlightIntoView(next);
    if (isDesktopViewport) {
      window.requestAnimationFrame(() => {
        commentCardRefs.current
          .get(next.id)
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  const handleResolveToggle = (cmt: BookComment) => {
    if (!onToggleCommentResolved) return;
    void onToggleCommentResolved(cmt);
    if (activeCommentId === cmt.id) {
      setActiveCommentId(null);
      if (!isDesktopViewport && mobileSheetMode === "single") {
        setCommentsRailOpen(false);
      }
    }
  };

  // Anchor each open comment card (and active draft composer) vertically next to its highlighted prose
  useLayoutEffect(() => {
    if (!useAnchoredMargin) {
      setAnchoredPositions({});
      setRailMinHeight(0);
      return;
    }

    let rafId: number | null = null;

    const computePositions = () => {
      const railEl = commentsRailRef.current;
      const colEl = readingColumnRef.current;
      if (!railEl || !colEl) return;

      const railRect = railEl.getBoundingClientRect();
      const headEl = railEl.querySelector<HTMLElement>(".gdocs-rail-head");
      const minTop = (headEl ? headEl.getBoundingClientRect().bottom - railRect.top : 44) + 12;

      const findParagraphEl = (
        chapterId: string,
        sceneId: string | null,
        paragraphIndex: number,
      ): Element | null =>
        colEl.querySelector(
          `p[data-chapter-id="${CSS.escape(chapterId)}"][data-scene-id="${CSS.escape(
            sceneId ?? "",
          )}"][data-para-idx="${paragraphIndex}"]`,
        );

      const items: Array<{ key: string; targetY: number; height: number; priority: number }> = [];

      if (draftSelection) {
        let draftTop = minTop;
        const paraEl = findParagraphEl(
          draftSelection.chapterId,
          draftSelection.sceneId,
          draftSelection.paragraphIndex,
        );
        if (paraEl) {
          draftTop = Math.max(
            minTop,
            Math.round(paraEl.getBoundingClientRect().top - railRect.top + draftSelection.paraOffsetY),
          );
        }
        items.push({
          key: "__draft__",
          targetY: draftTop,
          height: composerCardRef.current?.offsetHeight || 192,
          priority: 0,
        });
      }

      for (const cmt of openComments) {
        const markEl = colEl.querySelector(`mark[data-comment-id="${CSS.escape(cmt.id)}"]`);
        const anchorEl =
          markEl ?? findParagraphEl(cmt.chapterId, cmt.sceneId, cmt.paragraphIndex);
        const targetY = anchorEl
          ? Math.max(minTop, Math.round(anchorEl.getBoundingClientRect().top - railRect.top))
          : minTop;
        items.push({
          key: cmt.id,
          targetY,
          height: commentCardRefs.current.get(cmt.id)?.offsetHeight || 124,
          priority: cmt.id === activeCommentId ? 1 : 2,
        });
      }

      items.sort((a, b) => a.targetY - b.targetY || a.priority - b.priority);

      let cursorY = minTop;
      const nextPositions: Record<string, number> = {};
      for (const item of items) {
        const top = Math.max(item.targetY, cursorY);
        nextPositions[item.key] = top;
        cursorY = top + item.height + 12;
      }

      const nextMinHeight = Math.max(colEl.offsetHeight, cursorY + 48);
      setRailMinHeight((prev) => (prev === nextMinHeight ? prev : nextMinHeight));
      setAnchoredPositions((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(nextPositions);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[k] === nextPositions[k])
        ) {
          return prev;
        }
        return nextPositions;
      });
    };

    const scheduleCompute = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computePositions();
      });
    };

    computePositions();
    // Run a second pass after initial cards mount & measure their real rendered heights
    scheduleCompute();

    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleCompute) : null;
    if (ro && readingColumnRef.current) ro.observe(readingColumnRef.current);
    if (ro && commentsRailRef.current) ro.observe(commentsRailRef.current);
    if (ro && composerCardRef.current) ro.observe(composerCardRef.current);
    if (ro) {
      for (const el of commentCardRefs.current.values()) ro.observe(el);
    }
    window.addEventListener("resize", scheduleCompute, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", scheduleCompute);
    };
  }, [
    useAnchoredMargin,
    openComments,
    draftSelection,
    activeCommentId,
    editingCommentId,
    chapters,
    debugMode,
    focusMode,
  ]);

  const activeChapterIndex = useMemo(() => {
    if (!activeChapter) return 0;
    const idx = chapters.findIndex((c) => c.id === activeChapter.id);
    return idx >= 0 ? idx : 0;
  }, [chapters, activeChapter]);

  const supportsInvokerCommand =
    typeof HTMLButtonElement !== "undefined" && "commandForElement" in HTMLButtonElement.prototype;

  // Sync native Popover toggle state and compute anchor fallback when CSS position-area is unavailable
  useEffect(() => {
    const popoverEl = chapterJumpPopoverRef.current;
    if (!popoverEl) return;

    const handleToggle = (ev: Event) => {
      const toggleEv = ev as ToggleEvent;
      const isOpen = toggleEv.newState === "open";
      setChapterMenuOpen(isOpen);
      if (isOpen) {
        const supportsAnchor =
          typeof CSS !== "undefined" &&
          CSS.supports("position-area", "block-end") &&
          supportsInvokerCommand;
        if (!supportsAnchor && chapterJumpTriggerRef.current) {
          const anchorBox =
            chapterJumpTriggerRef.current.closest(".chapter-jump-hud") ??
            chapterJumpTriggerRef.current;
          const rect = anchorBox.getBoundingClientRect();
          const top = Math.min(window.innerHeight - 160, Math.round(rect.bottom + 6));
          const left = Math.max(8, Math.min(window.innerWidth - 312, Math.round(rect.left)));
          setChapterMenuFallbackPos({ top, left });
        } else {
          setChapterMenuFallbackPos(null);
        }
        window.requestAnimationFrame(() => {
          const activeBtn = popoverEl.querySelector<HTMLButtonElement>(
            '.chapter-jump-item[aria-current="location"]',
          );
          activeBtn?.scrollIntoView({ block: "nearest" });
        });
      }
    };

    popoverEl.addEventListener("toggle", handleToggle);
    return () => {
      popoverEl.removeEventListener("toggle", handleToggle);
    };
  }, [chapters.length]);

  const closeChapterJumpMenu = () => {
    const popoverEl = chapterJumpPopoverRef.current as
      | (HTMLDivElement & { hidePopover?: () => void })
      | null;
    try {
      if (popoverEl?.matches?.(":popover-open")) {
        popoverEl.hidePopover?.();
      }
    } catch {
      // Fallback for non-popover environments
    }
    setChapterMenuOpen(false);
  };

  const toggleChapterJumpMenuFallback = () => {
    const popoverEl = chapterJumpPopoverRef.current as
      | (HTMLDivElement & { togglePopover?: () => void; showPopover?: () => void; hidePopover?: () => void })
      | null;
    if (!popoverEl) return;
    if (typeof popoverEl.togglePopover === "function") {
      try {
        popoverEl.togglePopover();
        return;
      } catch {
        // Fallback below
      }
    }
    setChapterMenuOpen((prev) => !prev);
  };

  const jumpToChapterFromOverlay = (
    target: Chapter,
    opts: { closeOverlay?: boolean; instant?: boolean } = {},
  ) => {
    const closeOverlay = opts.closeOverlay !== false;
    suppressChapterOverlayUntilRef.current = Date.now() + 750;
    closeChapterJumpMenu();
    if (closeOverlay) {
      setChapterOverlayVisible(false);
    }
    setVisibleChapterId(target.id);
    const el = chapterRefs.current.get(target.id);
    if (el) {
      el.scrollIntoView({ behavior: opts.instant ? "auto" : "smooth", block: "start" });
    }
    if (target.scenes[0]) {
      setActiveSceneId(target.scenes[0].id);
    }
    onActiveChapterChange?.(target.id);
  };

  const displayedChapterIndex = scrubChapterIdx ?? activeChapterIndex;
  const displayedChapter = chapters[displayedChapterIndex] ?? activeChapter;
  const scrubProgressPct =
    chapters.length > 0 ? ((displayedChapterIndex + 1) / chapters.length) * 100 : 0;

  const showChapterJumpOverlay =
    chapters.length > 1 &&
    Boolean(displayedChapter) &&
    (chapterOverlayVisible || chapterMenuOpen || scrubChapterIdx !== null);

  // If the floating chapter trigger hides while focused, move focus safely to the scroll region
  useEffect(() => {
    if (!showChapterJumpOverlay && document.activeElement === chapterJumpTriggerRef.current) {
      chapterJumpTriggerRef.current?.blur();
    }
  }, [showChapterJumpOverlay]);

  return (
    <div className={`chapter-workspace${focusMode ? " chapter-workspace-focused" : ""}`}>
      {/* Scroll-up Top-Left Chapter Strip (twin to bottom-right dock: tap arrows, swipe center, or tap center for index) */}
      {chapters.length > 1 && displayedChapter && (
        <div
          className={`chapter-jump-overlay${
            showChapterJumpOverlay ? " chapter-jump-overlay-visible" : ""
          }${focusMode ? " chapter-jump-overlay-focused" : ""}${
            scrubChapterIdx !== null ? " chapter-jump-overlay-scrubbing" : ""
          }`}
          aria-hidden={!showChapterJumpOverlay}
        >
          <div className="chapter-jump-hud">
            <button
              type="button"
              className="icon-btn chapter-jump-nav-btn"
              aria-label="Previous chapter"
              title="Previous chapter"
              disabled={displayedChapterIndex <= 0}
              tabIndex={showChapterJumpOverlay ? 0 : -1}
              onClick={() => {
                const prevCh = chapters[displayedChapterIndex - 1];
                if (prevCh) jumpToChapterFromOverlay(prevCh, { closeOverlay: false });
              }}
            >
              <IconChevronLeft />
            </button>

            <button
              ref={chapterJumpTriggerRef}
              id={`${chapterJumpMenuId}-trigger`}
              type="button"
              className="chapter-jump-trigger"
              aria-haspopup="menu"
              aria-expanded={chapterMenuOpen}
              aria-label={`Chapter ${displayedChapterIndex + 1} of ${chapters.length}: ${displayedChapter.title}. Tap for chapter list or swipe horizontally to switch chapters.`}
              tabIndex={showChapterJumpOverlay ? 0 : -1}
              {...(supportsInvokerCommand
                ? ({
                    commandfor: chapterJumpMenuId,
                    command: "toggle-popover",
                  } as Record<string, string>)
                : {})}
              onPointerDown={(ev) => {
                if (ev.button !== 0) return;
                chapterSwipeRef.current = {
                  pointerId: ev.pointerId,
                  startX: ev.clientX,
                  startIdx: activeChapterIndex,
                  lastIdx: activeChapterIndex,
                  didSwipe: false,
                };
              }}
              onPointerMove={(ev) => {
                const drag = chapterSwipeRef.current;
                if (!drag || drag.pointerId !== ev.pointerId) return;
                const dx = ev.clientX - drag.startX;
                if (!drag.didSwipe && Math.abs(dx) < 22) return;
                if (!drag.didSwipe) {
                  drag.didSwipe = true;
                  isScrubbingChapterRef.current = true;
                  closeChapterJumpMenu();
                  try {
                    ev.currentTarget.setPointerCapture(ev.pointerId);
                  } catch {
                    // Ignore capture failures
                  }
                }
                const step = Math.trunc(dx / 34);
                const nextIdx = Math.max(0, Math.min(chapters.length - 1, drag.startIdx + step));
                if (nextIdx !== drag.lastIdx) {
                  drag.lastIdx = nextIdx;
                  setScrubChapterIdx(nextIdx);
                  const target = chapters[nextIdx];
                  if (target) {
                    jumpToChapterFromOverlay(target, { closeOverlay: false, instant: true });
                  }
                }
              }}
              onPointerUp={(ev) => {
                const drag = chapterSwipeRef.current;
                chapterSwipeRef.current = null;
                if (drag?.didSwipe) {
                  suppressNextChapterClickRef.current = true;
                  isScrubbingChapterRef.current = false;
                  setScrubChapterIdx(null);
                  try {
                    ev.currentTarget.releasePointerCapture(ev.pointerId);
                  } catch {
                    // Ignore
                  }
                }
              }}
              onPointerCancel={() => {
                chapterSwipeRef.current = null;
                isScrubbingChapterRef.current = false;
                setScrubChapterIdx(null);
              }}
              onClick={(ev) => {
                if (suppressNextChapterClickRef.current) {
                  suppressNextChapterClickRef.current = false;
                  ev.preventDefault();
                  ev.stopPropagation();
                  return;
                }
                if (!supportsInvokerCommand) {
                  toggleChapterJumpMenuFallback();
                }
              }}
              onKeyDown={(ev) => {
                if (ev.key === "ArrowDown" && !chapterMenuOpen) {
                  ev.preventDefault();
                  chapterJumpTriggerRef.current?.click();
                  window.requestAnimationFrame(() => {
                    const first =
                      chapterJumpPopoverRef.current?.querySelector<HTMLButtonElement>(
                        ".chapter-jump-item",
                      );
                    first?.focus({ preventScroll: true });
                  });
                }
              }}
            >
              <span className="chapter-jump-label">{displayedChapter.title}</span>
              <span className="chapter-jump-index tabular">
                {displayedChapterIndex + 1}/{chapters.length}
              </span>
            </button>

            <button
              type="button"
              className="icon-btn chapter-jump-nav-btn"
              aria-label="Next chapter"
              title="Next chapter"
              disabled={displayedChapterIndex >= chapters.length - 1}
              tabIndex={showChapterJumpOverlay ? 0 : -1}
              onClick={() => {
                const nextCh = chapters[displayedChapterIndex + 1];
                if (nextCh) jumpToChapterFromOverlay(nextCh, { closeOverlay: false });
              }}
            >
              <IconChevronRight />
            </button>

            <span
              className="chapter-jump-progress"
              style={{ inlineSize: `${scrubProgressPct}%` }}
              aria-hidden="true"
            />
          </div>

          <div
            ref={chapterJumpPopoverRef}
            id={chapterJumpMenuId}
            className={`chapter-jump-popover${chapterMenuOpen ? " chapter-jump-popover-open" : ""}`}
            style={
              chapterMenuFallbackPos
                ? {
                    position: "fixed",
                    top: `${chapterMenuFallbackPos.top}px`,
                    left: `${chapterMenuFallbackPos.left}px`,
                  }
                : undefined
            }
            {...({ popover: "auto" } as Record<string, string>)}
          >
            <div className="chapter-jump-menu-head">
              <span className="chapter-jump-book-title">{book.title}</span>
              <span className="chapter-jump-count tabular">{chapters.length} ch.</span>
            </div>
            <div
              className="chapter-jump-list"
              aria-labelledby={`${chapterJumpMenuId}-trigger`}
              {...({ focusgroup: "menu nomemory" } as Record<string, string>)}
              onKeyDown={(ev) => {
                if (
                  !("focusGroup" in HTMLElement.prototype) &&
                  ["ArrowDown", "ArrowUp", "Home", "End"].includes(ev.key)
                ) {
                  const items = Array.from(
                    ev.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
                  );
                  const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
                  if (items.length === 0) return;
                  ev.preventDefault();
                  const nextIdx =
                    ev.key === "Home"
                      ? 0
                      : ev.key === "End"
                        ? items.length - 1
                        : (Math.max(0, currentIdx) + (ev.key === "ArrowUp" ? -1 : 1) + items.length) %
                          items.length;
                  items[nextIdx]?.focus({ preventScroll: true });
                }
              }}
            >
              {chapters.map((ch, idx) => {
                const isCurrent = ch.id === activeChapter.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className={`chapter-jump-item${isCurrent ? " chapter-jump-item-active" : ""}`}
                    aria-current={isCurrent ? "location" : undefined}
                    onClick={() => jumpToChapterFromOverlay(ch)}
                  >
                    <span className="chapter-jump-item-num tabular">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="chapter-jump-item-title">{ch.title}</span>
                  </button>
                );
              })}
            </div>
            <div className="chapter-jump-footer">
              <button
                type="button"
                className="chapter-jump-step"
                disabled={activeChapterIndex <= 0}
                onClick={() => {
                  const prevCh = chapters[activeChapterIndex - 1];
                  if (prevCh) jumpToChapterFromOverlay(prevCh);
                }}
              >
                <IconChevronLeft />
                <span>Previous</span>
              </button>
              <button
                type="button"
                className="chapter-jump-step"
                disabled={activeChapterIndex >= chapters.length - 1}
                onClick={() => {
                  const nextCh = chapters[activeChapterIndex + 1];
                  if (nextCh) jumpToChapterFromOverlay(nextCh);
                }}
              >
                <span>Next</span>
                <IconChevronRight />
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Desktop selection-anchored trigger in right margin */}
      {commentsEnabled && isDesktopViewport && pendingSelection && !draftSelection && onCreateComment && (
        <div
          className="comment-selection-bar comment-selection-bar-desktop"
          style={{
            top: `${pendingSelection.anchorTop}px`,
            left: `${pendingSelection.anchorLeft}px`,
          }}
          role="region"
          aria-label="Comment on highlighted text"
        >
          <div className="comment-selection-buttons">
            <button
              type="button"
              className="btn btn-primary comment-selection-cta"
              onPointerDown={(ev) => ev.preventDefault()}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={startCommentDraft}
            >
              <IconComment />
              <span>Comment</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile inline comment composer: type immediately while highlighted text stays visible */}
      {commentsEnabled && activeMobileTarget && onCreateComment && (
        <form
          className="comment-selection-bar comment-selection-bar-mobile"
          style={
            keyboardInsetPx > 0
              ? ({ "--kb-inset": `${keyboardInsetPx}px` } as CSSProperties)
              : undefined
          }
          aria-label="Add comment on highlighted text"
          onSubmit={handleSubmitComment}
        >
          <div className="comment-inline-row">
            <label htmlFor="mobile-inline-comment" className="visually-hidden">
              Add comment
            </label>
            <textarea
              id="mobile-inline-comment"
              className="textarea comment-inline-input"
              rows={1}
              placeholder="Add comment..."
              value={commentBody}
              onPointerDown={lockMobileDraft}
              onFocus={lockMobileDraft}
              onBlur={() => {
                if (!commentBody.trim()) {
                  setDraftSelection(null);
                }
              }}
              onChange={(e) => {
                if (!draftSelection) lockMobileDraft();
                setCommentBody(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (isImeConfirmingEnter(e)) return;
                  void submitCommentDraft();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancelCommentDraft();
                }
              }}
            />
            <button
              type="submit"
              className="btn btn-primary comment-inline-submit"
              onPointerDown={(ev) => {
                ev.preventDefault();
                lockMobileDraft();
              }}
              disabled={submittingComment || !commentBody.trim()}
            >
              {submittingComment ? "..." : "Post"}
            </button>
            <button
              type="button"
              className="icon-btn comment-inline-close"
              aria-label="Cancel comment"
              onPointerDown={(ev) => ev.preventDefault()}
              onClick={cancelCommentDraft}
            >
              {icons.close}
            </button>
          </div>
          {commentError && (
            <p className="error-text comment-inline-error" role="alert">
              {commentError}
            </p>
          )}
        </form>
      )}

      {/* Auto-hiding Floating Control Dock */}
      {(hasAnyAudio || commentsEnabled) && (
        <div
          className={`reader-floating-dock${dockVisible ? "" : " reader-floating-dock-hidden"}`}
          aria-hidden={!dockVisible}
        >
          {commentsEnabled && (
            <button
              type="button"
              className={`icon-btn reader-fab reader-fab-comments${
                commentsRailOpen ? " icon-btn-active" : ""
              }`}
              aria-label={`Toggle comments panel (${openCommentCount} open)`}
              aria-pressed={commentsRailOpen}
              title={`Comments (${openCommentCount} open)`}
              tabIndex={dockVisible ? 0 : -1}
              onClick={() => {
                if (commentsRailOpen) {
                  setCommentsRailOpen(false);
                  setDraftSelection(null);
                  setEditingCommentId(null);
                } else {
                  setMobileSheetMode("list");
                  setDraftSelection(null);
                  setCommentsRailOpen(true);
                }
              }}
            >
              <IconComment />
              {openCommentCount > 0 && (
                <span className="fab-badge tabular" aria-hidden="true">
                  {openCommentCount}
                </span>
              )}
            </button>
          )}

          {showDebugChrome && (
            <button
              type="button"
              className="icon-btn reader-fab"
              aria-label="Open granular context inspector"
              title="Inspect Series, Book, Chapter, and Scene context"
              tabIndex={dockVisible ? 0 : -1}
              onClick={() => openContextInspector()}
            >
              {icons.info}
            </button>
          )}

          {showAuthorTools && liveWpm && liveWpm !== savedWpm && liveWpm !== book.readingWpm && (
            <button
              type="button"
              className="reader-save-wpm"
              disabled={savingWpm}
              tabIndex={dockVisible ? 0 : -1}
              onClick={() => void handleSaveLiveWpm()}
            >
              {savingWpm ? "..." : `Save ${liveWpm}`}
            </button>
          )}

          {showDebugChrome && activeChapter && activeScene && (
            <span className="reader-debug-pill tabular">
              {audioState === "blending" ? (
                <span className="status-live">Blending</span>
              ) : (
                <>
                  Ch.{activeChapter.position} · {activeScene.position}/{activeChapter.scenes.length}
                </>
              )}
              {" · "}
              {liveWpm ? `${liveWpm}` : `${book.readingWpm}`} WPM
            </span>
          )}

          {hasAnyAudio && (
            <button
              type="button"
              className={`icon-btn reader-fab${readingMode ? " reader-fab-playing" : ""}`}
              aria-label={readingMode ? "Pause soundtrack" : "Play soundtrack"}
              title={readingMode ? "Pause soundtrack" : "Play soundtrack"}
              tabIndex={dockVisible ? 0 : -1}
              onClick={() => void toggleReadingMode()}
            >
              {readingMode ? icons.pause : icons.play}
            </button>
          )}

          {focusMode && onExitFocusMode && (
            <button
              type="button"
              className="icon-btn reader-fab"
              aria-label="Exit focused reading mode"
              title="Exit focused reading mode (Esc)"
              tabIndex={dockVisible ? 0 : -1}
              onClick={onExitFocusMode}
            >
              {icons.focusExit ?? icons.close}
            </button>
          )}
        </div>
      )}

      {/* Live Automated Production Progress Strip (Debug Mode only, hidden in Focused Reading Mode) */}
      {showDebugChrome && producingChapter && (
        <div className="production-strip tabular" role="status" aria-live="polite">
          <span className="status-label status-live">
            <span className="status-dot" aria-hidden="true" />
            {producingChapter.title}:{" "}
            {producingChapter.progressLabel || "Automatically producing..."}
          </span>
          {producingChapter.scenes.length > 0 && (
            <span className="production-counts">
              {
                producingChapter.scenes.filter(
                  (s) => s.audioStatus === "ready" || s.audioStatus === "skipped",
                ).length
              }
              /{producingChapter.scenes.length} audio ·{" "}
              {
                producingChapter.scenes.filter(
                  (s) => s.imageStatus === "ready" || s.imageStatus === "skipped",
                ).length
              }
              /{producingChapter.scenes.length} visuals
            </span>
          )}
        </div>
      )}

      {/* Continuous Infinite-Scroll Book Reading Surface */}
      <div
        className={`chapter-scroll${focusMode ? " chapter-scroll-focused" : ""}`}
        ref={scrollContainerRef}
      >
        <div
          className={`chapter-reading-stage${
            showDesktopMargin ? " chapter-reading-stage-with-margin" : ""
          }`}
        >
          <article className="chapter-reading-column" ref={readingColumnRef}>
          {chapters.map((ch, chapterIdx) => {
            const chProducing = ch.status === "analyzing" || ch.status === "producing";
            return (
              <div
                key={ch.id}
                className="book-chapter-block"
                ref={(el) => {
                  if (el) chapterRefs.current.set(ch.id, el);
                  else chapterRefs.current.delete(ch.id);
                }}
              >
                {chapterIdx > 0 && (
                  <div className="chapter-divider" aria-hidden="true">
                    <span className="chapter-divider-mark">◆</span>
                  </div>
                )}

                <header className="chapter-title-header">
                  {(chapterIdx === 0 || showAuthorTools) && (
                    <div className="chapter-title-top">
                      {chapterIdx === 0 ? (
                        <div className="chapter-book-kicker-wrap">
                          {book.seriesTitle && (
                            <div className="chapter-series-kicker tabular">
                              {book.seriesTitle} · Book {book.seriesPosition ?? 1}
                            </div>
                          )}
                          <div className="chapter-book-kicker">{book.title}</div>
                        </div>
                      ) : (
                        <span />
                      )}
                      {showAuthorTools && (
                        <div className="chapter-header-actions">
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label={`Append scene to ${ch.title}`}
                            title="Add scene to chapter"
                            disabled={chProducing}
                            onClick={() => onOpenAddScene(ch.id)}
                          >
                            {icons.plus}
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm icon-btn-danger"
                            aria-label={`Delete ${ch.title}`}
                            title="Delete chapter"
                            disabled={chProducing}
                            onClick={() => onDeleteChapter(ch)}
                          >
                            {icons.trash}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="chapter-title-row">
                    <button
                      type="button"
                      className={`chapter-link-btn${copiedChapterId === ch.id ? " copied" : ""}`}
                      aria-label={
                        copiedChapterId === ch.id
                          ? `Link copied for ${ch.title}`
                          : `Copy shareable link to ${ch.title}`
                      }
                      title={copiedChapterId === ch.id ? "Link copied" : "Copy chapter link"}
                      onClick={() => void handleCopyChapterLink(ch)}
                    >
                      {copiedChapterId === ch.id ? icons.check ?? <IconCheckSmall /> : icons.link ?? "#"}
                    </button>
                    <h1 className="chapter-title">{ch.title}</h1>
                  </div>
                  {showDebugChrome && (
                    <div className="chapter-submeta tabular">
                      <span>
                        {ch.scenes.length} {ch.scenes.length === 1 ? "scene" : "scenes"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{book.readingWpm} WPM</span>
                      {canEdit && ch.totalCostUsd > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatUsd(ch.totalCostUsd)}</span>
                        </>
                      )}
                    </div>
                  )}
                </header>

                {showDebugChrome && ch.status === "failed" && (
                  <div className="production-strip production-strip-error" role="alert">
                    <span className="status-label status-error">
                      {ch.lastError || "Automated production interrupted."}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn-quiet"
                        onClick={() => onRetryProduction(ch.id)}
                      >
                        Resume
                      </button>
                    )}
                  </div>
                )}

                {ch.scenes.length === 0 ? (
                  <div className="chapter-prose">
                    {parseMarkdownBlocks(ch.rawText).map((block, bIdx) => {
                      if (block.type === "hr") {
                        return renderMarkdownBlockElement(
                          block,
                          `hr-${bIdx}`,
                          ch.id,
                          null,
                          [],
                          activeCommentId,
                          selectCommentInMargin,
                          null,
                        );
                      }
                      const paraComments = commentsEnabled
                        ? commentsByParagraph.get(`${ch.id}||${block.paraIdx}`) ?? []
                        : [];
                      const draftRange =
                        commentsEnabled &&
                        draftSelection &&
                        draftSelection.chapterId === ch.id &&
                        (draftSelection.sceneId ?? null) === null &&
                        draftSelection.paragraphIndex === block.paraIdx
                          ? {
                              start: draftSelection.startOffset,
                              end: draftSelection.endOffset,
                            }
                          : null;
                      return renderMarkdownBlockElement(
                        block,
                        `blk-${bIdx}`,
                        ch.id,
                        null,
                        paraComments,
                        activeCommentId,
                        selectCommentInMargin,
                        draftRange,
                      );
                    })}
                  </div>
                ) : (
                  <div className="chapter-scenes-flow">
                    {ch.scenes.map((scene, idx) => {
                      const blocks = parseMarkdownBlocks(scene.excerpt);
                      return (
                        <section
                          key={scene.id}
                          data-scene-id={scene.id}
                          ref={(el) => {
                            if (el) sceneRefs.current.set(scene.id, el);
                            else sceneRefs.current.delete(scene.id);
                          }}
                          className="reading-scene"
                        >
                          {idx > 0 && (
                            <div className="scene-break-rule" aria-hidden="true">
                              <span>* * *</span>
                            </div>
                          )}

                          {showDebugChrome && (
                            <div className="scene-debug-strip">
                              <div className="scene-debug-meta tabular">
                                <span className="scene-debug-title">
                                  #{scene.position} {scene.title}
                                </span>
                                <span className="scene-debug-tag">
                                  {audioModeBadge(scene.audioMode)}
                                  {scene.audioTake?.durationSeconds
                                    ? ` · ${formatDuration(scene.audioTake.durationSeconds)}`
                                    : ""}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="icon-btn icon-btn-sm"
                                aria-label={`Inspect music prompt for ${scene.title}`}
                                title="Inspect exact music prompt & brief"
                                onClick={() => openPromptModal(ch.id, scene, "music")}
                              >
                                {icons.info}
                              </button>
                            </div>
                          )}

                          <div className="chapter-prose">
                            {blocks.map((block, bIdx) => {
                              if (block.type === "hr") {
                                return renderMarkdownBlockElement(
                                  block,
                                  `hr-${bIdx}`,
                                  ch.id,
                                  scene.id,
                                  [],
                                  activeCommentId,
                                  selectCommentInMargin,
                                  null,
                                );
                              }
                              const paraComments = commentsEnabled
                                ? commentsByParagraph.get(`${ch.id}|${scene.id}|${block.paraIdx}`) ?? []
                                : [];
                              const draftRange =
                                commentsEnabled &&
                                draftSelection &&
                                draftSelection.chapterId === ch.id &&
                                (draftSelection.sceneId ?? null) === (scene.id ?? null) &&
                                draftSelection.paragraphIndex === block.paraIdx
                                  ? {
                                      start: draftSelection.startOffset,
                                      end: draftSelection.endOffset,
                                    }
                                  : null;
                              return renderMarkdownBlockElement(
                                block,
                                `blk-${bIdx}`,
                                ch.id,
                                scene.id,
                                paraComments,
                                activeCommentId,
                                selectCommentInMargin,
                                draftRange,
                              );
                            })}
                          </div>

                          {scene.needsImage && scene.imageTake && (
                            <figure className="scene-end-figure">
                              <div className="artwork-frame">
                                <img
                                  className="artwork-img"
                                  src={api.chapterSceneImageUrl(scene.id, scene.imageTake.id)}
                                  alt={`Illustration closing scene: ${scene.title}`}
                                  loading="lazy"
                                />
                              </div>
                              {showDebugChrome && (
                                <figcaption className="artwork-debug-strip tabular">
                                  <span className="scene-debug-tag">
                                    Image · {scene.imageFocus} · v{scene.imageTake.version}
                                  </span>
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-sm"
                                    aria-label={`Inspect image prompt for ${scene.title}`}
                                    title="Inspect exact image prompt & character state"
                                    onClick={() => openPromptModal(ch.id, scene, "image")}
                                  >
                                    {icons.info}
                                  </button>
                                </figcaption>
                              )}
                            </figure>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {series?.nextBook && series.nextBook.chapterCount > 0 && onSelectBook && (
            <nav className="series-next-nav" aria-label="Next book in series">
              <span className="series-next-label">Next in {series.title}</span>
              <button
                type="button"
                className="btn series-next-btn"
                onClick={() => onSelectBook(series.nextBook!.id)}
              >
                Book {series.nextBook.seriesPosition}: {series.nextBook.title}
              </button>
            </nav>
          )}
        </article>

          {showDesktopMargin && (
            <>
              {showMobileDrawer && (
                <div
                  className="gdocs-rail-scrim"
                  aria-hidden="true"
                  onClick={() => {
                    setCommentsRailOpen(false);
                    setDraftSelection(null);
                    setEditingCommentId(null);
                  }}
                />
              )}
              <aside
                ref={commentsRailRef}
                className={`gdocs-comments-rail${
                  showMobileDrawer ? " gdocs-comments-rail-open" : ""
                }${useAnchoredMargin ? " gdocs-comments-rail-anchored" : ""}`}
                style={{
                  ...(useAnchoredMargin && railMinHeight > 0
                    ? { minBlockSize: `${railMinHeight}px` }
                    : {}),
                  ...(!isDesktopViewport && keyboardInsetPx > 0
                    ? ({ "--kb-inset": `${keyboardInsetPx}px` } as CSSProperties)
                    : {}),
                }}
                aria-label="Comments"
              >
                <div className="gdocs-rail-head">
                  {isMobileSingleThread ? (
                    <div className="gdocs-stepper">
                      {railComments.length > 1 && (
                        <>
                          <button
                            type="button"
                            className="icon-btn gdocs-stepper-btn"
                            aria-label="Previous comment"
                            onClick={() => stepComment(-1)}
                          >
                            <IconChevronLeft />
                          </button>
                          <span className="gdocs-stepper-count tabular">
                            {activeRailIndex + 1} / {railComments.length}
                          </span>
                          <button
                            type="button"
                            className="icon-btn gdocs-stepper-btn"
                            aria-label="Next comment"
                            onClick={() => stepComment(1)}
                          >
                            <IconChevronRight />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn-quiet gdocs-all-btn tabular"
                        onClick={() => setMobileSheetMode("list")}
                      >
                        All ({railComments.length})
                      </button>
                    </div>
                  ) : (
                    <div className="gdocs-rail-tabs" role="tablist" aria-label="Comment status">
                      <button
                        type="button"
                        role="tab"
                        className="gdocs-rail-tab tabular"
                        aria-selected={commentFilter === "open"}
                        onClick={() => setCommentFilter("open")}
                      >
                        Open ({openCommentCount})
                      </button>
                      {resolvedComments.length > 0 && (
                        <button
                          type="button"
                          role="tab"
                          className="gdocs-rail-tab tabular"
                          aria-selected={commentFilter === "resolved"}
                          onClick={() => setCommentFilter("resolved")}
                        >
                          Resolved ({resolvedComments.length})
                        </button>
                      )}
                    </div>
                  )}
                  <div className="gdocs-rail-head-actions">
                    {isDesktopViewport && railComments.length > 1 && (
                      <div className="gdocs-stepper">
                        <button
                          type="button"
                          className="icon-btn gdocs-icon-btn"
                          aria-label="Previous comment"
                          title="Previous comment"
                          onClick={() => stepComment(-1)}
                        >
                          <IconChevronLeft />
                        </button>
                        <button
                          type="button"
                          className="icon-btn gdocs-icon-btn"
                          aria-label="Next comment"
                          title="Next comment"
                          onClick={() => stepComment(1)}
                        >
                          <IconChevronRight />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm gdocs-rail-close"
                      aria-label="Close comments"
                      onClick={() => {
                        setCommentsRailOpen(false);
                        setDraftSelection(null);
                        setEditingCommentId(null);
                      }}
                    >
                      {icons.close}
                    </button>
                  </div>
                </div>

                {isDesktopViewport && draftSelection && onCreateComment && (
                  <form
                    ref={composerCardRef}
                    className="gdocs-card gdocs-card-composer"
                    style={
                      useAnchoredMargin && anchoredPositions["__draft__"] !== undefined
                        ? { top: `${anchoredPositions["__draft__"]}px` }
                        : undefined
                    }
                    onSubmit={handleSubmitComment}
                  >
                    <label htmlFor="new-comment-input" className="visually-hidden">
                      Comment text
                    </label>
                    <textarea
                      id="new-comment-input"
                      ref={commentInputRef}
                      className="textarea gdocs-textarea"
                      rows={2}
                      required
                      placeholder="Write a comment..."
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (isImeConfirmingEnter(e)) return;
                          void submitCommentDraft();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          cancelCommentDraft();
                        }
                      }}
                    />
                    {commentError && (
                      <p className="error-text" role="alert">
                        {commentError}
                      </p>
                    )}
                    <div className="gdocs-composer-actions">
                      <button
                        type="button"
                        className="btn-quiet book-cat-btn"
                        onClick={cancelCommentDraft}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="btn btn-primary gdocs-submit-btn"
                        disabled={submittingComment || !commentBody.trim()}
                      >
                        {submittingComment ? "..." : "Comment"}
                      </button>
                    </div>
                  </form>
                )}

                {visibleRailComments.length === 0 && !(isDesktopViewport && draftSelection) ? (
                  <p className="gdocs-empty">Highlight any word or sentence to add a comment.</p>
                ) : (
                    <div className="gdocs-card-list">
                      {visibleRailComments.map((cmt) => {
                        const ch = chapters.find((c) => c.id === cmt.chapterId);
                        const isActive = activeCommentId === cmt.id || isMobileSingleThread;
                        const isEditing = editingCommentId === cmt.id;
                        const cssColor = resolveCommentCssColor(cmt.color);
                        const cardStyle: CSSProperties = {
                          ...(useAnchoredMargin && anchoredPositions[cmt.id] !== undefined
                            ? { top: `${anchoredPositions[cmt.id]}px` }
                            : {}),
                          ...(cssColor ? ({ "--comment-color": cssColor } as CSSProperties) : {}),
                        };
                        return (
                          <article
                            key={cmt.id}
                            ref={(el) => {
                              if (el) commentCardRefs.current.set(cmt.id, el);
                              else commentCardRefs.current.delete(cmt.id);
                            }}
                            className={`gdocs-card${isActive ? " gdocs-card-active" : ""}${
                              cmt.resolved ? " gdocs-card-resolved" : ""
                            }${cssColor ? " gdocs-card-colored" : ""}`}
                            style={Object.keys(cardStyle).length > 0 ? cardStyle : undefined}
                            onClick={() => {
                              if (!isMobileSingleThread) jumpToComment(cmt);
                            }}
                          >
                            <div className="gdocs-card-head">
                              <span className="gdocs-card-meta tabular">
                                {ch ? `Ch.${ch.position}` : ""}
                                {cmt.createdAt ? ` · ${formatCommentTimestamp(cmt.createdAt)}` : ""}
                              </span>
                              <div
                                className="gdocs-card-icons"
                                onClick={(ev) => ev.stopPropagation()}
                              >
                                {onUpdateComment && !isEditing && (
                                  <button
                                    type="button"
                                    className="icon-btn gdocs-icon-btn"
                                    aria-label="Edit comment"
                                    title="Edit"
                                    onClick={() => startEditComment(cmt)}
                                  >
                                    <IconEdit />
                                  </button>
                                )}
                                {onToggleCommentResolved && (
                                  <button
                                    type="button"
                                    className="icon-btn gdocs-icon-btn"
                                    aria-label={cmt.resolved ? "Reopen comment" : "Resolve comment"}
                                    title={cmt.resolved ? "Reopen" : "Resolve"}
                                    onClick={() => handleResolveToggle(cmt)}
                                  >
                                    <IconCheckSmall />
                                  </button>
                                )}
                                {canEdit && onDeleteComment && (
                                  <button
                                    type="button"
                                    className="icon-btn gdocs-icon-btn icon-btn-danger"
                                    aria-label="Delete comment"
                                    title="Delete"
                                    onClick={() => void onDeleteComment(cmt.id)}
                                  >
                                    {icons.trash}
                                  </button>
                                )}
                              </div>
                            </div>
                            <blockquote className="gdocs-quote">“{cmt.quote}”</blockquote>
                            {isEditing ? (
                              <form
                                className="gdocs-edit-form"
                                onClick={(ev) => ev.stopPropagation()}
                                onSubmit={(ev) => {
                                  ev.preventDefault();
                                  void saveEditComment(cmt.id);
                                }}
                              >
                                <label htmlFor={`edit-comment-${cmt.id}`} className="visually-hidden">
                                  Edit comment
                                </label>
                                <textarea
                                  id={`edit-comment-${cmt.id}`}
                                  className="textarea gdocs-textarea"
                                  rows={2}
                                  autoFocus
                                  value={editingBody}
                                  onChange={(ev) => setEditingBody(ev.target.value)}
                                  onKeyDown={(ev) => {
                                    if (ev.key === "Enter" && !ev.shiftKey) {
                                      ev.preventDefault();
                                      if (isImeConfirmingEnter(ev)) return;
                                      void saveEditComment(cmt.id);
                                    } else if (ev.key === "Escape") {
                                      ev.preventDefault();
                                      cancelEditComment();
                                    }
                                  }}
                                />
                                <div className="gdocs-composer-actions">
                                  <button
                                    type="button"
                                    className="btn-quiet book-cat-btn"
                                    onClick={cancelEditComment}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    className="btn btn-primary gdocs-submit-btn"
                                    disabled={savingEditId === cmt.id || !editingBody.trim()}
                                  >
                                    {savingEditId === cmt.id ? "..." : "Save"}
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <p className="gdocs-body">{cmt.body}</p>
                            )}

                            {cmt.replies && cmt.replies.length > 0 && (
                              <div
                                className="gdocs-reply-list"
                                onClick={(ev) => ev.stopPropagation()}
                              >
                                {cmt.replies.map((reply) => (
                                  <div key={reply.id} className="gdocs-reply-item">
                                    <div className="gdocs-reply-head">
                                      <span className="gdocs-card-meta tabular">
                                        {reply.authorName && reply.authorName !== "Anonymous"
                                          ? `${reply.authorName} · `
                                          : ""}
                                        {formatCommentTimestamp(reply.createdAt)}
                                      </span>
                                      {canEdit && onDeleteCommentReply && (
                                        <button
                                          type="button"
                                          className="icon-btn gdocs-reply-del icon-btn-danger"
                                          aria-label="Delete reply"
                                          title="Delete reply"
                                          onClick={() => void onDeleteCommentReply(cmt.id, reply.id)}
                                        >
                                          {icons.trash}
                                        </button>
                                      )}
                                    </div>
                                    <p className="gdocs-reply-body">{reply.body}</p>
                                  </div>
                                ))}
                              </div>
                            )}

                            {isActive && !isEditing && onReplyToComment && (
                              <form
                                className="gdocs-reply-form"
                                onClick={(ev) => ev.stopPropagation()}
                                onSubmit={(ev) => {
                                  ev.preventDefault();
                                  void submitReply(cmt.id);
                                }}
                              >
                                <label htmlFor={`reply-input-${cmt.id}`} className="visually-hidden">
                                  Reply to comment
                                </label>
                                <textarea
                                  id={`reply-input-${cmt.id}`}
                                  className="textarea gdocs-reply-input"
                                  rows={1}
                                  placeholder="Reply..."
                                  value={replyDrafts[cmt.id] ?? ""}
                                  onChange={(ev) =>
                                    setReplyDrafts((prev) => ({
                                      ...prev,
                                      [cmt.id]: ev.target.value,
                                    }))
                                  }
                                  onKeyDown={(ev) => {
                                    if (ev.key === "Enter" && !ev.shiftKey) {
                                      ev.preventDefault();
                                      if (isImeConfirmingEnter(ev)) return;
                                      void submitReply(cmt.id);
                                    } else if (ev.key === "Escape") {
                                      ev.preventDefault();
                                      (ev.currentTarget as HTMLTextAreaElement).blur();
                                    }
                                  }}
                                />
                                <div className="gdocs-composer-actions">
                                  <button
                                    type="submit"
                                    className="btn btn-primary gdocs-submit-btn"
                                    disabled={
                                      submittingReplyId === cmt.id ||
                                      !(replyDrafts[cmt.id] ?? "").trim()
                                    }
                                  >
                                    {submittingReplyId === cmt.id ? "..." : "Reply"}
                                  </button>
                                </div>
                              </form>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
              </aside>
            </>
          )}
        </div>
      </div>

      {/* Granular Context Inspector Modal (Series / Book / Chapter / Scene) */}
      <dialog
        ref={infoDialogRef}
        className="cost-dialog"
        aria-labelledby="director-notes-modal-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="cost-dialog-head">
          <h1 id="director-notes-modal-title">Context Inspector</h1>
          <div className="cost-dialog-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label="Close context inspector"
              onClick={() => infoDialogRef.current?.close()}
            >
              {icons.close}
            </button>
          </div>
        </div>

        <div className="inspector-tablist" role="tablist" aria-label="Context granularity">
          {(
            [
              { id: "series", label: "Series" },
              { id: "book", label: "Book & Media" },
              { id: "chapter", label: "Chapter" },
              { id: "scene", label: "Scene & Prompts" },
            ] as Array<{ id: InspectorTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`inspector-tab-${t.id}`}
              className="inspector-tab"
              aria-selected={inspectorTab === t.id}
              onClick={() => setInspectorTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="cost-dialog-content">
          {inspectorTab === "series" && (
            <div role="tabpanel" aria-labelledby="inspector-tab-series" className="inspector-panel">
              {showAuthorTools && onAssignBookSeries && (
                <div className="director-note-row">
                  <div className="director-note-head">
                    <strong>Series Membership</strong>
                    {series && onResetSeriesContext && !producingChapter && (
                      <button
                        type="button"
                        className="btn-quiet book-cat-btn"
                        onClick={() => void onResetSeriesContext(series.id, false)}
                      >
                        Reset Series Context
                      </button>
                    )}
                  </div>
                  <div className="series-assign-row">
                    <select
                      aria-label="Assign book to series"
                      className="input"
                      value={book.seriesId ?? ""}
                      onChange={(e) => {
                        const nextId = e.target.value || null;
                        void onAssignBookSeries(book.id, nextId);
                      }}
                    >
                      <option value="">Standalone book</option>
                      {allSeries.map((ser) => (
                        <option key={ser.id} value={ser.id}>
                          {ser.title}
                        </option>
                      ))}
                    </select>
                    {book.seriesId && (
                      <label className="series-pos-field">
                        <span className="series-pos-label">Book #</span>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          className="input series-pos-input tabular"
                          value={book.seriesPosition ?? 1}
                          onChange={(e) => {
                            const pos = Number(e.target.value);
                            if (Number.isFinite(pos) && pos >= 1) {
                              void onAssignBookSeries(book.id, book.seriesId, pos);
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}

              {!series ? (
                <p className="director-note-copy">
                  This book is standalone. Assign it to a series to share visual style, sonic
                  palette, recurring cast likenesses, and prior-book continuity across volumes.
                </p>
              ) : (
                <>
                  <div className="director-note-row">
                    <div className="director-note-head tabular">
                      <strong>{series.title}</strong>
                      <span>
                        Book {book.seriesPosition ?? 1} of {series.bookCount}
                      </span>
                    </div>
                    {series.synopsis && <p className="director-note-copy">{series.synopsis}</p>}
                  </div>

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>Series Art Style</strong>
                    </div>
                    <p className="director-note-copy">
                      {series.artStyle || "Not established yet (populated from Book 1 analysis)."}
                    </p>
                  </div>

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>Series Sonic Palette</strong>
                    </div>
                    <p className="director-note-copy">
                      {series.musicalPalette || "Not established yet (populated from Book 1 analysis)."}
                    </p>
                  </div>

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>Books in Series ({series.books.length})</strong>
                    </div>
                    <div className="character-id-list">
                      {series.books.map((sb) => (
                        <div key={sb.id} className="character-id-entry">
                          <div className="director-note-head tabular">
                            <strong>
                              Book {sb.seriesPosition}: {sb.title}
                              {sb.id === book.id ? " (Current)" : ""}
                            </strong>
                            <span>
                              {sb.chapterCount} {sb.chapterCount === 1 ? "chapter" : "chapters"}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {series.priorBookDigests.length > 0 && (
                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>Prior-Book Continuity Carried Forward</strong>
                      </div>
                      <div className="character-id-list">
                        {series.priorBookDigests.map((dig, idx) => (
                          <div key={idx} className="character-id-entry">
                            <p className="director-note-copy">
                              <strong>{dig.bookTitle}:</strong> {dig.storySummary}
                            </p>
                            {dig.endingTone && (
                              <p className="director-note-copy">
                                <strong>Ending Tone:</strong> {dig.endingTone}
                              </p>
                            )}
                            {dig.lastSceneTitle && (
                              <p className="director-note-copy">
                                <strong>Final Audio State:</strong> {dig.lastSceneTitle} (
                                {dig.lastSceneAudioMode ?? "score"}
                                {dig.lastSceneMood ? ` · ${dig.lastSceneMood}` : ""})
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {series.inheritedCharacters.length > 0 && (
                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>
                          Series Recurring Cast ({series.inheritedCharacters.length})
                        </strong>
                      </div>
                      <div className="character-id-list">
                        {series.inheritedCharacters.map((ch) => {
                          const hasRef = ch.states.some((st) => Boolean(st.referenceImageFilename));
                          return (
                            <div key={`${ch.bookId}-${ch.id}`} className="character-id-entry">
                              <p className="director-note-copy">
                                <strong>{ch.name}</strong>{" "}
                                <span className="character-id-code">
                                  ({ch.bookId === book.id ? "This book" : "Inherited"}
                                  {hasRef ? " · Portrait locked" : ""})
                                </span>
                                : {ch.visualProfile}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {inspectorTab === "book" && (
            <div role="tabpanel" aria-labelledby="inspector-tab-book" className="inspector-panel">
              <div className="director-note-row">
                <div className="director-note-head tabular">
                  <strong>{book.title}</strong>
                  <span>
                    {book.readingWpm} WPM · {chapters.length}{" "}
                    {chapters.length === 1 ? "chapter" : "chapters"}
                    {canEdit && book.totalCostUsd > 0 ? ` · ${formatUsd(book.totalCostUsd)}` : ""}
                  </span>
                </div>
                {book.synopsis && <p className="director-note-copy">{book.synopsis}</p>}
                {showAuthorTools && !producingChapter && (
                  <div className="inspector-inline-actions">
                    <button
                      type="button"
                      className="btn-quiet book-cat-btn"
                      onClick={() => void onResetBookContext(false)}
                    >
                      Reset Book Context
                    </button>
                    <button
                      type="button"
                      className="btn-quiet book-cat-btn"
                      onClick={() => {
                        infoDialogRef.current?.close();
                        void onResetBookContext(true);
                      }}
                    >
                      Reset &amp; Rebuild
                    </button>
                  </div>
                )}
              </div>

              <div className="director-note-row">
                <div className="director-note-head">
                  <strong>Book Art Style</strong>
                </div>
                <p className="director-note-copy">
                  {book.artStyle ||
                    (series?.artStyle ? `Inherited from series: ${series.artStyle}` : "None yet.")}
                </p>
              </div>

              <div className="director-note-row">
                <div className="director-note-head">
                  <strong>Book Sonic Palette</strong>
                </div>
                <p className="director-note-copy">
                  {book.musicalPalette ||
                    (series?.musicalPalette
                      ? `Inherited from series: ${series.musicalPalette}`
                      : "None yet.")}
                </p>
              </div>

              <div className="director-note-row">
                <div className="director-note-head">
                  <strong>Cast Visual Identities ({book.characters.length})</strong>
                </div>
                {book.characters.length === 0 ? (
                  <p className="director-note-copy">No recurring characters tracked for this book.</p>
                ) : (
                  <div className="character-id-list">
                    {book.characters.map((ch) => (
                      <div key={ch.id} className="character-id-entry">
                        <p className="director-note-copy">
                          <strong>{ch.name}</strong>{" "}
                          <span className="character-id-code">({ch.id})</span>: {ch.visualProfile}
                        </p>
                        {ch.states && ch.states.length > 0 && (
                          <div className="character-state-timeline">
                            {ch.states.map((st) => (
                              <p key={st.id} className="director-note-copy character-state-line">
                                <span className="character-id-code">
                                  Ch.{st.chapterPosition} Sc.{st.scenePosition} · {st.stateLabel}
                                  {st.referenceImageFilename ? " · Portrait Anchor" : ""}
                                </span>
                                {st.appearanceDelta ? `: ${st.appearanceDelta}` : ""}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="director-note-row">
                <div className="director-note-head">
                  <strong>Visual Media ({visualMediaItems.length})</strong>
                </div>
                {visualMediaItems.length === 0 ? (
                  <p className="director-note-copy">No visual illustrations assigned in this book.</p>
                ) : (
                  <div className="visual-media-list">
                    {visualMediaItems.map(({ chapter: vCh, scene: vSc }) => (
                      <div key={vSc.id} className="visual-media-row">
                        {vSc.imageTake ? (
                          <img
                            className="visual-media-thumb"
                            src={api.chapterSceneImageUrl(vSc.id, vSc.imageTake.id)}
                            alt={vSc.title}
                            loading="lazy"
                          />
                        ) : (
                          <div className="visual-media-thumb visual-media-placeholder">
                            {vSc.imageStatus}
                          </div>
                        )}
                        <div className="visual-media-info">
                          <div className="director-note-head tabular">
                            <strong>
                              Ch.{vCh.position} Sc.{vSc.position} · {vSc.title}
                            </strong>
                            <span>{vSc.imageFocus}</span>
                          </div>
                          {vSc.visualCue && (
                            <p className="director-note-copy">{vSc.visualCue}</p>
                          )}
                          <div className="inspector-inline-actions">
                            <button
                              type="button"
                              className="btn-quiet book-cat-btn"
                              onClick={() => openPromptModal(vCh.id, vSc, "image")}
                            >
                              Image Prompt
                            </button>
                            <button
                              type="button"
                              className="btn-quiet book-cat-btn"
                              onClick={() => openPromptModal(vCh.id, vSc, "music")}
                            >
                              Music Prompt
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === "chapter" && (
            <div role="tabpanel" aria-labelledby="inspector-tab-chapter" className="inspector-panel">
              {chapters.length > 1 && (
                <div className="field">
                  <label htmlFor="inspector-chapter-select">Inspect Chapter</label>
                  <select
                    id="inspector-chapter-select"
                    className="input"
                    value={inspectedChapter?.id ?? ""}
                    onChange={(e) => setInspectorChapterId(e.target.value)}
                  >
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        Ch.{ch.position}: {ch.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {inspectedChapter && (
                <>
                  <div className="director-note-row">
                    <div className="director-note-head tabular">
                      <strong>{inspectedChapter.title}</strong>
                      <span>
                        {inspectedChapter.scenes.length} scenes
                        {canEdit && inspectedChapter.totalCostUsd > 0
                          ? ` · ${formatUsd(inspectedChapter.totalCostUsd)}`
                          : ""}
                      </span>
                    </div>
                    {inspectedChapter.direction && (
                      <p className="director-note-copy">
                        <strong>Direction:</strong> {inspectedChapter.direction}
                      </p>
                    )}
                    <p className="director-note-copy">
                      <strong>Story Summary:</strong>{" "}
                      {inspectedChapter.storySummary || "Not recorded yet."}
                    </p>
                    <p className="director-note-copy">
                      <strong>Ending Tone (carried to next chapter):</strong>{" "}
                      {inspectedChapter.endingTone || "Not recorded yet."}
                    </p>
                  </div>

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>Scene Plan ({inspectedChapter.scenes.length})</strong>
                    </div>
                    <div className="character-id-list">
                      {inspectedChapter.scenes.map((sc) => (
                        <div key={sc.id} className="character-id-entry">
                          <div className="director-note-head tabular">
                            <strong>
                              #{sc.position} {sc.title}
                            </strong>
                            <span>
                              {audioModeBadge(sc.audioMode)}
                              {sc.audioTake?.durationSeconds
                                ? ` (${formatDuration(sc.audioTake.durationSeconds)})`
                                : ""}{" "}
                              · {sc.needsImage ? `Image (${sc.imageFocus})` : "No image"} ·{" "}
                              {sc.wordCount}w
                            </span>
                          </div>
                          {sc.shiftReason && (
                            <p className="director-note-copy">
                              <strong>Shift:</strong> {sc.shiftReason}
                            </p>
                          )}
                          {sc.audioRationale && (
                            <p className="director-note-copy">{sc.audioRationale}</p>
                          )}
                          {sc.imageRationale && (
                            <p className="director-note-copy">{sc.imageRationale}</p>
                          )}
                          <div className="inspector-inline-actions">
                            <button
                              type="button"
                              className="btn-quiet book-cat-btn"
                              onClick={() => openPromptModal(inspectedChapter.id, sc, "music")}
                            >
                              Music Prompt
                            </button>
                            {sc.needsImage && (
                              <button
                                type="button"
                                className="btn-quiet book-cat-btn"
                                onClick={() => openPromptModal(inspectedChapter.id, sc, "image")}
                              >
                                Image Prompt
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {inspectorTab === "scene" && (
            <div role="tabpanel" aria-labelledby="inspector-tab-scene" className="inspector-panel">
              {flatScenes.length > 1 && (
                <div className="field">
                  <label htmlFor="inspector-scene-select">Inspect Scene</label>
                  <select
                    id="inspector-scene-select"
                    className="input"
                    value={inspectedSceneEntry?.scene.id ?? ""}
                    onChange={(e) => setInspectorSceneId(e.target.value)}
                  >
                    {flatScenes.map(({ chapter: fCh, scene: fSc }) => (
                      <option key={fSc.id} value={fSc.id}>
                        Ch.{fCh.position} Sc.{fSc.position}: {fSc.title} ({audioModeBadge(fSc.audioMode)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {inspectedSceneEntry && (() => {
                const sc = inspectedSceneEntry.scene;
                const ch = inspectedSceneEntry.chapter;
                const musicPrompt = sc.audioTake?.prompt ?? "";
                const imagePrompt = sc.imageTake?.prompt ?? "";
                return (
                  <>
                    <div className="director-note-row">
                      <div className="director-note-head tabular">
                        <strong>
                          Ch.{ch.position} Sc.{sc.position}: {sc.title}
                        </strong>
                        <span>
                          {audioModeBadge(sc.audioMode)} · {sc.wordCount}w · target{" "}
                          {formatDuration(sc.targetSeconds)}
                        </span>
                      </div>
                      {sc.shiftReason && (
                        <p className="director-note-copy">
                          <strong>Shift Reason:</strong> {sc.shiftReason}
                        </p>
                      )}
                      {sc.audioRationale && (
                        <p className="director-note-copy">
                          <strong>Audio Rationale:</strong> {sc.audioRationale}
                        </p>
                      )}
                      {sc.imageRationale && (
                        <p className="director-note-copy">
                          <strong>Visual Rationale ({sc.needsImage ? sc.imageFocus : "skipped"}):</strong>{" "}
                          {sc.imageRationale}
                        </p>
                      )}
                    </div>

                    {sc.musicalBrief && (
                      <div className="director-note-row">
                        <div className="director-note-head">
                          <strong>Musical Brief</strong>
                        </div>
                        <dl className="brief-kv-list">
                          {sc.musicalBrief.authorTone && (
                            <div>
                              <dt>Author Tone</dt>
                              <dd>{sc.musicalBrief.authorTone}</dd>
                            </div>
                          )}
                          {sc.musicalBrief.intensity && (
                            <div>
                              <dt>Intensity</dt>
                              <dd>{sc.musicalBrief.intensity}</dd>
                            </div>
                          )}
                          <div>
                            <dt>Mood</dt>
                            <dd>{sc.musicalBrief.mood}</dd>
                          </div>
                          <div>
                            <dt>Tempo</dt>
                            <dd>{sc.musicalBrief.tempoBpm}</dd>
                          </div>
                          <div>
                            <dt>Instrumentation</dt>
                            <dd>{sc.musicalBrief.instrumentation}</dd>
                          </div>
                          {sc.musicalBrief.avoid && (
                            <div>
                              <dt>Avoid</dt>
                              <dd>{sc.musicalBrief.avoid}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    )}

                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>
                          Exact Music Prompt
                          {sc.audioTake ? ` (v${sc.audioTake.version})` : ""}
                        </strong>
                        {musicPrompt && (
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label="Copy exact music prompt"
                            title="Copy music prompt"
                            onClick={() => void handleCopyPrompt(`ins-music-${sc.id}`, musicPrompt)}
                          >
                            {copiedKey === `ins-music-${sc.id}` ? <IconCheckSmall /> : <IconCopy />}
                          </button>
                        )}
                      </div>
                      {musicPrompt ? (
                        <pre className="prompt-pre">{musicPrompt}</pre>
                      ) : (
                        <p className="director-note-copy">
                          {sc.audioMode === "silence"
                            ? "Deliberate silence: no music prompt generated."
                            : "No generated audio take yet."}
                        </p>
                      )}
                    </div>

                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>
                          Exact Image Prompt
                          {sc.imageTake ? ` (v${sc.imageTake.version} · ${sc.imageFocus})` : ""}
                        </strong>
                        {imagePrompt && (
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label="Copy exact image prompt"
                            title="Copy image prompt"
                            onClick={() => void handleCopyPrompt(`ins-img-${sc.id}`, imagePrompt)}
                          >
                            {copiedKey === `ins-img-${sc.id}` ? <IconCheckSmall /> : <IconCopy />}
                          </button>
                        )}
                      </div>
                      {imagePrompt ? (
                        <pre className="prompt-pre">{imagePrompt}</pre>
                      ) : (
                        <p className="director-note-copy">
                          {sc.needsImage
                            ? "No generated image take yet."
                            : "No closing illustration selected for this scene."}
                        </p>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      </dialog>

      {/* Focused Prompt Info Modal (triggered directly from a scene or image in Debug Mode) */}
      <dialog
        ref={promptDialogRef}
        className="cost-dialog"
        aria-labelledby="prompt-info-modal-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="cost-dialog-head">
          <h1 id="prompt-info-modal-title">
            {promptModalEntry
              ? `Ch.${promptModalEntry.chapter.position} Sc.${promptModalEntry.scene.position} · ${promptModalEntry.scene.title}`
              : "Prompt Inspector"}
          </h1>
          <div className="cost-dialog-actions">
            {promptModalEntry && (
              <button
                type="button"
                className="btn-quiet book-cat-btn"
                onClick={() =>
                  openContextInspector("scene", {
                    chapterId: promptModalEntry.chapter.id,
                    sceneId: promptModalEntry.scene.id,
                  })
                }
              >
                All Context
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Close prompt inspector"
              onClick={() => promptDialogRef.current?.close()}
            >
              {icons.close}
            </button>
          </div>
        </div>

        {promptModalEntry && promptTarget && (
          <>
            <div className="inspector-tablist" role="tablist" aria-label="Prompt type">
              <button
                type="button"
                role="tab"
                id="prompt-tab-music"
                className="inspector-tab"
                aria-selected={promptTarget.tab === "music"}
                onClick={() =>
                  setPromptTarget((prev) => (prev ? { ...prev, tab: "music" } : prev))
                }
              >
                Music Prompt
              </button>
              <button
                type="button"
                role="tab"
                id="prompt-tab-image"
                className="inspector-tab"
                aria-selected={promptTarget.tab === "image"}
                onClick={() =>
                  setPromptTarget((prev) => (prev ? { ...prev, tab: "image" } : prev))
                }
              >
                Image Prompt
              </button>
            </div>

            <div className="cost-dialog-content">
              {promptTarget.tab === "music" ? (
                <div role="tabpanel" aria-labelledby="prompt-tab-music" className="inspector-panel">
                  <div className="director-note-row">
                    <div className="director-note-head tabular">
                      <strong>
                        {audioModeBadge(promptModalEntry.scene.audioMode)}
                        {promptAudioTake?.durationSeconds
                          ? ` · ${formatDuration(promptAudioTake.durationSeconds)}`
                          : ""}
                      </strong>
                      <span>
                        {promptModalEntry.scene.wordCount}w · target{" "}
                        {formatDuration(promptModalEntry.scene.targetSeconds)}
                        {canEdit && promptAudioTake && promptAudioTake.costUsd > 0
                          ? ` · ${formatUsd(promptAudioTake.costUsd)}`
                          : ""}
                      </span>
                    </div>
                    {promptModalEntry.scene.audioRationale && (
                      <p className="director-note-copy">{promptModalEntry.scene.audioRationale}</p>
                    )}
                    {promptModalEntry.scene.audioTakes.length > 1 && (
                      <div className="inspector-inline-actions">
                        {promptModalEntry.scene.audioTakes.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className={`btn-quiet book-cat-btn${
                              promptAudioTake?.id === t.id ? " icon-btn-active" : ""
                            }`}
                            onClick={() =>
                              setPromptTarget((prev) =>
                                prev ? { ...prev, audioTakeId: t.id } : prev,
                              )
                            }
                          >
                            v{t.version}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>
                        Exact Prompt Sent to Lyria
                        {promptAudioTake ? ` (v${promptAudioTake.version})` : ""}
                      </strong>
                      {promptAudioTake?.prompt && (
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label="Copy exact music prompt"
                          title="Copy music prompt"
                          onClick={() =>
                            void handleCopyPrompt("modal-music", promptAudioTake.prompt)
                          }
                        >
                          {copiedKey === "modal-music" ? <IconCheckSmall /> : <IconCopy />}
                        </button>
                      )}
                    </div>
                    {promptAudioTake?.prompt ? (
                      <pre className="prompt-pre">{promptAudioTake.prompt}</pre>
                    ) : (
                      <p className="director-note-copy">
                        {promptModalEntry.scene.audioMode === "silence"
                          ? "Deliberate silence: no music generation call was made for this scene."
                          : "No audio take recorded for this scene yet."}
                      </p>
                    )}
                  </div>

                  {promptModalEntry.scene.musicalBrief && (
                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>Director Musical Brief</strong>
                      </div>
                      <dl className="brief-kv-list">
                        {promptModalEntry.scene.musicalBrief.authorTone && (
                          <div>
                            <dt>Author Tone</dt>
                            <dd>{promptModalEntry.scene.musicalBrief.authorTone}</dd>
                          </div>
                        )}
                        {promptModalEntry.scene.musicalBrief.intensity && (
                          <div>
                            <dt>Energy</dt>
                            <dd>{promptModalEntry.scene.musicalBrief.intensity}</dd>
                          </div>
                        )}
                        <div>
                          <dt>Mood</dt>
                          <dd>{promptModalEntry.scene.musicalBrief.mood}</dd>
                        </div>
                        <div>
                          <dt>Tempo</dt>
                          <dd>{promptModalEntry.scene.musicalBrief.tempoBpm}</dd>
                        </div>
                        <div>
                          <dt>Instruments</dt>
                          <dd>{promptModalEntry.scene.musicalBrief.instrumentation}</dd>
                        </div>
                        {promptModalEntry.scene.musicalBrief.avoid && (
                          <div>
                            <dt>Avoid</dt>
                            <dd>{promptModalEntry.scene.musicalBrief.avoid}</dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}

                  {promptAudioTake?.songPlan && (
                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>Lyria Song Plan</strong>
                      </div>
                      <div className="character-id-list">
                        {formatSongPlanLines(promptAudioTake.songPlan).map((line, i) => (
                          <p key={i} className="director-note-copy">
                            {line}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div role="tabpanel" aria-labelledby="prompt-tab-image" className="inspector-panel">
                  <div className="director-note-row">
                    <div className="director-note-head tabular">
                      <strong>
                        {promptModalEntry.scene.needsImage
                          ? `Illustration · ${promptModalEntry.scene.imageFocus}`
                          : "No Illustration Selected"}
                      </strong>
                      <span>
                        {promptImageTake ? `v${promptImageTake.version}` : promptModalEntry.scene.imageStatus}
                        {canEdit && promptImageTake && promptImageTake.costUsd > 0
                          ? ` · ${formatUsd(promptImageTake.costUsd)}`
                          : ""}
                      </span>
                    </div>
                    {promptModalEntry.scene.imageRationale && (
                      <p className="director-note-copy">{promptModalEntry.scene.imageRationale}</p>
                    )}
                    {promptModalEntry.scene.visualCue && (
                      <p className="director-note-copy">
                        <strong>Visual Cue:</strong> {promptModalEntry.scene.visualCue}
                      </p>
                    )}
                    {promptModalEntry.scene.imageTakes.length > 1 && (
                      <div className="inspector-inline-actions">
                        {promptModalEntry.scene.imageTakes.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            className={`btn-quiet book-cat-btn${
                              promptImageTake?.id === img.id ? " icon-btn-active" : ""
                            }`}
                            onClick={() =>
                              setPromptTarget((prev) =>
                                prev ? { ...prev, imageTakeId: img.id } : prev,
                              )
                            }
                          >
                            v{img.version}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {promptImageTake && (
                    <div className="artwork-frame">
                      <img
                        className="artwork-img"
                        src={api.chapterSceneImageUrl(
                          promptModalEntry.scene.id,
                          promptImageTake.id,
                        )}
                        alt={promptModalEntry.scene.title}
                      />
                    </div>
                  )}

                  {promptModalEntry.scene.characterStates.length > 0 && (
                    <div className="director-note-row">
                      <div className="director-note-head">
                        <strong>Scene Character States</strong>
                      </div>
                      <div className="character-id-list">
                        {promptModalEntry.scene.characterStates.map((st, idx) => (
                          <p key={idx} className="director-note-copy">
                            <strong>{st.name}</strong> ({st.stateLabel}): {st.appearanceDelta}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="director-note-row">
                    <div className="director-note-head">
                      <strong>
                        Exact Image Prompt
                        {promptImageTake ? ` (v${promptImageTake.version})` : ""}
                      </strong>
                      {promptImageTake?.prompt && (
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label="Copy exact image prompt"
                          title="Copy image prompt"
                          onClick={() =>
                            void handleCopyPrompt("modal-image", promptImageTake.prompt)
                          }
                        >
                          {copiedKey === "modal-image" ? <IconCheckSmall /> : <IconCopy />}
                        </button>
                      )}
                    </div>
                    {promptImageTake?.prompt ? (
                      <pre className="prompt-pre">{promptImageTake.prompt}</pre>
                    ) : (
                      <p className="director-note-copy">
                        No image generation prompt recorded for this scene.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
