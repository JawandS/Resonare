import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  computeAdaptiveCrossfadeMs,
  computeLiveWpm,
  formatDuration,
  formatUsd,
  type Book,
  type BookReadBundle,
  type Chapter,
  type ChapterScene,
  type ReadingSample,
  type SeriesSummary,
} from "../shared/types";
import { api } from "./api";
import { CrossfadeAudioEngine, type CrossfadeState } from "./crossfade";

interface ChapterReaderProps {
  book: Book;
  chapters: Chapter[];
  series?: BookReadBundle["series"];
  allSeries?: SeriesSummary[];
  focusChapterId: string | null;
  focusRequestSeq: number;
  debugMode: boolean;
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
  onSaveWpm: (wpm: number) => Promise<void>;
  onOpenAddScene: (chapterId: string) => void;
  onDeleteChapter: (chapter: Chapter) => void;
  onRetryProduction: (chapterId: string) => void;
  onResetBookContext: (reproduce: boolean) => Promise<void>;
  icons: {
    play: ReactNode;
    pause: ReactNode;
    trash: ReactNode;
    plus: ReactNode;
    info: ReactNode;
    close: ReactNode;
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

function audioModeBadge(mode: ChapterScene["audioMode"]): string {
  if (mode === "ambience") return "Ambience";
  if (mode === "silence") return "Silence";
  return "Score";
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== "* * *");
}

export function ChapterReader({
  book,
  chapters,
  series = null,
  allSeries = [],
  focusChapterId,
  focusRequestSeq,
  debugMode,
  canEdit,
  onControlsVisibleChange,
  onActiveChapterChange,
  onSelectBook,
  onAssignBookSeries,
  onResetSeriesContext,
  onSaveWpm,
  onOpenAddScene,
  onDeleteChapter,
  onRetryProduction,
  onResetBookContext,
  icons,
}: ChapterReaderProps) {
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

  const engineRef = useRef<CrossfadeAudioEngine | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const infoDialogRef = useRef<HTMLDialogElement | null>(null);
  const sceneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const chapterRefs = useRef<Map<string, HTMLElement>>(new Map());

  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  const activeAudioUrlRef = useRef<string | null>(null);
  const prevSceneWordCountRef = useRef<number | null>(null);
  const readingModeRef = useRef<boolean>(readingMode);
  const hasAnyAudioRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(false);
  const lastReportedChapterRef = useRef<string | null>(null);
  const lastScrolledSeqRef = useRef<number>(0);
  const restoredBookRef = useRef<string | null>(null);
  const sceneEnterTimeRef = useRef<number>(Date.now());
  const sceneDebounceRef = useRef<number | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const tapStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  activeSceneIdRef.current = activeSceneId;
  readingModeRef.current = readingMode;

  const activeEntry = useMemo(
    () => flatScenes.find((f) => f.scene.id === activeSceneId) ?? flatScenes[0] ?? null,
    [flatScenes, activeSceneId],
  );
  const activeScene = activeEntry?.scene ?? null;
  const activeChapter = activeEntry?.chapter ?? chapters[0] ?? null;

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
  hasAnyAudioRef.current = hasAnyAudio;

  // Close director notes modal if leaving debug mode
  useEffect(() => {
    if (!debugMode && infoDialogRef.current?.open) {
      infoDialogRef.current.close();
    }
  }, [debugMode]);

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
      } else if (saved.sceneId) {
        sceneRefs.current.get(saved.sceneId)?.scrollIntoView({ behavior: "auto", block: "start" });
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

  // Auto-hide floating audio control while scrolling down; reveal when scrolling back up or near top
  useEffect(() => {
    const getScrollTop = () => {
      const desktopPane =
        typeof window !== "undefined" &&
        window.matchMedia("(min-width: 1024px)").matches &&
        scrollContainerRef.current;
      return desktopPane && scrollContainerRef.current
        ? scrollContainerRef.current.scrollTop
        : window.scrollY || document.documentElement.scrollTop || 0;
    };

    lastScrollYRef.current = getScrollTop();

    const handleScroll = () => {
      const current = getScrollTop();
      const delta = current - lastScrollYRef.current;
      if (current < 64) {
        setControlsVisible(true);
        onControlsVisibleChange?.(true);
      } else if (delta > 16) {
        setControlsVisible(false);
        onControlsVisibleChange?.(false);
      } else if (delta < -12) {
        setControlsVisible(true);
        onControlsVisibleChange?.(true);
      }
      lastScrollYRef.current = current;
    };

    onControlsVisibleChange?.(true);
    const scrollEl = scrollContainerRef.current;
    window.addEventListener("scroll", handleScroll, { passive: true });
    scrollEl?.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      scrollEl?.removeEventListener("scroll", handleScroll);
    };
  }, [book.id, onControlsVisibleChange]);

  // Initialize Web Audio engine; start playback automatically as soon as AudioContext unlocks
  useEffect(() => {
    const engine = new CrossfadeAudioEngine(
      (state) => {
        setAudioState(state);
        if (state === "idle") {
          setReadingMode(false);
        }
      },
      () => {
        if (userPausedRef.current || readingModeRef.current || !hasAnyAudioRef.current) return;
        sceneEnterTimeRef.current = Date.now();
        void engine.playOrTransition(activeAudioUrlRef.current, 4500).then((ok) => {
          if (ok && !userPausedRef.current) {
            setReadingMode(true);
          }
        });
      },
    );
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
        userPausedRef.current = true;
        engineRef.current?.pause();
        setReadingMode(false);
      });
      navigator.mediaSession.setActionHandler("play", () => {
        userPausedRef.current = false;
        const engine = engineRef.current;
        if (!engine) return;
        engine.tryUnlock();
        void engine.playOrTransition(activeAudioUrlRef.current, 4500).then((ok) => {
          if (ok) setReadingMode(true);
        });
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

  // Tapping the reading page toggles Play/Pause; scrolling never stops audio (and auto-starts when permitted)
  useEffect(() => {
    if (!hasAnyAudio) return;

    const isInteractiveControl = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      Boolean(
        target.closest(
          ".reader-floating-dock, header, dialog, button, a, input, textarea, select",
        ),
      );

    const isProseTextTarget = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      Boolean(target.closest(".chapter-prose")) &&
      !target.closest(
        ".reader-floating-dock, header, dialog, button, a, input, textarea, select",
      );

    const handlePointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0 || !isProseTextTarget(ev.target)) {
        tapStartRef.current = null;
        return;
      }
      tapStartRef.current = { x: ev.clientX, y: ev.clientY, time: Date.now() };
    };

    const handlePointerUp = (ev: PointerEvent) => {
      const start = tapStartRef.current;
      tapStartRef.current = null;
      if (!start || !isProseTextTarget(ev.target)) return;

      const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      const elapsed = Date.now() - start.time;
      const selectedText = window.getSelection?.()?.toString().trim() ?? "";

      // Clean tap directly on reading prose -> toggle Play/Pause
      if (dist < 10 && elapsed < 400 && !selectedText) {
        const engine = engineRef.current;
        if (!engine) return;
        if (readingModeRef.current) {
          userPausedRef.current = true;
          engine.pause();
          setReadingMode(false);
        } else {
          userPausedRef.current = false;
          engine.tryUnlock();
          sceneEnterTimeRef.current = Date.now();
          void engine.playOrTransition(activeAudioUrlRef.current, 4500).then((ok) => {
            if (ok && !userPausedRef.current) {
              setReadingMode(true);
            }
          });
        }
      }
    };

    // Scroll / wheel / keydown only auto-start if not explicitly paused; never stop audio
    const handlePassiveStart = (ev: Event) => {
      if (userPausedRef.current || readingModeRef.current || !hasAnyAudioRef.current) return;
      if (isInteractiveControl(ev.target)) return;
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.tryUnlock()) {
        sceneEnterTimeRef.current = Date.now();
        void engine.playOrTransition(activeAudioUrlRef.current, 4500).then((ok) => {
          if (ok && !userPausedRef.current) {
            setReadingMode(true);
          }
        });
      }
    };

    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointerup", handlePointerUp, { passive: true });
    window.addEventListener("keydown", handlePassiveStart, { passive: true });
    window.addEventListener("wheel", handlePassiveStart, { passive: true });
    window.addEventListener("scroll", handlePassiveStart, { passive: true });
    const scrollEl = scrollContainerRef.current;
    scrollEl?.addEventListener("scroll", handlePassiveStart, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("keydown", handlePassiveStart);
      window.removeEventListener("wheel", handlePassiveStart);
      window.removeEventListener("scroll", handlePassiveStart);
      scrollEl?.removeEventListener("scroll", handlePassiveStart);
    };
  }, [hasAnyAudio]);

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
    const engine = engineRef.current;
    if (!engine) return;
    if (readingMode) {
      userPausedRef.current = true;
      engine.pause();
      setReadingMode(false);
    } else {
      userPausedRef.current = false;
      engine.tryUnlock();
      sceneEnterTimeRef.current = Date.now();
      const ok = await engine.playOrTransition(activeAudioUrl, 4500);
      if (ok) {
        setReadingMode(true);
      }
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
  const showAuthorTools = debugMode && canEdit;
  const dockVisible = controlsVisible || debugMode;

  return (
    <div className="chapter-workspace">
      {/* Auto-hiding Floating Play/Pause Control (anchored rightmost so Play/Pause never shifts in Debug Mode) */}
      {(hasAnyAudio || debugMode) && (
        <div
          className={`reader-floating-dock${dockVisible ? "" : " reader-floating-dock-hidden"}`}
          aria-hidden={!dockVisible}
        >
          {debugMode && (
            <button
              type="button"
              className="icon-btn reader-fab"
              aria-label="Open director notes and cast visual identities"
              title="Director notes & cast visual identities"
              tabIndex={dockVisible ? 0 : -1}
              onClick={() => infoDialogRef.current?.showModal()}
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

          {debugMode && activeChapter && activeScene && (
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
        </div>
      )}

      {/* Live Automated Production Progress Strip (Debug Mode only) */}
      {debugMode && producingChapter && (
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
      <div className="chapter-scroll" ref={scrollContainerRef}>
        <article className="chapter-reading-column">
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
                  <h1 className="chapter-title">{ch.title}</h1>
                  {debugMode && (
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

                {debugMode && ch.status === "failed" && (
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
                    {splitParagraphs(ch.rawText).map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>
                ) : (
                  <div className="chapter-scenes-flow">
                    {ch.scenes.map((scene, idx) => {
                      const paragraphs = splitParagraphs(scene.excerpt);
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

                          <div className="chapter-prose">
                            {paragraphs.map((p, pIdx) => (
                              <p key={pIdx}>{p}</p>
                            ))}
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
      </div>

      {/* Real Modal Dialog for Debug Director Notes & Cast Identities */}
      <dialog
        ref={infoDialogRef}
        className="cost-dialog"
        aria-labelledby="director-notes-modal-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="cost-dialog-head">
          <h1 id="director-notes-modal-title">{book.title} · Debug Notes</h1>
          <div className="cost-dialog-actions">
            {showAuthorTools && !producingChapter && (
              <>
                <button
                  type="button"
                  className="btn-quiet"
                  onClick={() => {
                    void onResetBookContext(false);
                  }}
                >
                  Reset Context
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    infoDialogRef.current?.close();
                    void onResetBookContext(true);
                  }}
                >
                  Reset &amp; Rebuild
                </button>
              </>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Close debug notes"
              onClick={() => infoDialogRef.current?.close()}
            >
              {icons.close}
            </button>
          </div>
        </div>
        <div className="cost-dialog-content">
          {showAuthorTools && onAssignBookSeries && (
            <div className="director-note-row">
              <div className="director-note-head">
                <strong>Series</strong>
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
              {series?.artStyle && (
                <p className="director-note-copy">
                  <strong>Series Art Style:</strong> {series.artStyle}
                </p>
              )}
              {series?.musicalPalette && (
                <p className="director-note-copy">
                  <strong>Series Sonic Palette:</strong> {series.musicalPalette}
                </p>
              )}
            </div>
          )}
          {book.artStyle && (
            <div className="director-note-row">
              <div className="director-note-head">
                <strong>Book Art Style</strong>
              </div>
              <p className="director-note-copy">{book.artStyle}</p>
            </div>
          )}
          {book.musicalPalette && (
            <div className="director-note-row">
              <div className="director-note-head">
                <strong>Book Sonic Palette</strong>
              </div>
              <p className="director-note-copy">{book.musicalPalette}</p>
            </div>
          )}
          {book.characters.length > 0 && (
            <div className="director-note-row">
              <div className="director-note-head">
                <strong>Cast Visual Identities ({book.characters.length})</strong>
              </div>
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
                            </span>
                            {st.appearanceDelta ? `: ${st.appearanceDelta}` : ""}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {chapters.map((ch) => (
            <div key={ch.id} className="director-note-row">
              <div className="director-note-head tabular">
                <strong>{ch.title}</strong>
                <span>
                  {ch.scenes.length} scenes
                  {canEdit && ch.totalCostUsd > 0 ? ` · ${formatUsd(ch.totalCostUsd)}` : ""}
                </span>
              </div>
              {ch.scenes.map((sc) => (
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
                      · {sc.needsImage ? `Image (${sc.imageFocus})` : "No image"} · {sc.wordCount}w
                    </span>
                  </div>
                  {sc.audioRationale && <p className="director-note-copy">{sc.audioRationale}</p>}
                  {sc.imageRationale && <p className="director-note-copy">{sc.imageRationale}</p>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </dialog>
    </div>
  );
}
