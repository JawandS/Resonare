import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  computeLiveWpm,
  countWords,
  paginateReaderBeats,
  type ReaderBeat,
  type ReadingSample,
  type Scene,
} from "../shared/types";
import { api } from "./api";
import { CrossfadeAudioEngine, type CrossfadeState } from "./crossfade";

interface ReaderViewProps {
  scene: Scene;
  onClose: () => void;
  onSaveWpm: (wpm: number) => Promise<void>;
  icons: {
    back: ReactNode;
    play: ReactNode;
    pause: ReactNode;
    volumeOn: ReactNode;
    volumeOff: ReactNode;
  };
}

type ReaderLayout = "scroll" | "paged";

export function ReaderView({ scene, onClose, onSaveWpm, icons }: ReaderViewProps) {
  const beats: ReaderBeat[] = useMemo(() => {
    if (scene.segments.length > 0) {
      return scene.segments.map((seg) => {
        const take =
          seg.takes.find((t) => t.id === seg.activeTakeId) ?? seg.takes.at(-1) ?? null;
        const img =
          seg.images.find((i) => i.id === seg.activeImageId) ?? seg.images.at(-1) ?? null;
        return {
          id: seg.id,
          position: seg.position,
          title: seg.title,
          text: seg.excerpt,
          wordCount: seg.wordCount || countWords(seg.excerpt),
          audioMode: seg.audioMode,
          audioUrl:
            seg.audioMode === "silence" || !take ? null : api.audioUrl(scene.id, take.id),
          imageUrl: img ? api.imageTakeUrl(scene.id, img.id) : null,
        };
      });
    }

    const take =
      scene.takes.find((t) => t.id === scene.activeTakeId) ?? scene.takes.at(-1) ?? null;
    const img =
      scene.images.find((i) => i.id === scene.activeImageId) ?? scene.image ?? null;
    return [
      {
        id: scene.id,
        position: 1,
        title: scene.title,
        text: scene.sceneText,
        wordCount: countWords(scene.sceneText),
        audioMode: scene.audioMode ?? "score",
        audioUrl:
          scene.audioMode === "silence" || !take ? null : api.audioUrl(scene.id, take.id),
        imageUrl: img ? api.imageTakeUrl(scene.id, img.id) : null,
      },
    ];
  }, [scene]);

  const pages = useMemo(() => paginateReaderBeats(beats, 190), [beats]);

  const [layout, setLayout] = useState<ReaderLayout>("paged");
  const [pageIdx, setPageIdx] = useState(0);
  const [activeBeatId, setActiveBeatId] = useState<string>(beats[0]?.id ?? scene.id);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioState, setAudioState] = useState<CrossfadeState>("idle");
  const [artExpanded, setArtExpanded] = useState(false);
  const [samples, setSamples] = useState<ReadingSample[]>([]);
  const [savingWpm, setSavingWpm] = useState(false);
  const [savedWpm, setSavedWpm] = useState<number | null>(null);

  const engineRef = useRef<CrossfadeAudioEngine | null>(null);
  const enterTimeRef = useRef<number>(Date.now());
  const scrollBeatRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activeBeatIdRef = useRef<string>(activeBeatId);
  activeBeatIdRef.current = activeBeatId;

  useEffect(() => {
    const engine = new CrossfadeAudioEngine((state) => setAudioState(state));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const activeBeat = useMemo(
    () => beats.find((b) => b.id === activeBeatId) ?? beats[0] ?? null,
    [beats, activeBeatId],
  );

  // Trigger smooth crossfade whenever active beat changes while playing
  useEffect(() => {
    if (!playing || !engineRef.current || !activeBeat) return;
    void engineRef.current.playOrTransition(activeBeat.audioUrl);
  }, [activeBeat, playing]);

  // Sync active beat with current page in Paged mode
  useEffect(() => {
    if (layout !== "paged") return;
    const page = pages[pageIdx];
    if (page && page.beatId !== activeBeatId) {
      setActiveBeatId(page.beatId);
    }
  }, [layout, pageIdx, pages, activeBeatId]);

  // Observe visible beat in Scroll mode + record dwell time for WPM tracking
  useEffect(() => {
    if (layout !== "scroll") return;
    enterTimeRef.current = Date.now();
    const observer = new IntersectionObserver(
      (entries) => {
        let best: { id: string; ratio: number } | null = null;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.beatId;
          if (!id || !entry.isIntersecting) continue;
          if (!best || entry.intersectionRatio > best.ratio) {
            best = { id, ratio: entry.intersectionRatio };
          }
        }
        if (best && best.id !== activeBeatIdRef.current) {
          const prevBeat = beats.find((b) => b.id === activeBeatIdRef.current);
          const now = Date.now();
          if (prevBeat) {
            setSamples((prev) => [
              ...prev.slice(-11),
              { words: prevBeat.wordCount, durationMs: now - enterTimeRef.current },
            ]);
          }
          enterTimeRef.current = now;
          setActiveBeatId(best.id);
        }
      },
      { rootMargin: "-25% 0px -45% 0px", threshold: [0.1, 0.35, 0.6] },
    );

    for (const el of scrollBeatRefs.current.values()) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [layout, beats]);

  const liveWpm = useMemo(() => computeLiveWpm(samples), [samples]);
  const hasAnyAudio = beats.some((b) => Boolean(b.audioUrl));

  const togglePlay = async () => {
    const engine = engineRef.current;
    if (!engine || !activeBeat) return;
    if (playing) {
      engine.pause();
      setPlaying(false);
    } else {
      setPlaying(true);
      await engine.playOrTransition(activeBeat.audioUrl);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
  };

  const goPage = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(pages.length - 1, pageIdx + delta));
    if (nextIdx === pageIdx) return;
    const now = Date.now();
    const currentPage = pages[pageIdx];
    if (delta > 0 && currentPage) {
      setSamples((prev) => [
        ...prev.slice(-11),
        { words: currentPage.wordCount, durationMs: now - enterTimeRef.current },
      ]);
    }
    enterTimeRef.current = now;
    setPageIdx(nextIdx);
  };

  const handleSaveWpm = async () => {
    if (!liveWpm || savingWpm) return;
    setSavingWpm(true);
    try {
      await onSaveWpm(liveWpm);
      setSavedWpm(liveWpm);
    } finally {
      setSavingWpm(false);
    }
  };

  const currentPage = pages[pageIdx] ?? null;

  return (
    <div className="reader-root">
      <header className="masthead">
        <div className="masthead-left">
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to Studio"
            title="Back to Studio"
            onClick={onClose}
          >
            {icons.back}
          </button>
          <span className="reader-head-title">{scene.title}</span>
        </div>

        <div className="masthead-actions">
          <div className="radio-row reader-mode-toggle" role="radiogroup" aria-label="Reading layout">
            <label className="radio-option radio-option-compact">
              <input
                type="radio"
                name="readerLayout"
                value="paged"
                className="visually-hidden"
                checked={layout === "paged"}
                onChange={() => {
                  enterTimeRef.current = Date.now();
                  setLayout("paged");
                }}
              />
              <span>Paged</span>
            </label>
            <label className="radio-option radio-option-compact">
              <input
                type="radio"
                name="readerLayout"
                value="scroll"
                className="visually-hidden"
                checked={layout === "scroll"}
                onChange={() => {
                  enterTimeRef.current = Date.now();
                  setLayout("scroll");
                }}
              />
              <span>Scroll</span>
            </label>
          </div>
          {hasAnyAudio && (
            <>
              <button
                type="button"
                className="icon-btn"
                aria-label={muted ? "Unmute soundtrack" : "Mute soundtrack"}
                onClick={toggleMute}
              >
                {muted ? icons.volumeOff : icons.volumeOn}
              </button>
              <button
                type="button"
                className={`icon-btn${playing ? " icon-btn-active" : ""}`}
                aria-label={playing ? "Pause soundtrack" : "Play soundtrack"}
                onClick={() => void togglePlay()}
              >
                {playing ? icons.pause : icons.play}
              </button>
            </>
          )}
        </div>
      </header>

      <div className="reader-telemetry tabular">
        <span className="reader-beat-indicator">
          {activeBeat
            ? `${beats.length > 1 ? `#${activeBeat.position} ` : ""}${activeBeat.title} · ${
                activeBeat.audioMode === "silence"
                  ? "Silence"
                  : audioState === "blending"
                    ? "Blending..."
                    : playing
                      ? activeBeat.audioMode === "ambience"
                        ? "Ambience Playing"
                        : "Score Playing"
                      : activeBeat.audioUrl
                        ? "Ready"
                        : "No Audio"
              }`
            : "Ready"}
        </span>
        <span className="reader-wpm-group">
          <span>
            {liveWpm ? `Live ${liveWpm} WPM` : `Set ${scene.readingWpm} WPM`}
          </span>
          {liveWpm && liveWpm !== savedWpm && liveWpm !== scene.readingWpm && (
            <button
              type="button"
              className="reader-save-wpm"
              disabled={savingWpm}
              onClick={() => void handleSaveWpm()}
            >
              {savingWpm ? "Saving..." : `Save ${liveWpm}`}
            </button>
          )}
          {savedWpm !== null && savedWpm === liveWpm && (
            <span className="status-live">Saved</span>
          )}
        </span>
      </div>

      {activeBeat?.imageUrl && (
        <div className="reader-art-bar">
          <button
            type="button"
            className={`reader-art-btn${artExpanded ? " reader-art-expanded" : ""}`}
            aria-label={artExpanded ? "Collapse artwork" : "Expand artwork"}
            onClick={() => setArtExpanded((prev) => !prev)}
          >
            <img
              className="artwork-img"
              src={activeBeat.imageUrl}
              alt={`Artwork for ${activeBeat.title}`}
            />
          </button>
        </div>
      )}

      <main className="reader-body">
        {layout === "paged" && currentPage ? (
          <article className="reader-prose">
            {beats.length > 1 && (
              <div className="reader-beat-heading tabular">
                <span className="beat-num">#{currentPage.beatPosition}</span> {currentPage.beatTitle}
              </div>
            )}
            {currentPage.paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </article>
        ) : (
          <div className="reader-prose">
            {beats.map((beat) => (
              <section
                key={beat.id}
                data-beat-id={beat.id}
                ref={(el) => {
                  if (el) scrollBeatRefs.current.set(beat.id, el);
                  else scrollBeatRefs.current.delete(beat.id);
                }}
                className={`reader-scroll-beat${activeBeatId === beat.id ? " reader-scroll-beat-active" : ""}`}
              >
                {beats.length > 1 && (
                  <div className="reader-beat-heading tabular">
                    <span className="beat-num">#{beat.position}</span> {beat.title}
                  </div>
                )}
                {beat.text
                  .split(/\n\s*\n/)
                  .map((p) => p.trim())
                  .filter(Boolean)
                  .map((p, idx) => (
                    <p key={idx}>{p}</p>
                  ))}
              </section>
            ))}
          </div>
        )}
      </main>

      {layout === "paged" && pages.length > 0 && (
        <footer className="reader-pager tabular">
          <button
            type="button"
            className="btn"
            disabled={pageIdx === 0}
            onClick={() => goPage(-1)}
          >
            Prev
          </button>
          <span className="reader-page-counter">
            {pageIdx + 1} / {pages.length}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pageIdx >= pages.length - 1}
            onClick={() => goPage(1)}
          >
            Next
          </button>
        </footer>
      )}
    </div>
  );
}
