import { useMemo, useState, type ReactNode } from "react";
import {
  PRICING_SCHEDULE,
  formatDuration,
  formatUsd,
  type AudioMode,
  type Scene,
  type SceneImage,
  type SceneSegment,
  type Take,
} from "../shared/types";
import { api } from "./api";

interface StoryboardPanelProps {
  scene: Scene;
  imageMaxUsd: number;
  generatingSegmentImages: Record<string, boolean>;
  copiedTakeId: string | null;
  continuousSegmentId: string | null;
  onStartContinuous: (segmentId: string | null) => void;
  onClearSegments: () => void;
  onUpdateSegmentMode: (segmentId: string, mode: AudioMode) => void;
  onGenerateSegmentAudio: (segment: SceneSegment) => void;
  onGenerateSegmentImage: (segment: SceneSegment) => void;
  onGenerateSegmentBoth: (segment: SceneSegment) => void;
  onGenerateAll: (includeArt: boolean) => void;
  onDeleteTake: (take: Take) => void;
  onDeleteImage: (img: SceneImage) => void;
  onCopyTakeLink: (sceneId: string, take: Take) => void;
  onSelectSegmentImage: (segmentId: string, imageId: string) => void;
  renderPlayer: (props: {
    src: string;
    downloadUrl: string;
    version: number;
    autoPlay?: boolean;
    onEnded?: () => void;
  }) => ReactNode;
  icons: {
    trash: ReactNode;
    download: ReactNode;
    link: ReactNode;
    check: ReactNode;
    play: ReactNode;
    pause: ReactNode;
  };
}

function modeLabel(mode: AudioMode): string {
  if (mode === "ambience") return "Ambience";
  if (mode === "silence") return "Silence";
  return "Score";
}

export function StoryboardPanel({
  scene,
  imageMaxUsd,
  generatingSegmentImages,
  copiedTakeId,
  continuousSegmentId,
  onStartContinuous,
  onClearSegments,
  onUpdateSegmentMode,
  onGenerateSegmentAudio,
  onGenerateSegmentImage,
  onGenerateSegmentBoth,
  onGenerateAll,
  onDeleteTake,
  onDeleteImage,
  onCopyTakeLink,
  onSelectSegmentImage,
  renderPlayer,
  icons,
}: StoryboardPanelProps) {
  const [selectedTakes, setSelectedTakes] = useState<Record<string, string>>({});
  const [selectedImages, setSelectedImages] = useState<Record<string, string>>({});

  const summary = useMemo(() => {
    let scoreCount = 0;
    let ambienceCount = 0;
    let silenceCount = 0;
    let pendingAudio = 0;
    let pendingArt = 0;
    let playableIds: string[] = [];

    for (const seg of scene.segments) {
      if (seg.audioMode === "score") scoreCount += 1;
      else if (seg.audioMode === "ambience") ambienceCount += 1;
      else silenceCount += 1;

      if (seg.audioMode !== "silence" && seg.takes.length === 0) {
        pendingAudio += 1;
      }
      if (seg.images.length === 0) {
        pendingArt += 1;
      }
      if (seg.takes.length > 0) {
        playableIds.push(seg.id);
      }
    }

    const audioCost = pendingAudio * PRICING_SCHEDULE.lyriaPerSongUsd;
    const artCost = pendingArt * imageMaxUsd;
    return {
      scoreCount,
      ambienceCount,
      silenceCount,
      pendingAudio,
      pendingArt,
      audioCost,
      artCost,
      playableIds,
    };
  }, [scene.segments, imageMaxUsd]);

  const anyGenerating = scene.segments.some((s) => s.status === "generating");

  const handleTrackEnded = (currentSegId: string) => {
    if (continuousSegmentId !== currentSegId) return;
    const idx = summary.playableIds.indexOf(currentSegId);
    if (idx >= 0 && idx + 1 < summary.playableIds.length) {
      onStartContinuous(summary.playableIds[idx + 1]);
    } else {
      onStartContinuous(null);
    }
  };

  return (
    <section className="storyboard-section" aria-labelledby="storyboard-heading">
      <div className="section-header">
        <h2 id="storyboard-heading">Storyboard ({scene.segments.length} beats)</h2>
        <div className="takes-actions">
          {summary.playableIds.length > 0 && (
            <button
              type="button"
              className="btn-quiet tabular"
              onClick={() =>
                onStartContinuous(continuousSegmentId ? null : summary.playableIds[0])
              }
            >
              {continuousSegmentId ? "Stop Sequence" : "Play All"}
            </button>
          )}
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            aria-label="Clear thematic split"
            title="Clear thematic split"
            disabled={anyGenerating}
            onClick={onClearSegments}
          >
            {icons.trash}
          </button>
        </div>
      </div>

      <div className="cost-preview-bar tabular">
        <span>
          <strong>{summary.scoreCount} Score</strong> ·{" "}
          <strong>{summary.ambienceCount} Ambience</strong> ·{" "}
          <strong>{summary.silenceCount} Silence</strong>
        </span>
        <span>
          Remaining: Audio {formatUsd(summary.audioCost)} · Art ≤ {formatUsd(summary.artCost)}
        </span>
      </div>

      {(summary.pendingAudio > 0 || summary.pendingArt > 0) && (
        <div className="action-row">
          {summary.pendingAudio > 0 && (
            <button
              type="button"
              className="btn tabular"
              disabled={anyGenerating}
              onClick={() => onGenerateAll(false)}
            >
              Generate All Audio ({formatUsd(summary.audioCost)})
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary tabular"
            disabled={anyGenerating}
            onClick={() => onGenerateAll(true)}
          >
            Generate All + Art (≤ {formatUsd(summary.audioCost + summary.artCost)})
          </button>
        </div>
      )}

      <div className="storyboard-list">
        {scene.segments.map((seg) => {
          const activeTake =
            seg.takes.find((t) => t.id === selectedTakes[seg.id]) ??
            seg.takes.find((t) => t.id === seg.activeTakeId) ??
            seg.takes.at(-1) ??
            null;
          const activeImg =
            seg.images.find((i) => i.id === selectedImages[seg.id]) ??
            seg.images.find((i) => i.id === seg.activeImageId) ??
            seg.images.at(-1) ??
            null;
          const isImgLoading = Boolean(generatingSegmentImages[seg.id]);
          const isSegGenerating = seg.status === "generating";
          const isPlayingSequence = continuousSegmentId === seg.id;

          return (
            <article
              key={seg.id}
              className={`beat-card${isPlayingSequence ? " beat-card-playing" : ""}`}
            >
              <div className="beat-header">
                <div className="beat-title-group">
                  <h3 className="beat-title">
                    <span className="beat-num tabular">#{seg.position}</span> {seg.title}
                  </h3>
                  <span className="beat-meta tabular">
                    {seg.wordCount}w · ~{formatDuration(seg.targetSeconds)} ·{" "}
                    <span className={seg.audioMode === "silence" ? "" : "status-live"}>
                      {modeLabel(seg.audioMode)}
                    </span>
                    {isSegGenerating && <span className="status-live"> · Generating...</span>}
                  </span>
                </div>
              </div>

              {seg.shiftReason && <p className="beat-note">{seg.shiftReason}</p>}
              {seg.audioRationale && <p className="beat-rationale">{seg.audioRationale}</p>}
              {seg.status === "failed" && seg.lastError && (
                <p className="error-text">{seg.lastError}</p>
              )}

              <div
                className="radio-row radio-row-three"
                role="radiogroup"
                aria-label={`Audio mode for beat ${seg.position}`}
              >
                {(["score", "ambience", "silence"] as AudioMode[]).map((mode) => (
                  <label className="radio-option radio-option-compact" key={mode}>
                    <input
                      type="radio"
                      name={`seg-mode-${seg.id}`}
                      value={mode}
                      className="visually-hidden"
                      checked={seg.audioMode === mode}
                      disabled={isSegGenerating}
                      onChange={() => onUpdateSegmentMode(seg.id, mode)}
                    />
                    <span>{modeLabel(mode)}</span>
                  </label>
                ))}
              </div>

              <div className="beat-actions">
                <button
                  type="button"
                  className="btn-quiet tabular"
                  disabled={isSegGenerating || seg.audioMode === "silence"}
                  onClick={() => onGenerateSegmentAudio(seg)}
                >
                  {isSegGenerating
                    ? "Generating..."
                    : seg.audioMode === "silence"
                      ? "Silence ($0.00)"
                      : seg.audioMode === "ambience"
                        ? `Ambience (${formatUsd(PRICING_SCHEDULE.lyriaPerSongUsd)})`
                        : `Score (${formatUsd(PRICING_SCHEDULE.lyriaPerSongUsd)})`}
                </button>
                <button
                  type="button"
                  className="btn-quiet tabular"
                  disabled={isImgLoading}
                  onClick={() => onGenerateSegmentImage(seg)}
                >
                  {isImgLoading ? "Art..." : `Art (≤ ${formatUsd(imageMaxUsd)})`}
                </button>
                {seg.audioMode !== "silence" && (
                  <button
                    type="button"
                    className="btn-quiet tabular"
                    disabled={isSegGenerating && isImgLoading}
                    onClick={() => onGenerateSegmentBoth(seg)}
                  >
                    Both
                  </button>
                )}
              </div>

              {seg.images.length > 0 && activeImg && (
                <div className="beat-media">
                  <div className="beat-media-head">
                    <div className="takes-list" role="group" aria-label={`Beat ${seg.position} artwork versions`}>
                      {seg.images.map((img, idx) => (
                        <button
                          key={img.id}
                          type="button"
                          className="take-tab tabular"
                          aria-pressed={activeImg.id === img.id}
                          onClick={() => {
                            setSelectedImages((prev) => ({ ...prev, [seg.id]: img.id }));
                            onSelectSegmentImage(seg.id, img.id);
                          }}
                        >
                          <span>v{idx + 1}</span>
                        </button>
                      ))}
                    </div>
                    <div className="takes-actions">
                      <a
                        className="icon-btn"
                        href={api.imageTakeUrl(scene.id, activeImg.id, true)}
                        download
                        aria-label={`Download beat ${seg.position} artwork`}
                        title="Download artwork"
                      >
                        {icons.download}
                      </a>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        aria-label={`Delete beat ${seg.position} artwork`}
                        title="Delete artwork"
                        disabled={isImgLoading}
                        onClick={() => onDeleteImage(activeImg)}
                      >
                        {icons.trash}
                      </button>
                    </div>
                  </div>
                  <div className="artwork-frame">
                    <img
                      className="artwork-img"
                      src={api.imageTakeUrl(scene.id, activeImg.id)}
                      alt={`Artwork for beat ${seg.position}: ${seg.title}`}
                    />
                  </div>
                </div>
              )}

              {seg.takes.length > 0 && activeTake && (
                <div className="beat-media">
                  <div className="beat-media-head">
                    <div className="takes-list" role="group" aria-label={`Beat ${seg.position} audio takes`}>
                      {seg.takes.map((t, idx) => (
                        <button
                          key={t.id}
                          type="button"
                          className="take-tab tabular"
                          aria-pressed={activeTake.id === t.id}
                          onClick={() =>
                            setSelectedTakes((prev) => ({ ...prev, [seg.id]: t.id }))
                          }
                        >
                          <span>v{idx + 1}</span>
                        </button>
                      ))}
                    </div>
                    <div className="takes-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={
                          copiedTakeId === activeTake.id
                            ? "Copied beat link"
                            : `Copy share link for beat ${seg.position}`
                        }
                        title="Copy share link"
                        onClick={() => onCopyTakeLink(scene.id, activeTake)}
                      >
                        {copiedTakeId === activeTake.id ? icons.check : icons.link}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        aria-label={`Delete beat ${seg.position} audio`}
                        title="Delete audio"
                        disabled={isSegGenerating}
                        onClick={() => onDeleteTake(activeTake)}
                      >
                        {icons.trash}
                      </button>
                    </div>
                  </div>
                  {renderPlayer({
                    src: api.audioUrl(scene.id, activeTake.id),
                    downloadUrl: api.audioUrl(scene.id, activeTake.id, true),
                    version: activeTake.version,
                    autoPlay: isPlayingSequence,
                    onEnded: () => handleTrackEnded(seg.id),
                  })}
                </div>
              )}

              <details className="beat-excerpt">
                <summary>Read Beat Excerpt</summary>
                <p className="beat-excerpt-text">{seg.excerpt}</p>
              </details>
            </article>
          );
        })}
      </div>
    </section>
  );
}
