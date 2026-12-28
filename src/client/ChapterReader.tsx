import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  computeLiveWpm,
  formatDuration,
  formatUsd,
  type Chapter,
  type ChapterScene,
  type ReadingSample,
} from "../shared/types";
import { api } from "./api";
import { CrossfadeAudioEngine, type CrossfadeState } from "./crossfade";

interface ChapterReaderProps {
  chapter: Chapter;
  canEdit: boolean;
  onSaveWpm: (wpm: number) => Promise<void>;
  onOpenAddScene: () => void;
  onDeleteChapter: () => void;
  onRetryProduction: () => void;
  icons: {
    play: ReactNode;
    pause: ReactNode;
    volumeOn: ReactNode;
    volumeOff: ReactNode;
    trash: ReactNode;
    plus: ReactNode;
    info: ReactNode;
  };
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
  chapter,
  canEdit,
  onSaveWpm,
  onOpenAddScene,
  onDeleteChapter,
  onRetryProduction,
  icons,
}: ChapterReaderProps) {
  const [readingMode, setReadingMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioState, setAudioState] = useState<CrossfadeState>("idle");
  const [activeSceneId, setActiveSceneId] = useState<string | null>(chapter.scenes[0]?.id ?? null);
  const [showDirectorNotes, setShowDirectorNotes] = useState(false);
  const [samples, setSamples] = useState<ReadingSample[]>([]);
  const [savingWpm, setSavingWpm] = useState(false);
  const [savedWpm, setSavedWpm] = useState<number | null>(null);

  const engineRef = useRef<CrossfadeAudioEngine | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sceneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  const sceneEnterTimeRef = useRef<number>(Date.now());
  const userPausedRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const sceneDebounceRef = useRef<number | null>(null);
  activeSceneIdRef.current = activeSceneId;

  // Reset active scene & samples when switching chapters
  useEffect(() => {
    setActiveSceneId(chapter.scenes[0]?.id ?? null);
    setSamples([]);
    setSavedWpm(null);
    setReadingMode(false);
    userPausedRef.current = false;
    sceneEnterTimeRef.current = Date.now();
    if (sceneDebounceRef.current !== null) {
      window.clearTimeout(sceneDebounceRef.current);
      sceneDebounceRef.current = null;
    }
    engineRef.current?.pause();
  }, [chapter.id]);

  // Keep activeSceneId valid once scenes arrive from automated production
  useEffect(() => {
    if (!activeSceneId && chapter.scenes.length > 0) {
      setActiveSceneId(chapter.scenes[0].id);
    }
  }, [activeSceneId, chapter.scenes]);

  useEffect(() => {
    const engine = new CrossfadeAudioEngine((state) => setAudioState(state));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const activeScene = useMemo(
    () => chapter.scenes.find((s) => s.id === activeSceneId) ?? chapter.scenes[0] ?? null,
    [chapter.scenes, activeSceneId],
  );

  const activeAudioUrl = useMemo(() => {
    if (!activeScene || activeScene.audioMode === "silence" || !activeScene.audioTake) {
      return null;
    }
    return api.chapterSceneAudioUrl(activeScene.id, activeScene.audioTake.id);
  }, [activeScene]);

  const hasAnyAudio = useMemo(
    () => chapter.scenes.some((s) => s.audioMode !== "silence" && Boolean(s.audioTake)),
    [chapter.scenes],
  );

  // Preload chapter audio files so scene transitions crossfade with zero buffer gap
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const urls = chapter.scenes
      .filter((s) => s.audioMode !== "silence" && Boolean(s.audioTake))
      .map((s) => api.chapterSceneAudioUrl(s.id, s.audioTake!.id));
    engine.preload(urls);
  }, [chapter.scenes]);

  // Auto-start seamless reading playback on the reader's first interaction with the page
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
      setReadingMode(true);
      void engine.playOrTransition(activeAudioUrl, 4500).then((ok) => {
        startingRef.current = false;
        if (!ok) {
          setReadingMode(false);
        }
      });
    };

    window.addEventListener("pointerdown", handleFirstInteraction, { passive: true });
    window.addEventListener("touchstart", handleFirstInteraction, { passive: true });
    window.addEventListener("keydown", handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", handleFirstInteraction);
      window.removeEventListener("touchstart", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
  }, [readingMode, hasAnyAudio, activeAudioUrl]);

  // Smooth Web Audio equal-power + filter crossfade whenever the reader crosses into a new scene
  useEffect(() => {
    if (!readingMode || !engineRef.current) return;
    void engineRef.current.playOrTransition(activeAudioUrl, 4500);
  }, [readingMode, activeAudioUrl]);

  // Continuous reading scroll observer with gentle settle debounce so fast scroll never stutters
  useEffect(() => {
    if (chapter.scenes.length === 0) return;
    const root = scrollContainerRef.current;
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
            const prevScene = chapter.scenes.find((s) => s.id === activeSceneIdRef.current);
            const now = Date.now();
            if (readingMode && prevScene) {
              setSamples((prev) => [
                ...prev.slice(-11),
                { words: prevScene.wordCount, durationMs: now - sceneEnterTimeRef.current },
              ]);
            }
            sceneEnterTimeRef.current = now;
            setActiveSceneId(nextId);
          }, 300);
        }
      },
      {
        root: root && root.scrollHeight > root.clientHeight ? root : null,
        rootMargin: "-20% 0px -45% 0px",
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
  }, [chapter.scenes, readingMode]);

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
      setReadingMode(true);
      const ok = await engine.playOrTransition(activeAudioUrl, 4500);
      if (!ok) {
        setReadingMode(false);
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

  const isProducing = chapter.status === "analyzing" || chapter.status === "producing";

  return (
    <div className="chapter-workspace">
      {/* Single-Row Sticky Reading Mode Audio Bar */}
      <div className="reader-sticky-bar">
        <button
          type="button"
          className={`btn reader-play-btn${readingMode ? " btn-primary" : ""}`}
          disabled={!hasAnyAudio && chapter.scenes.length === 0}
          onClick={() => void toggleReadingMode()}
        >
          {readingMode ? icons.pause : icons.play}
          <span>{readingMode ? "Pause" : "Read"}</span>
        </button>

        <div className="reader-sticky-meta tabular">
          {activeScene ? (
            <span className="reader-active-cue">
              {audioState === "blending" ? (
                <span className="status-live">Blending...</span>
              ) : (
                <>
                  <span>
                    {activeScene.position}/{chapter.scenes.length}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className={readingMode && activeScene.audioTake ? "status-live" : ""}>
                    {audioModeBadge(activeScene.audioMode)}
                  </span>
                </>
              )}
              <span aria-hidden="true"> · </span>
              <span>{liveWpm ? `${liveWpm}` : `${chapter.readingWpm}`} WPM</span>
            </span>
          ) : (
            <span>{chapter.readingWpm} WPM</span>
          )}
          {canEdit && liveWpm && liveWpm !== savedWpm && liveWpm !== chapter.readingWpm && (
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
            className={`icon-btn${showDirectorNotes ? " icon-btn-active" : ""}`}
            aria-label="Toggle chapter notes and cast visual IDs"
            aria-pressed={showDirectorNotes}
            title="Director notes & cast visual IDs"
            onClick={() => setShowDirectorNotes((prev) => !prev)}
          >
            {icons.info}
          </button>
        </div>
      </div>

      {/* Automated Production Progress Banner */}
      {isProducing && (
        <div className="production-strip tabular" role="status" aria-live="polite">
          <span className="status-label status-live">
            <span className="status-dot" aria-hidden="true" />
            {chapter.progressLabel || "Automatically producing chapter..."}
          </span>
          {chapter.scenes.length > 0 && (
            <span className="production-counts">
              {chapter.scenes.filter((s) => s.audioStatus === "ready" || s.audioStatus === "skipped").length}
              /{chapter.scenes.length} audio ·{" "}
              {chapter.scenes.filter((s) => s.imageStatus === "ready" || s.imageStatus === "skipped").length}
              /{chapter.scenes.length} visuals
            </span>
          )}
        </div>
      )}

      {chapter.status === "failed" && (
        <div className="production-strip production-strip-error" role="alert">
          <span className="status-label status-error">
            {chapter.lastError || "Automated production interrupted."}
          </span>
          {canEdit && (
            <button type="button" className="btn-quiet" onClick={onRetryProduction}>
              Resume
            </button>
          )}
        </div>
      )}

      {/* Continuous Scrollable Reading Surface */}
      <div className="chapter-scroll" ref={scrollContainerRef}>
        <article className="chapter-reading-column">
          <header className="chapter-title-header">
            <div className="chapter-title-top">
              <div className="chapter-book-kicker">{chapter.bookTitle}</div>
              {canEdit && (
                <div className="chapter-header-actions">
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label="Append scene to chapter"
                    title="Add scene to chapter"
                    disabled={isProducing}
                    onClick={onOpenAddScene}
                  >
                    {icons.plus}
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm icon-btn-danger"
                    aria-label="Delete chapter"
                    title="Delete chapter"
                    disabled={isProducing}
                    onClick={onDeleteChapter}
                  >
                    {icons.trash}
                  </button>
                </div>
              )}
            </div>
            <h1 className="chapter-title">{chapter.title}</h1>
            <div className="chapter-submeta tabular">
              <span>{chapter.scenes.length} {chapter.scenes.length === 1 ? "scene" : "scenes"}</span>
              <span aria-hidden="true">·</span>
              <span>{chapter.readingWpm} WPM</span>
              {canEdit && chapter.totalCostUsd > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatUsd(chapter.totalCostUsd)}</span>
                </>
              )}
            </div>
          </header>

          {showDirectorNotes && (chapter.scenes.length > 0 || chapter.artStyle || chapter.characters.length > 0) && (
            <section className="director-notes-panel" aria-label="Automated scene breakdown and visual bible">
              {chapter.artStyle && (
                <div className="director-note-row">
                  <div className="director-note-head">
                    <strong>Book Art Style</strong>
                  </div>
                  <p className="director-note-copy">{chapter.artStyle}</p>
                </div>
              )}
              {chapter.characters.length > 0 && (
                <div className="director-note-row">
                  <div className="director-note-head">
                    <strong>Cast Visual Identities ({chapter.characters.length})</strong>
                  </div>
                  <div className="character-id-list">
                    {chapter.characters.map((ch) => (
                      <div key={ch.id} className="character-id-entry">
                        <p className="director-note-copy">
                          <strong>{ch.name}</strong> <span className="character-id-code">({ch.id})</span>: {ch.visualProfile}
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
              {chapter.scenes.map((sc) => (
                <div key={sc.id} className="director-note-row">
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
            </section>
          )}

          {chapter.scenes.length === 0 ? (
            <div className="chapter-prose">
              {splitParagraphs(chapter.rawText).map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
          ) : (
            <div className="chapter-scenes-flow">
              {chapter.scenes.map((scene, idx) => {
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

                    {/* End-of-Scene Image (displayed ONLY when this scene decided it needs an image) */}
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
        </article>
      </div>
    </div>
  );
}
