import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  computeLiveWpm,
  formatDuration,
  formatUsd,
  type Book,
  type Chapter,
  type ChapterScene,
  type ReadingSample,
} from "../shared/types";
import { api } from "./api";
import { CrossfadeAudioEngine, type CrossfadeState } from "./crossfade";

interface ChapterReaderProps {
  book: Book;
  chapters: Chapter[];
  focusChapterId: string | null;
  focusRequestSeq: number;
  canEdit: boolean;
  onActiveChapterChange?: (chapterId: string) => void;
  onSaveWpm: (wpm: number) => Promise<void>;
  onOpenAddScene: (chapterId: string) => void;
  onDeleteChapter: (chapter: Chapter) => void;
  onRetryProduction: (chapterId: string) => void;
  onCopyShareLink: (chapterId: string) => Promise<boolean>;
  icons: {
    play: ReactNode;
    pause: ReactNode;
    volumeOn: ReactNode;
    volumeOff: ReactNode;
    trash: ReactNode;
    plus: ReactNode;
    info: ReactNode;
    link: ReactNode;
    check: ReactNode;
  };
}

interface FlattenedScene {
  chapter: Chapter;
  scene: ChapterScene;
  globalIndex: number;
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
  focusChapterId,
  focusRequestSeq,
  canEdit,
  onActiveChapterChange,
  onSaveWpm,
  onOpenAddScene,
  onDeleteChapter,
  onRetryProduction,
  onCopyShareLink,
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
  const [muted, setMuted] = useState(false);
  const [audioState, setAudioState] = useState<CrossfadeState>("idle");
  const [activeSceneId, setActiveSceneId] = useState<string | null>(
    flatScenes[0]?.scene.id ?? null,
  );
  const [showDirectorNotes, setShowDirectorNotes] = useState(false);
  const [samples, setSamples] = useState<ReadingSample[]>([]);
  const [savingWpm, setSavingWpm] = useState(false);
  const [savedWpm, setSavedWpm] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const engineRef = useRef<CrossfadeAudioEngine | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sceneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const chapterRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  const lastReportedChapterRef = useRef<string | null>(null);
  const lastScrolledSeqRef = useRef<number>(0);
  const sceneEnterTimeRef = useRef<number>(Date.now());
  const userPausedRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const sceneDebounceRef = useRef<number | null>(null);
  activeSceneIdRef.current = activeSceneId;

  // Reset reader state only when switching to a different book
  useEffect(() => {
    setActiveSceneId(flatScenes[0]?.scene.id ?? null);
    setSamples([]);
    setSavedWpm(null);
    setReadingMode(false);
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

  // Keep activeSceneId valid once scenes arrive from automated production
  useEffect(() => {
    if ((!activeSceneId || !flatScenes.some((f) => f.scene.id === activeSceneId)) && flatScenes.length > 0) {
      setActiveSceneId(flatScenes[0].scene.id);
    }
  }, [activeSceneId, flatScenes]);

  // Scroll cleanly ONLY when the user explicitly requests a chapter jump (sidebar click or non-first deep link)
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

  const activeEntry = useMemo(
    () => flatScenes.find((f) => f.scene.id === activeSceneId) ?? flatScenes[0] ?? null,
    [flatScenes, activeSceneId],
  );
  const activeScene = activeEntry?.scene ?? null;
  const activeChapter = activeEntry?.chapter ?? chapters[0] ?? null;

  // Keep sidebar highlight & URL query synced as the reader scrolls across chapters
  useEffect(() => {
    if (!activeChapter) return;
    if (lastReportedChapterRef.current !== activeChapter.id) {
      lastReportedChapterRef.current = activeChapter.id;
      onActiveChapterChange?.(activeChapter.id);
    }
  }, [activeChapter, onActiveChapterChange]);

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

  // Preload audio files across the book so scene & chapter transitions crossfade seamlessly
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const urls = flatScenes
      .filter((f) => f.scene.audioMode !== "silence" && Boolean(f.scene.audioTake))
      .map((f) => api.chapterSceneAudioUrl(f.scene.id, f.scene.audioTake!.id));
    engine.preload(urls);
  }, [flatScenes]);

  // Auto-start seamless reading playback on the reader's first valid activation gesture
  useEffect(() => {
    if (readingMode || userPausedRef.current || !hasAnyAudio) return;

    const handleFirstInteraction = (ev: Event) => {
      if (userPausedRef.current || startingRef.current) return;
      const target = ev.target as HTMLElement | null;
      if (target?.closest("button, a, input, textarea, select, dialog, header")) {
        return;
      }
      const engine = engineRef.current;
      if (!engine) return;
      startingRef.current = true;
      sceneEnterTimeRef.current = Date.now();
      void engine.playOrTransition(activeAudioUrl, 4500).then((ok) => {
        startingRef.current = false;
        if (ok) {
          setReadingMode(true);
        }
      });
    };

    window.addEventListener("click", handleFirstInteraction, { passive: true });
    window.addEventListener("touchend", handleFirstInteraction, { passive: true });
    window.addEventListener("keydown", handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener("click", handleFirstInteraction);
      window.removeEventListener("touchend", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
  }, [readingMode, hasAnyAudio, activeAudioUrl]);

  // Smooth Web Audio equal-power + filter crossfade whenever crossing scenes or chapters
  useEffect(() => {
    if (!readingMode || !engineRef.current) return;
    void engineRef.current.playOrTransition(activeAudioUrl, 4500);
  }, [readingMode, activeAudioUrl]);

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
          if (sceneDebounceRef.current !== null) {
            window.clearTimeout(sceneDebounceRef.current);
          }
          sceneDebounceRef.current = window.setTimeout(() => {
            sceneDebounceRef.current = null;
            if (nextId === activeSceneIdRef.current) return;
            const prevEntry = flatScenes.find((f) => f.scene.id === activeSceneIdRef.current);
            const now = Date.now();
            if (readingMode && prevEntry) {
              setSamples((prev) => [
                ...prev.slice(-11),
                { words: prevEntry.scene.wordCount, durationMs: now - sceneEnterTimeRef.current },
              ]);
            }
            sceneEnterTimeRef.current = now;
            setActiveSceneId(nextId);
          }, 300);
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
  }, [flatScenes, readingMode]);

  const toggleReadingMode = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (readingMode) {
      userPausedRef.current = true;
      engine.pause();
      setReadingMode(false);
    } else {
      userPausedRef.current = false;
      sceneEnterTimeRef.current = Date.now();
      const ok = await engine.playOrTransition(activeAudioUrl, 4500);
      if (ok) {
        setReadingMode(true);
      }
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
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

  const handleCopyShare = async () => {
    const targetId = activeChapter?.id ?? chapters[0]?.id;
    if (!targetId) return;
    const ok = await onCopyShareLink(targetId);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const producingChapter = chapters.find(
    (ch) => ch.status === "analyzing" || ch.status === "producing",
  );

  return (
    <div className="chapter-workspace">
      {/* Single-Row Sticky Reading Mode Audio Bar */}
      <div className="reader-sticky-bar">
        <button
          type="button"
          className={`btn reader-play-btn${readingMode ? " btn-primary" : ""}`}
          disabled={!hasAnyAudio && flatScenes.length === 0}
          onClick={() => void toggleReadingMode()}
        >
          {readingMode ? icons.pause : icons.play}
          <span>{readingMode ? "Pause" : "Read"}</span>
        </button>

        <div className="reader-sticky-meta tabular">
          {activeChapter && activeScene ? (
            <span className="reader-active-cue">
              {audioState === "blending" ? (
                <span className="status-live">Blending...</span>
              ) : (
                <>
                  {chapters.length > 1 && (
                    <>
                      <span>Ch.{activeChapter.position}</span>
                      <span aria-hidden="true"> · </span>
                    </>
                  )}
                  <span className={readingMode && activeScene.audioTake ? "status-live" : ""}>
                    {activeScene.position}/{activeChapter.scenes.length}
                  </span>
                </>
              )}
              <span aria-hidden="true"> · </span>
              <span>{liveWpm ? `${liveWpm}` : `${book.readingWpm}`} WPM</span>
            </span>
          ) : (
            <span>{book.readingWpm} WPM</span>
          )}
          {canEdit && liveWpm && liveWpm !== savedWpm && liveWpm !== book.readingWpm && (
            <button
              type="button"
              className="reader-save-wpm"
              disabled={savingWpm}
              onClick={() => void handleSaveLiveWpm()}
            >
              {savingWpm ? "..." : `Save ${liveWpm}`}
            </button>
          )}
        </div>

        <div className="reader-sticky-actions">
          {readingMode && hasAnyAudio && (
            <button
              type="button"
              className="icon-btn"
              aria-label={muted ? "Unmute audio" : "Mute audio"}
              onClick={toggleMute}
            >
              {muted ? icons.volumeOff : icons.volumeOn}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={copiedLink ? "Link copied" : "Copy share link"}
            title={copiedLink ? "Link copied" : "Copy share link"}
            onClick={() => void handleCopyShare()}
          >
            {copiedLink ? icons.check : icons.link}
          </button>
          <button
            type="button"
            className={`icon-btn${showDirectorNotes ? " icon-btn-active" : ""}`}
            aria-label="Toggle book notes and cast visual identities"
            aria-pressed={showDirectorNotes}
            title="Director notes & cast visual identities"
            onClick={() => setShowDirectorNotes((prev) => !prev)}
          >
            {icons.info}
          </button>
        </div>
      </div>

      {/* Live Automated Production Progress Strip */}
      {producingChapter && (
        <div className="production-strip tabular" role="status" aria-live="polite">
          <span className="status-label status-live">
            <span className="status-dot" aria-hidden="true" />
            {producingChapter.title}: {producingChapter.progressLabel || "Automatically producing..."}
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
          {showDirectorNotes && (flatScenes.length > 0 || book.artStyle || book.characters.length > 0) && (
            <section className="director-notes-panel" aria-label="Book visual bible and scene breakdown">
              {book.artStyle && (
                <div className="director-note-row">
                  <div className="director-note-head">
                    <strong>Book Art Style</strong>
                  </div>
                  <p className="director-note-copy">{book.artStyle}</p>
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
                  <div className="director-note-head">
                    <strong>{ch.title}</strong>
                    <span>{ch.scenes.length} scenes</span>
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
                          · {sc.needsImage ? `Image (${sc.imageFocus})` : "No image"} ·{" "}
                          {sc.wordCount}w
                        </span>
                      </div>
                      {sc.audioRationale && <p className="director-note-copy">{sc.audioRationale}</p>}
                      {sc.imageRationale && <p className="director-note-copy">{sc.imageRationale}</p>}
                    </div>
                  ))}
                </div>
              ))}
            </section>
          )}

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
                  <div className="chapter-title-top">
                    <div className="chapter-book-kicker">{book.title}</div>
                    {canEdit && (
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
                  <h1 className="chapter-title">{ch.title}</h1>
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
                </header>

                {ch.status === "failed" && (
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
                          onClick={() => {
                            if (readingMode && activeSceneId !== scene.id) {
                              setActiveSceneId(scene.id);
                            }
                          }}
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
        </article>
      </div>
    </div>
  );
}
