import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_MAX_SECONDS,
  DEFAULT_MIN_SECONDS,
  DEFAULT_READING_WPM,
  MAX_READING_WPM,
  MAX_TARGET_SECONDS,
  MIN_READING_WPM,
  MIN_TARGET_SECONDS,
  computeReadingAlignment,
  estimateMaxBoundCosts,
  formatDuration,
  formatUsd,
  type ApiKeyStatus,
  type AudioMode,
  type AuthStatus,
  type CostSummary,
  type FeatureFlags,
  type MusicalBrief,
  type PublicSharedTake,
  type ReferenceStorySummary,
  type Scene,
  type SceneImage,
  type SceneSegment,
  type SceneSummary,
  type Take,
  type VocalMode,
} from "../shared/types";
import { ApiError, api } from "./api";
import { ReaderView } from "./ReaderView";
import { StoryboardPanel } from "./StoryboardPanel";

function IconMenu() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 3v10m0 0-3.5-3.5M10 13l3.5-3.5M4 16h12"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconLogout() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M8 4H4v12h4M12 6l4 4-4 4M8 10h8"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconKey() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="7" cy="10" r="3.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.2 10H17M14.5 10v2.8M17 10v2" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function IconSun() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconMoon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M15.8 12.6A6.5 6.5 0 0 1 7.4 4.2a6.5 6.5 0 1 0 8.4 8.4Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconPlay() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4 2.5v11l9-5.5-9-5.5Z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M3.5 2.5h3v11h-3v-11Zm6 0h3v11h-3v-11Z" />
    </svg>
  );
}

function IconVolume({ muted }: { muted: boolean }) {
  return muted ? (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 8h3.5L11 4.5v11L6.5 12H3V8Zm10.5 0 4 4m0-4-4 4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 8h3.5L11 4.5v11L6.5 12H3V8Zm10.5-1a4.5 4.5 0 0 1 0 6m2.2-8.2a7.5 7.5 0 0 1 0 10.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconEye({ shown }: { shown: boolean }) {
  return shown ? (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5Zm7 2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 3l14 14M6.5 6.8C4.4 8 3 10 3 10s2.5 5 7 5c1.5 0 2.8-.4 3.9-1.1M9.1 5.1c.3-.1.6-.1.9-.1 4.5 0 7 5 7 5a12 12 0 0 1-1.9 2.6"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function IconLink() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M8.5 11.5 11.5 8.5M7 13l-1.25 1.25a3 3 0 0 1-4.24-4.24L4.5 7a3 3 0 0 1 4.24 0M13 7l1.25-1.25a3 3 0 0 1 4.24 4.24L15.5 13a3 3 0 0 1-4.24 0"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4.5 10.5 8.2 14.2 15.8 6.2" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconBook() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.5 4.5h5A2.5 2.5 0 0 1 11 7v9.5a2 2 0 0 0-2-2H3.5v-10Zm13 0h-5A2.5 2.5 0 0 0 9 7v9.5a2 2 0 0 1 2-2h5.5v-10Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function IconBack() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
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

function parseSharedRoute(pathname: string): { sceneId: string; takeId: string } | null {
  const match = /^\/s\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return {
      sceneId: decodeURIComponent(match[1]),
      takeId: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

function operationLabel(op: "analyze" | "generate" | "edit" | "image"): string {
  if (op === "analyze") return "Preview";
  if (op === "generate") return "Generate";
  if (op === "image") return "Artwork";
  return "Edit";
}

function formatTokenCount(count: number): string {
  if (count <= 0) return "0";
  return count.toLocaleString();
}

function pluralTakes(count: number): string {
  return `${count} ${count === 1 ? "take" : "takes"}`;
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
}

function SongPlanView({ plan }: { plan: string }) {
  const blocks = useMemo(() => {
    const lines = plan.split(/\r?\n/);
    const items: Array<
      | { kind: "heading"; text: string }
      | { kind: "quote"; text: string }
      | { kind: "cue"; text: string }
      | { kind: "paragraph"; text: string }
    > = [];

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const strippedQuote = line.replace(/^>\s?/, "");
      if (/^(is_full_song|is_instrumental|mosic|duration_secs|bpm)\s*:/i.test(strippedQuote)) {
        continue;
      }
      if (/^#{1,6}\s+/.test(line)) {
        items.push({ kind: "heading", text: line.replace(/^#{1,6}\s+/, "") });
      } else if (line.startsWith(">")) {
        const text = strippedQuote;
        const prev = items[items.length - 1];
        if (prev?.kind === "quote") {
          prev.text = `${prev.text} ${text}`;
        } else {
          items.push({ kind: "quote", text });
        }
      } else if (/^\[[^\]]+\]/.test(line)) {
        items.push({ kind: "cue", text: line });
      } else {
        items.push({ kind: "paragraph", text: line.replace(/^[-*]\s+/, "") });
      }
    }
    return items;
  }, [plan]);

  return (
    <div className="song-plan-card">
      {blocks.map((block, idx) => {
        if (block.kind === "heading") {
          return <h3 key={idx}>{block.text}</h3>;
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={idx} className="song-plan-quote">
              {renderInlineBold(block.text)}
            </blockquote>
          );
        }
        if (block.kind === "cue") {
          const match = /^(\[[^\]]+\])\s*(.*)$/.exec(block.text);
          if (match) {
            return (
              <p key={idx}>
                <span className="song-plan-cue tabular">{match[1]}</span>
                {match[2] ? ` ${match[2]}` : ""}
              </p>
            );
          }
        }
        return <p key={idx}>{renderInlineBold(block.text)}</p>;
      })}
    </div>
  );
}

function BroadsheetPlayer({
  src,
  downloadUrl,
  version,
  autoPlay,
  onDuration,
  onEnded,
}: {
  src: string;
  downloadUrl: string;
  version: number;
  autoPlay?: boolean;
  onDuration?: (seconds: number) => void;
  onEnded?: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  useEffect(() => {
    if (!autoPlay) return;
    const el = audioRef.current;
    if (el && el.paused) {
      void el.play().catch(() => {});
    }
  }, [autoPlay, src]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      await el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  const handleSeek = (value: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  return (
    <div className="transport-bar">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          onEnded?.();
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
            onDuration?.(dur);
          }
        }}
      />
      <button
        type="button"
        className="transport-btn transport-play"
        aria-label={playing ? `Pause take v${version}` : `Play take v${version}`}
        onClick={() => void togglePlay()}
      >
        {playing ? <IconPause /> : <IconPlay />}
      </button>

      <span className="transport-time tabular">
        {formatDuration(currentTime)}
        <span className="transport-time-muted"> / {duration > 0 ? formatDuration(duration) : "--:--"}</span>
      </span>

      <div className="transport-scrub">
        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.1}
          value={Math.min(currentTime, duration > 0 ? duration : 100)}
          aria-label={`Seek take v${version}`}
          disabled={duration <= 0}
          onChange={(e) => handleSeek(Number(e.target.value))}
        />
      </div>

      <button
        type="button"
        className="transport-btn transport-divider"
        aria-label={muted ? "Unmute audio" : "Mute audio"}
        aria-pressed={muted}
        onClick={toggleMute}
      >
        <IconVolume muted={muted} />
      </button>

      <a
        className="transport-btn transport-divider"
        href={downloadUrl}
        download
        aria-label={`Download take v${version} MP3`}
        title="Download MP3"
      >
        <IconDownload />
      </a>
    </div>
  );
}

function AuthGate({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={handleSubmit} aria-labelledby="auth-heading">
        <h1 id="auth-heading" className="brand">
          Resonare<span className="brand-mark">.</span>
        </h1>
        <div className="field">
          <label htmlFor="app-password">Passphrase</label>
          <div className="password-row">
            <input
              id="app-password"
              name="password"
              type={showPassword ? "text" : "password"}
              className="input"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
            />
            <button
              type="button"
              className="icon-btn"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide passphrase" : "Show passphrase"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              <IconEye shown={showPassword} />
            </button>
          </div>
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? "Signing in..." : "Enter"}
        </button>
      </form>
    </main>
  );
}

type ThemeMode = "dark" | "light";

function getInitialTheme(): ThemeMode {
  if (typeof document !== "undefined" && document.documentElement.dataset.theme === "light") {
    return "light";
  }
  return "dark";
}

function SharedTakeView({ sceneId, takeId }: { sceneId: string; takeId: string }) {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [share, setShare] = useState<PublicSharedTake | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actualAudioSeconds, setActualAudioSeconds] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getPublicSharedTake(sceneId, takeId);
        if (!cancelled) {
          setShare(res.share);
          document.title = `${res.share.sceneTitle} · v${res.share.take.version} | Resonare`;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Shared take not found.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sceneId, takeId]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("resonare-theme", next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(window.location.href);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const studioUrl = `/?scene=${encodeURIComponent(sceneId)}&take=${encodeURIComponent(takeId)}`;

  return (
    <>
      <header className="masthead">
        <div className="masthead-left">
          <a href="/" className="brand" style={{ textDecoration: "none" }}>
            Resonare<span className="brand-mark">.</span>
          </a>
          <span className="app-version tabular">v{__APP_VERSION__}</span>
        </div>
        <div className="masthead-actions">
          <a className="btn-quiet" href={studioUrl} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
            Studio
          </a>
          <button
            type="button"
            className="icon-btn"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Light theme" : "Dark theme"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </header>

      <main className="share-shell">
        {loading ? (
          <div className="share-card" aria-busy="true">
            <p className="empty-state">Loading take...</p>
          </div>
        ) : error || !share ? (
          <div className="share-card">
            <div className="share-header">
              <div className="share-title-block">
                <h1 className="share-title">Take not found</h1>
                <p className="empty-state" style={{ padding: 0 }}>
                  {error || "This link may have expired or the take was deleted."}
                </p>
              </div>
            </div>
            <div>
              <a href="/" className="btn btn-primary">
                Open Resonare
              </a>
            </div>
          </div>
        ) : (
          <article className="share-card">
            <div className="share-header">
              <div className="share-title-block">
                <h1 className="share-title">
                  {share.segmentTitle ? `${share.sceneTitle}: ${share.segmentTitle}` : share.sceneTitle}
                </h1>
                <div className="share-meta tabular">
                  <span className="share-version">v{share.take.version}</span>
                  {(actualAudioSeconds ?? share.take.durationSeconds) !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatDuration((actualAudioSeconds ?? share.take.durationSeconds)!)}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    {share.audioMode === "ambience"
                      ? "Ambience"
                      : share.vocalMode === "vocal"
                        ? "Vocal"
                        : "Instrumental"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{(share.take.byteSize / 1024 / 1024).toFixed(2)} MB</span>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={copied ? "Link copied" : "Copy share link"}
                title={copied ? "Copied" : "Copy link"}
                onClick={() => void handleCopy()}
              >
                {copied ? <IconCheck /> : <IconLink />}
              </button>
            </div>

            {/* 1. Audio */}
            <div className="player-block" style={{ borderBlockStart: 0, paddingBlockStart: 0 }}>
              <BroadsheetPlayer
                src={share.audioUrl}
                downloadUrl={share.downloadUrl}
                version={share.take.version}
                onDuration={(dur) => setActualAudioSeconds(dur)}
              />
              <div className="meta-line tabular">
                <span>48 kHz Stereo MP3</span>
                <span>{new Date(share.take.createdAt).toLocaleString()}</span>
              </div>
            </div>

            {/* 2. Image */}
            {share.imageUrl && (
              <div className="artwork-frame">
                <img
                  className="artwork-img"
                  src={share.imageUrl}
                  alt={`Artwork for ${share.sceneTitle}`}
                />
              </div>
            )}

            {/* 3. Scene */}
            {share.sceneText && (
              <section className="field" aria-labelledby="share-scene-heading">
                <h2 id="share-scene-heading" className="field-legend">
                  Scene
                </h2>
                <div className="share-scene-card">
                  <p className="share-scene-text">{share.sceneText}</p>
                </div>
              </section>
            )}

            {/* 4. Details */}
            {(share.mood || share.tempoBpm || share.instrumentation || share.take.songPlan) && (
              <section className="stack" aria-labelledby="share-details-heading">
                <h2 id="share-details-heading" className="field-legend">
                  Details
                </h2>
                {(share.mood || share.tempoBpm || share.instrumentation) && (
                  <div className="share-brief-grid">
                    {share.mood && (
                      <div className="share-brief-item">
                        <span className="share-brief-label">Mood</span>
                        <span className="share-brief-value">{share.mood}</span>
                      </div>
                    )}
                    {share.tempoBpm && (
                      <div className="share-brief-item">
                        <span className="share-brief-label">Tempo</span>
                        <span className="share-brief-value tabular">{share.tempoBpm}</span>
                      </div>
                    )}
                    {share.instrumentation && (
                      <div className="share-brief-item">
                        <span className="share-brief-label">Instrumentation</span>
                        <span className="share-brief-value">{share.instrumentation}</span>
                      </div>
                    )}
                  </div>
                )}

                {share.take.songPlan && <SongPlanView plan={share.take.songPlan} />}
              </section>
            )}
          </article>
        )}
      </main>
    </>
  );
}

export function App() {
  const sharedRoute =
    typeof window !== "undefined" ? parseSharedRoute(window.location.pathname) : null;
  if (sharedRoute) {
    return <SharedTakeView sceneId={sharedRoute.sceneId} takeId={sharedRoute.takeId} />;
  }
  return <StudioApp />;
}

function StudioApp() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [scenes, setScenes] = useState<SceneSummary[]>([]);
  const [activeScene, setActiveScene] = useState<Scene | null>(null);
  const [costs, setCosts] = useState<CostSummary | null>(null);
  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const [title, setTitle] = useState("");
  const [sceneText, setSceneText] = useState("");
  const [direction, setDirection] = useState("");
  const [minSeconds, setMinSeconds] = useState(DEFAULT_MIN_SECONDS);
  const [maxSeconds, setMaxSeconds] = useState(DEFAULT_MAX_SECONDS);
  const [readingWpm, setReadingWpm] = useState(DEFAULT_READING_WPM);
  const [vocalMode, setVocalMode] = useState<VocalMode>("instrumental");
  const [audioMode, setAudioMode] = useState<AudioMode>("score");
  const [musicalBrief, setMusicalBrief] = useState<MusicalBrief | null>(null);
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [copiedTakeId, setCopiedTakeId] = useState<string | null>(null);
  const [actualAudioSeconds, setActualAudioSeconds] = useState<number | null>(null);
  const [editInstruction, setEditInstruction] = useState("");

  const [analyzing, setAnalyzing] = useState(false);
  const [chunking, setChunking] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [generatingSegmentImages, setGeneratingSegmentImages] = useState<Record<string, boolean>>({});
  const [continuousSegmentId, setContinuousSegmentId] = useState<string | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const [referenceChapters, setReferenceChapters] = useState<ReferenceStorySummary[]>([]);
  const [importingChapter, setImportingChapter] = useState<string | null>(null);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const drawerDialogRef = useRef<HTMLDialogElement | null>(null);
  const costDialogRef = useRef<HTMLDialogElement | null>(null);
  const keyDialogRef = useRef<HTMLDialogElement | null>(null);
  const samplesDialogRef = useRef<HTMLDialogElement | null>(null);

  const maxEstimate = useMemo(
    () =>
      estimateMaxBoundCosts({
        sceneTextLength: sceneText.trim().length,
        maxSeconds,
      }),
    [sceneText, maxSeconds],
  );

  const readingAlignment = useMemo(
    () =>
      computeReadingAlignment({
        sceneText,
        readingWpm,
        minSeconds,
        maxSeconds,
      }),
    [sceneText, readingWpm, minSeconds, maxSeconds],
  );

  const hydrateScene = useCallback((scene: Scene, preferredTakeId?: string | null) => {
    setActiveScene(scene);
    setTitle(scene.title);
    setSceneText(scene.sceneText);
    setDirection(scene.direction);
    setMinSeconds(scene.minSeconds);
    setMaxSeconds(scene.maxSeconds);
    setReadingWpm(scene.readingWpm);
    setVocalMode(scene.vocalMode);
    setAudioMode(scene.audioMode ?? "score");
    setMusicalBrief(scene.musicalBrief);
    const matchedPreferred =
      preferredTakeId && scene.takes.some((t) => t.id === preferredTakeId)
        ? preferredTakeId
        : null;
    setSelectedTakeId(matchedPreferred ?? scene.activeTakeId ?? scene.takes.at(-1)?.id ?? null);
    setSelectedImageId(scene.activeImageId ?? scene.images.at(-1)?.id ?? scene.image?.id ?? null);
    setContinuousSegmentId(null);
    setActualAudioSeconds(null);
  }, []);

  const resetDraft = useCallback(() => {
    setActiveScene(null);
    setTitle("");
    setSceneText("");
    setDirection("");
    setMinSeconds(DEFAULT_MIN_SECONDS);
    setMaxSeconds(DEFAULT_MAX_SECONDS);
    setReadingWpm(DEFAULT_READING_WPM);
    setVocalMode("instrumental");
    setAudioMode("score");
    setMusicalBrief(null);
    setSelectedTakeId(null);
    setSelectedImageId(null);
    setContinuousSegmentId(null);
    setActualAudioSeconds(null);
    setEditInstruction("");
    setErrorMessage(null);
    setNotice(null);
    window.history.replaceState(null, "", "/");
  }, []);

  const refreshCosts = useCallback(async () => {
    try {
      const summary = await api.getCosts();
      setCosts(summary);
    } catch {
      // Non-blocking refresh
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    const res = await api.listScenes();
    setScenes(res.scenes);
    return res.scenes;
  }, []);

  const openScene = useCallback(
    async (id: string, preferredTakeId?: string | null) => {
      setErrorMessage(null);
      setNotice(null);
      const res = await api.getScene(id);
      hydrateScene(res.scene, preferredTakeId);
      drawerDialogRef.current?.close();
    },
    [hydrateScene],
  );

  const openInitialScene = useCallback(
    async (list: SceneSummary[]) => {
      if (list.length === 0) return;
      const params = new URLSearchParams(window.location.search);
      const requestedScene = params.get("scene");
      const requestedTake = params.get("take");
      if (requestedScene && list.some((s) => s.id === requestedScene)) {
        await openScene(requestedScene, requestedTake);
        return;
      }
      await openScene(list[0].id);
    },
    [openScene],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await api.authStatus();
        if (cancelled) return;
        setAuth(status);
        if (status.authenticated) {
          const [list, , flagRes] = await Promise.all([
            refreshLibrary(),
            refreshCosts(),
            api.getFlags().catch(() => null),
          ]);
          if (!cancelled && flagRes?.flags) {
            setFlags(flagRes.flags);
          }
          if (!cancelled && list.length > 0) {
            await openInitialScene(list);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : "Failed to load application.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openInitialScene, refreshCosts, refreshLibrary]);

  const isGenerating = activeScene?.status === "generating";
  const hasGeneratingSegments = Boolean(
    activeScene?.segments.some((s) => s.status === "generating"),
  );
  const activeSceneId = activeScene?.id ?? null;
  const knownTakeCount = activeScene?.takes.length ?? 0;

  useEffect(() => {
    if ((!isGenerating && !hasGeneratingSegments) || !activeSceneId) return;
    let stopped = false;

    const timer = window.setInterval(async () => {
      try {
        const res = await api.getScene(activeSceneId);
        if (stopped) return;
        const next = res.scene;
        setActiveScene(next);
        if (next.musicalBrief) {
          setMusicalBrief((prev) => prev ?? next.musicalBrief);
        }
        setAudioMode(next.audioMode ?? "score");
        const stillWorking =
          next.status === "generating" ||
          next.segments.some((s) => s.status === "generating");
        if (!stillWorking) {
          void refreshLibrary();
          void refreshCosts();
          if (isGenerating && next.status === "idle" && next.takes.length > knownTakeCount) {
            const latest = next.takes[next.takes.length - 1];
            setSelectedTakeId(latest.id);
            setActualAudioSeconds(null);
            setNotice(`Take v${latest.version} ready (${formatUsd(latest.costUsd)}).`);
          } else if (isGenerating && next.status === "failed") {
            setErrorMessage(next.lastError || "Music generation failed.");
          } else if (hasGeneratingSegments) {
            setNotice("Storyboard audio updated.");
          }
        }
      } catch {
        // Keep polling on transient network blips
      }
    }, 2000);

    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [
    activeSceneId,
    hasGeneratingSegments,
    isGenerating,
    knownTakeCount,
    refreshCosts,
    refreshLibrary,
  ]);

  useEffect(() => {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    const dialogs = [
      drawerDialogRef.current,
      costDialogRef.current,
      keyDialogRef.current,
      samplesDialogRef.current,
    ].filter((d): d is HTMLDialogElement => d !== null);
    const cleanups = dialogs.map((dialog) => {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      return () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [auth?.authenticated]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("resonare-theme", next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const openCostLedger = async () => {
    await refreshCosts();
    costDialogRef.current?.showModal();
  };

  const openSamplesModal = async () => {
    drawerDialogRef.current?.close();
    try {
      const res = await api.listReferenceStories();
      setReferenceChapters(res.chapters);
    } catch {
      // Non-blocking
    }
    samplesDialogRef.current?.showModal();
  };

  const handleImportReferenceChapter = async (slug: string) => {
    if (importingChapter) return;
    setImportingChapter(slug);
    setErrorMessage(null);
    try {
      const res = await api.importReferenceStory(slug);
      hydrateScene(res.scene);
      void refreshLibrary();
      samplesDialogRef.current?.close();
      setNotice(`Loaded "${res.scene.title}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to load reference chapter.");
    } finally {
      setImportingChapter(null);
    }
  };

  const handleSaveReaderWpm = async (measuredWpm: number) => {
    setReadingWpm(measuredWpm);
    if (!activeScene) return;
    const res = await api.updateScene(activeScene.id, { readingWpm: measuredWpm });
    setActiveScene(res.scene);
    void refreshLibrary();
    setNotice(`Reading speed calibrated to ${measuredWpm} WPM.`);
  };

  const openApiKeyModal = async () => {
    try {
      const status = await api.getApiKeyStatus();
      setApiKeyStatus(status);
    } catch {
      // Non-blocking
    }
    setApiKeyInput("");
    keyDialogRef.current?.showModal();
  };

  const handleSaveApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim() || savingKey) return;
    setSavingKey(true);
    setErrorMessage(null);
    try {
      const status = await api.saveApiKey(apiKeyInput.trim());
      setApiKeyStatus(status);
      setApiKeyInput("");
      keyDialogRef.current?.close();
      setNotice("Gemini API key saved.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to save API key.");
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearApiKey = async () => {
    if (savingKey) return;
    setSavingKey(true);
    try {
      const status = await api.clearApiKey();
      setApiKeyStatus(status);
      setNotice("Custom API key removed.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to clear API key.");
    } finally {
      setSavingKey(false);
    }
  };

  const handleMinChange = (nextMin: number) => {
    setMinSeconds(nextMin);
    if (nextMin > maxSeconds) {
      setMaxSeconds(nextMin);
    }
  };

  const handleMaxChange = (nextMax: number) => {
    setMaxSeconds(nextMax);
    if (nextMax < minSeconds) {
      setMinSeconds(nextMax);
    }
  };

  const ensureSavedScene = async (): Promise<Scene> => {
    const trimmed = sceneText.trim();
    if (!trimmed) {
      throw new Error("Paste a book scene or chapter first.");
    }
    if (activeScene) {
      const res = await api.updateScene(activeScene.id, {
        title: title.trim() || undefined,
        sceneText: trimmed,
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
        audioMode,
        musicalBrief,
      });
      setActiveScene(res.scene);
      void refreshLibrary();
      return res.scene;
    }
    const res = await api.createScene({
      title: title.trim() || undefined,
      sceneText: trimmed,
      direction,
      minSeconds,
      maxSeconds,
      readingWpm,
      vocalMode,
      audioMode,
      musicalBrief,
    });
    hydrateScene(res.scene);
    void refreshLibrary();
    return res.scene;
  };

  const handleAnalyze = async () => {
    if (analyzing || isGenerating) return;
    setErrorMessage(null);
    setNotice(null);
    if (!sceneText.trim()) {
      setErrorMessage("Paste a book scene or chapter first.");
      return;
    }
    setAnalyzing(true);
    try {
      const saved = await ensureSavedScene();
      const res = await api.analyzeScene(saved.id, {
        title: title.trim() || undefined,
        sceneText: sceneText.trim(),
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
      });
      hydrateScene(res.scene);
      if (!title.trim() && res.musicalBrief.title) {
        setTitle(res.musicalBrief.title);
      }
      void refreshLibrary();
      void refreshCosts();
      setNotice(
        `Brief ready (Est. ≤ ${formatUsd(res.costEvent.estimatedCostUsd)} · Real ${formatUsd(res.costEvent.costUsd)}).`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Direction analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerateImage = async (existingScene?: Scene) => {
    if (generatingImage) return;
    setErrorMessage(null);
    if (!sceneText.trim()) {
      setErrorMessage("Paste a book scene or chapter first.");
      return;
    }
    setGeneratingImage(true);
    try {
      const saved = existingScene ?? (await ensureSavedScene());
      const res = await api.generateImage(saved.id, {
        title: title.trim() || undefined,
        sceneText: sceneText.trim(),
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
      });
      setActiveScene((prev) =>
        prev && prev.id === res.scene.id
          ? {
              ...prev,
              image: res.scene.image,
              images: res.scene.images,
              activeImageId: res.scene.activeImageId,
              totalCostUsd: res.scene.totalCostUsd,
              totalEstimatedCostUsd: res.scene.totalEstimatedCostUsd,
              updatedAt: res.scene.updatedAt,
            }
          : res.scene,
      );
      setSelectedImageId(res.image.id);
      void refreshLibrary();
      void refreshCosts();
      setNotice(
        `Artwork v${res.image.version} ready (Est. ≤ ${formatUsd(res.costEvent.estimatedCostUsd)} · Real ${formatUsd(res.costEvent.costUsd)}).`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Image generation failed.");
    } finally {
      setGeneratingImage(false);
    }
  };

  const handleDeleteImage = async (img: SceneImage) => {
    if (!activeScene || generatingImage) return;
    try {
      const res = await api.deleteImageTake(activeScene.id, img.id);
      setActiveScene((prev) =>
        prev && prev.id === res.scene.id
          ? {
              ...prev,
              image: res.scene.image,
              images: res.scene.images,
              segments: res.scene.segments,
              activeImageId: res.scene.activeImageId,
            }
          : res.scene,
      );
      setSelectedImageId(res.scene.activeImageId ?? res.scene.images.at(-1)?.id ?? null);
      void refreshLibrary();
      setNotice(`Deleted artwork v${img.version}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to remove artwork.");
    }
  };

  const handleChunkScene = async () => {
    if (chunking || analyzing || isGenerating) return;
    setErrorMessage(null);
    setNotice(null);
    if (!sceneText.trim()) {
      setErrorMessage("Paste a book scene or chapter first.");
      return;
    }
    setChunking(true);
    try {
      const saved = await ensureSavedScene();
      const res = await api.chunkScene(saved.id, {
        title: title.trim() || undefined,
        sceneText: sceneText.trim(),
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
      });
      hydrateScene(res.scene);
      void refreshLibrary();
      void refreshCosts();
      setNotice(
        `Split into ${res.scene.segments.length} thematic beats (Real ${formatUsd(res.costEvent.costUsd)}).`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Thematic chunking failed.");
    } finally {
      setChunking(false);
    }
  };

  const handleClearSegments = async () => {
    if (!activeScene) return;
    try {
      const res = await api.clearSegments(activeScene.id);
      setActiveScene(res.scene);
      setContinuousSegmentId(null);
      void refreshLibrary();
      setNotice("Cleared thematic split.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to clear split.");
    }
  };

  const handleUpdateSegmentMode = async (segmentId: string, mode: AudioMode) => {
    if (!activeScene) return;
    try {
      const res = await api.updateSegment(activeScene.id, segmentId, { audioMode: mode });
      setActiveScene(res.scene);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to update beat mode.");
    }
  };

  const handleGenerateSegmentAudio = async (segment: SceneSegment) => {
    if (!activeScene || segment.audioMode === "silence") return;
    setErrorMessage(null);
    try {
      const res = await api.generateSegmentAudio(activeScene.id, segment.id, {
        audioMode: segment.audioMode,
      });
      setActiveScene(res.scene);
      setNotice(`Generating #${segment.position} ${segment.title} (${segment.audioMode})...`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to start beat audio.");
    }
  };

  const handleGenerateSegmentImage = async (segment: SceneSegment) => {
    if (!activeScene || generatingSegmentImages[segment.id]) return;
    setErrorMessage(null);
    setGeneratingSegmentImages((prev) => ({ ...prev, [segment.id]: true }));
    try {
      const res = await api.generateSegmentImage(activeScene.id, segment.id);
      setActiveScene(res.scene);
      void refreshLibrary();
      void refreshCosts();
      setNotice(`Beat #${segment.position} artwork ready (${formatUsd(res.costEvent.costUsd)}).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Beat artwork failed.");
    } finally {
      setGeneratingSegmentImages((prev) => {
        const next = { ...prev };
        delete next[segment.id];
        return next;
      });
    }
  };

  const handleGenerateSegmentBoth = (segment: SceneSegment) => {
    if (segment.audioMode !== "silence") {
      void handleGenerateSegmentAudio(segment);
    }
    void handleGenerateSegmentImage(segment);
  };

  const handleGenerateAllSegments = async (includeArt: boolean) => {
    if (!activeScene) return;
    setErrorMessage(null);
    try {
      const res = await api.generateAllSegments(activeScene.id, { includeArt });
      setActiveScene(res.scene);
      setNotice(
        `Queued ${res.queuedAudio} audio${includeArt ? ` and ${res.queuedArt} artwork` : ""} jobs.`,
      );
      if (includeArt && res.queuedArt > 0) {
        // Poll briefly even if only art was queued
        window.setTimeout(async () => {
          const latest = await api.getScene(activeScene.id).catch(() => null);
          if (latest) setActiveScene(latest.scene);
          void refreshLibrary();
          void refreshCosts();
        }, 5000);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to queue storyboard jobs.");
    }
  };

  const startThemeGeneration = async (existingScene?: Scene) => {
    if (submittingJob || isGenerating) return;
    if (flags.audioDecision && audioMode === "silence") {
      setErrorMessage("Audio mode is Silence ($0.00). Switch to Ambience or Score to generate.");
      return;
    }
    setErrorMessage(null);
    if (!sceneText.trim()) {
      setErrorMessage("Paste a book scene or chapter first.");
      return;
    }
    setSubmittingJob(true);
    try {
      const saved = existingScene ?? (await ensureSavedScene());
      const res = await api.generateMusic(saved.id, {
        title: title.trim() || undefined,
        sceneText: sceneText.trim(),
        direction,
        minSeconds,
        maxSeconds,
        readingWpm,
        vocalMode,
        audioMode,
        musicalBrief,
      });
      setActiveScene((prev) =>
        prev && prev.id === res.scene.id
          ? {
              ...res.scene,
              image: prev.image ?? res.scene.image,
              images: prev.images.length >= res.scene.images.length ? prev.images : res.scene.images,
              activeImageId: prev.activeImageId ?? res.scene.activeImageId,
            }
          : res.scene,
      );
      void refreshLibrary();
      setNotice(
        `Composing (~${formatDuration(readingAlignment.targetSeconds)} at ${readingWpm} WPM, est. ${formatUsd(maxEstimate.musicMaxUsd)})...`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Failed to start generation.");
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    await startThemeGeneration();
  };

  const handleGenerateBoth = async () => {
    if ((submittingJob || isGenerating) && generatingImage) return;
    setErrorMessage(null);
    setNotice(null);
    if (!sceneText.trim()) {
      setErrorMessage("Paste a book scene or chapter first.");
      return;
    }
    try {
      const saved = await ensureSavedScene();
      void Promise.allSettled([
        !isGenerating && !submittingJob && !(flags.audioDecision && audioMode === "silence")
          ? startThemeGeneration(saved)
          : Promise.resolve(),
        !generatingImage ? handleGenerateImage(saved) : Promise.resolve(),
      ]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Failed to save scene.");
    }
  };

  const selectedTake: Take | null = useMemo(() => {
    if (!activeScene || activeScene.takes.length === 0) return null;
    return (
      activeScene.takes.find((t) => t.id === selectedTakeId) ??
      activeScene.takes[activeScene.takes.length - 1]
    );
  }, [activeScene, selectedTakeId]);

  useEffect(() => {
    if (!activeScene) return;
    const params = new URLSearchParams();
    params.set("scene", activeScene.id);
    if (selectedTake) {
      params.set("take", selectedTake.id);
    }
    const nextUrl = `/?${params.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [activeScene, selectedTake]);

  const handleCopyTakeLink = async (sceneId: string, take: Take) => {
    const shareUrl = `${window.location.origin}/s/${encodeURIComponent(sceneId)}/${encodeURIComponent(take.id)}`;
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopiedTakeId(take.id);
      setNotice(`Copied link to v${take.version}.`);
      window.setTimeout(() => {
        setCopiedTakeId((prev) => (prev === take.id ? null : prev));
      }, 2000);
    } else {
      setErrorMessage("Could not copy link to clipboard.");
    }
  };

  const selectedImage: SceneImage | null = useMemo(() => {
    if (!activeScene) return null;
    if (activeScene.images.length > 0) {
      return (
        activeScene.images.find((img) => img.id === selectedImageId) ??
        activeScene.images[activeScene.images.length - 1]
      );
    }
    return activeScene.image;
  }, [activeScene, selectedImageId]);

  const handleRefine = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeScene || !selectedTake || submittingJob || isGenerating) return;
    const instruction = editInstruction.trim();
    if (!instruction) return;

    setErrorMessage(null);
    setNotice(null);
    setSubmittingJob(true);
    try {
      const res = await api.editTrack(activeScene.id, {
        instruction,
        baseTakeId: selectedTake.id,
      });
      setActiveScene(res.scene);
      setEditInstruction("");
      void refreshLibrary();
      setNotice(
        `Refining from v${selectedTake.version} (est. ${formatUsd(maxEstimate.musicMaxUsd)})...`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth({ authRequired: true, authenticated: false });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Failed to start refinement.");
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleRefineKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeScene) return;
    const deletedId = activeScene.id;
    try {
      await api.deleteScene(deletedId);
      const [list] = await Promise.all([refreshLibrary(), refreshCosts()]);
      if (list.length > 0) {
        await openScene(list[0].id);
      } else {
        resetDraft();
      }
      setNotice("Scene deleted.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to delete scene.");
    }
  };

  const handleDeleteTake = async (take: Take) => {
    if (!activeScene || isGenerating) return;
    try {
      const res = await api.deleteTake(activeScene.id, take.id);
      hydrateScene(res.scene);
      void refreshLibrary();
      setNotice(`Deleted v${take.version}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to delete take.");
    }
  };

  const handleBriefField = (
    field: keyof Omit<MusicalBrief, "narrativeArc" | "recommendedSeconds">,
    value: string,
  ) => {
    setMusicalBrief((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleArcField = (index: number, key: "timestamp" | "cue", value: string) => {
    setMusicalBrief((prev) => {
      if (!prev) return prev;
      const nextArc = prev.narrativeArc.map((beat, idx) =>
        idx === index ? { ...beat, [key]: value } : beat,
      );
      return { ...prev, narrativeArc: nextArc };
    });
  };

  const handleLogout = async () => {
    await api.logout();
    setAuth({ authRequired: true, authenticated: false });
  };

  if (!auth) {
    return <main className="auth-shell" aria-busy="true" />;
  }

  if (auth.authRequired && !auth.authenticated) {
    return (
      <AuthGate
        onAuthenticated={async () => {
          setAuth({ authRequired: true, authenticated: true });
          const [list] = await Promise.all([refreshLibrary(), refreshCosts()]);
          if (list.length > 0) {
            await openInitialScene(list);
          }
        }}
      />
    );
  }

  const parentVersionMap = new Map<string, number>();
  for (const t of activeScene?.takes ?? []) {
    parentVersionMap.set(t.id, t.version);
  }

  const libraryList = (
    <>
      <div className="library-head">
        <span className="library-title">Library ({scenes.length})</span>
        <div className="takes-actions">
          {flags.referenceStory && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Load reference chapter"
              title="Reference chapters (Zenith Empire)"
              onClick={() => void openSamplesModal()}
            >
              <IconBook />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="New scene"
            title="New scene"
            onClick={() => {
              resetDraft();
              drawerDialogRef.current?.close();
            }}
          >
            <IconPlus />
          </button>
        </div>
      </div>
      {scenes.length === 0 ? (
        <p className="empty-state">No saved scenes.</p>
      ) : (
        <ul className="scene-list">
          {scenes.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="scene-item-btn"
                aria-current={activeScene?.id === item.id ? "true" : undefined}
                onClick={() => void openScene(item.id)}
              >
                <span className="scene-item-name">{item.title}</span>
                <span className="scene-item-meta tabular">
                  {item.activeTakeDurationSeconds !== null && (
                    <>
                      <span>{formatDuration(item.activeTakeDurationSeconds)}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{pluralTakes(item.takeCount)}</span>
                  {item.totalCostUsd > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatUsd(item.totalCostUsd)}</span>
                    </>
                  )}
                  {item.status === "generating" && (
                    <span className="status-live">Generating</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  const statusText =
    isGenerating && generatingImage
      ? "Composing audio and generating artwork..."
      : isGenerating
        ? "Composing audio with Lyria 4..."
        : generatingImage
          ? "Generating scene artwork..."
          : errorMessage ||
            (activeScene?.status === "failed" ? activeScene.lastError : null) ||
            notice ||
            "Ready";

  const statusTone =
    isGenerating || generatingImage
      ? "status-live"
      : errorMessage || activeScene?.status === "failed"
        ? "status-error"
        : "";

  const totalSpendLabel = formatUsd(costs?.totalCostUsd ?? 0);

  if (flags.readerMode && readerOpen && activeScene) {
    return (
      <ReaderView
        scene={activeScene}
        onClose={() => setReaderOpen(false)}
        onSaveWpm={handleSaveReaderWpm}
        icons={{
          back: <IconBack />,
          play: <IconPlay />,
          pause: <IconPause />,
          volumeOn: <IconVolume muted={false} />,
          volumeOff: <IconVolume muted={true} />,
        }}
      />
    );
  }

  return (
    <>
      <header className="masthead">
        <div className="masthead-left">
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Open scene library"
            onClick={() => drawerDialogRef.current?.showModal()}
          >
            <IconMenu />
          </button>
          <h1 className="brand">
            Resonare<span className="brand-mark">.</span>
          </h1>
          <span className="app-version tabular">v{__APP_VERSION__}</span>
        </div>

        <div className="masthead-actions">
          <button
            type="button"
            className="spend-btn tabular"
            aria-label={`View cost ledger, real total spend ${totalSpendLabel}`}
            onClick={() => void openCostLedger()}
          >
            <span className="spend-label">Real Spend</span>
            <span className="spend-amount">{totalSpendLabel}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Light theme" : "Dark theme"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <IconSun /> : <IconMoon />}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Configure Gemini API key"
            title="Gemini API key"
            onClick={() => void openApiKeyModal()}
          >
            <IconKey />
          </button>
          {auth.authRequired && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void handleLogout()}
            >
              <IconLogout />
            </button>
          )}
        </div>
      </header>

      <div className="status-strip" role="status" aria-live="polite">
        <span className={`status-label ${statusTone}`}>
          {(isGenerating || generatingImage) && <span className="status-dot" aria-hidden="true" />}
          {statusText}
        </span>
        <span className="tabular">
          {activeScene
            ? `${pluralTakes(activeScene.takes.length)} · Real ${formatUsd(activeScene.totalCostUsd)}`
            : `Est. max ${formatUsd(maxEstimate.combinedMaxUsd)}`}
        </span>
      </div>

      <div className="workbench">
        <aside className="library-rail" aria-label="Saved scenes">
          {libraryList}
        </aside>

        <section className="editor-pane" aria-labelledby="scene-heading">
          <form className="stack" onSubmit={handleGenerate}>
            <h2 id="scene-heading" className="visually-hidden">
              Scene composition
            </h2>

            <div className="field">
              <div className="field-row-header">
                <label htmlFor="scene-title">Title</label>
                {activeScene && (
                  <div className="takes-actions">
                    {flags.readerMode && (
                      <button
                        type="button"
                        className="btn-quiet"
                        aria-label="Open Reading Mode"
                        title="Open immersive Reading Mode"
                        onClick={() => setReaderOpen(true)}
                      >
                        Read
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      aria-label="Delete scene"
                      title="Delete scene"
                      disabled={isGenerating}
                      onClick={() => deleteDialogRef.current?.showModal()}
                    >
                      <IconTrash />
                    </button>
                  </div>
                )}
              </div>
              <input
                id="scene-title"
                name="title"
                type="text"
                className="input"
                placeholder="Chapter title or scene label"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="scene-text">Book Scene or Chapter</label>
              <textarea
                id="scene-text"
                name="sceneText"
                className="textarea"
                required
                placeholder="Paste a scene or complete chapter..."
                value={sceneText}
                onChange={(e) => setSceneText(e.target.value)}
              />
            </div>

            <div className="controls-grid">
              <div className="field">
                <div className="range-header">
                  <span className="field-legend">Dynamic Length</span>
                  <span className="range-value tabular">
                    {readingAlignment.wordCount > 0
                      ? readingAlignment.clampedTo
                        ? `${readingAlignment.wordCount}w · ~${formatDuration(readingAlignment.rawReadingSeconds)} → ${formatDuration(readingAlignment.targetSeconds)}`
                        : `${readingAlignment.wordCount}w · ${formatDuration(readingAlignment.targetSeconds)} target`
                      : `${formatDuration(minSeconds)} – ${formatDuration(maxSeconds)}`}
                  </span>
                </div>
                <div className="bounds-grid">
                  <div className="bound-field">
                    <label htmlFor="min-length" className="bound-label tabular">
                      <span>Min</span>
                      <span>{formatDuration(minSeconds)}</span>
                    </label>
                    <input
                      id="min-length"
                      name="minSeconds"
                      type="range"
                      min={MIN_TARGET_SECONDS}
                      max={MAX_TARGET_SECONDS}
                      step={15}
                      value={minSeconds}
                      onChange={(e) => handleMinChange(Number(e.target.value))}
                    />
                  </div>
                  <div className="bound-field">
                    <label htmlFor="max-length" className="bound-label tabular">
                      <span>Max</span>
                      <span>{formatDuration(maxSeconds)}</span>
                    </label>
                    <input
                      id="max-length"
                      name="maxSeconds"
                      type="range"
                      min={MIN_TARGET_SECONDS}
                      max={MAX_TARGET_SECONDS}
                      step={15}
                      value={maxSeconds}
                      onChange={(e) => handleMaxChange(Number(e.target.value))}
                    />
                  </div>
                  <div className="bound-field bound-field-wide">
                    <label htmlFor="reading-wpm" className="bound-label tabular">
                      <span>Reading Speed</span>
                      <span>{readingWpm} WPM</span>
                    </label>
                    <input
                      id="reading-wpm"
                      name="readingWpm"
                      type="range"
                      min={MIN_READING_WPM}
                      max={MAX_READING_WPM}
                      step={10}
                      value={readingWpm}
                      onChange={(e) => setReadingWpm(Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>

              <div className="stack" style={{ gap: "0.75rem" }}>
                {flags.audioDecision && (
                  <fieldset className="radio-fieldset">
                    <legend className="field-legend">Audio Mode</legend>
                    <div className="radio-row radio-row-three">
                      {(["score", "ambience", "silence"] as AudioMode[]).map((mode) => (
                        <label className="radio-option radio-option-compact" key={mode}>
                          <input
                            type="radio"
                            name="audioMode"
                            value={mode}
                            className="visually-hidden"
                            checked={audioMode === mode}
                            onChange={() => setAudioMode(mode)}
                          />
                          <span>
                            {mode === "score"
                              ? "Score"
                              : mode === "ambience"
                                ? "Ambience"
                                : "Silence"}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}

                {(!flags.audioDecision || audioMode === "score") && (
                  <fieldset className="radio-fieldset">
                    <legend className="field-legend">Arrangement</legend>
                    <div className="radio-row">
                      <label className="radio-option">
                        <input
                          type="radio"
                          name="vocalMode"
                          value="instrumental"
                          className="visually-hidden"
                          checked={vocalMode === "instrumental"}
                          onChange={() => setVocalMode("instrumental")}
                        />
                        <span>Instrumental</span>
                      </label>
                      <label className="radio-option">
                        <input
                          type="radio"
                          name="vocalMode"
                          value="vocal"
                          className="visually-hidden"
                          checked={vocalMode === "vocal"}
                          onChange={() => setVocalMode("vocal")}
                        />
                        <span>Vocal</span>
                      </label>
                    </div>
                  </fieldset>
                )}
              </div>
            </div>

            <div className="field">
              <label htmlFor="musical-direction">Musical Direction (optional)</label>
              <input
                id="musical-direction"
                name="direction"
                type="text"
                className="input"
                placeholder="Chamber strings, sparse piano, restrained crescendo..."
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
              />
            </div>

            <div className="cost-preview-bar tabular">
              <span>
                Est. max ({formatDuration(maxSeconds)}):{" "}
                <strong>Preview ≤ {formatUsd(maxEstimate.previewMaxUsd)}</strong> ·{" "}
                <strong>Theme {formatUsd(maxEstimate.musicMaxUsd)}</strong> ·{" "}
                <strong>Art ≤ {formatUsd(maxEstimate.imageMaxUsd)}</strong>
              </span>
              {activeScene && activeScene.totalCostUsd > 0 && (
                <span className="cost-preview-real">
                  Scene real: {formatUsd(activeScene.totalCostUsd)} (est.{" "}
                  {formatUsd(activeScene.totalEstimatedCostUsd)})
                </span>
              )}
            </div>

            <div className="action-row">
              <button
                type="button"
                className="btn tabular"
                disabled={analyzing || chunking || isGenerating || submittingJob}
                onClick={() => void handleAnalyze()}
              >
                {analyzing
                  ? "Analyzing..."
                  : `Preview Direction (≤ ${formatUsd(maxEstimate.previewMaxUsd)})`}
              </button>
              {flags.sceneChunking && (
                <button
                  type="button"
                  className="btn tabular"
                  disabled={chunking || analyzing || isGenerating || submittingJob}
                  onClick={() => void handleChunkScene()}
                >
                  {chunking
                    ? "Splitting..."
                    : `Split by Theme (≤ ${formatUsd(maxEstimate.previewMaxUsd)})`}
                </button>
              )}
              <button
                type="submit"
                className="btn tabular"
                disabled={
                  isGenerating ||
                  submittingJob ||
                  analyzing ||
                  chunking ||
                  (flags.audioDecision && audioMode === "silence")
                }
              >
                {isGenerating
                  ? "Generating..."
                  : flags.audioDecision && audioMode === "silence"
                    ? "Silence ($0.00)"
                    : flags.audioDecision && audioMode === "ambience"
                      ? `Ambience (${formatUsd(maxEstimate.musicMaxUsd)})`
                      : `Theme (${formatUsd(maxEstimate.musicMaxUsd)})`}
              </button>
              <button
                type="button"
                className="btn btn-primary tabular"
                disabled={
                  analyzing ||
                  chunking ||
                  ((isGenerating || submittingJob || (flags.audioDecision && audioMode === "silence")) &&
                    generatingImage)
                }
                onClick={() => void handleGenerateBoth()}
              >
                {isGenerating || generatingImage
                  ? "Generating..."
                  : flags.audioDecision && audioMode === "silence"
                    ? `Artwork Only (≤ ${formatUsd(maxEstimate.imageMaxUsd)})`
                    : flags.audioDecision && audioMode === "ambience"
                      ? `Ambience + Art (≤ ${formatUsd(maxEstimate.musicMaxUsd + maxEstimate.imageMaxUsd)})`
                      : `Theme + Art (≤ ${formatUsd(maxEstimate.musicMaxUsd + maxEstimate.imageMaxUsd)})`}
              </button>
            </div>

            {musicalBrief && (
              <div className="brief-section">
                <div className="section-header">
                  <h2>
                    Musical Brief
                    {musicalBrief.recommendedSeconds
                      ? ` (${formatDuration(musicalBrief.recommendedSeconds)})`
                      : ""}
                  </h2>
                  <button
                    type="button"
                    className="btn-quiet"
                    onClick={() => setMusicalBrief(null)}
                  >
                    Clear Brief
                  </button>
                </div>

                {flags.audioDecision && musicalBrief.audioRationale && (
                  <p className="audio-rationale-note">
                    <strong>
                      Recommended:{" "}
                      {musicalBrief.recommendedAudioMode === "ambience"
                        ? "Ambience"
                        : musicalBrief.recommendedAudioMode === "silence"
                          ? "Silence ($0.00)"
                          : "Score"}
                      :
                    </strong>{" "}
                    {musicalBrief.audioRationale}
                  </p>
                )}

                {flags.audioDecision && audioMode === "ambience" && (
                  <div className="field">
                    <label htmlFor="brief-ambience">Ambience Soundbed Cue</label>
                    <input
                      id="brief-ambience"
                      type="text"
                      className="input"
                      value={musicalBrief.ambienceCue ?? ""}
                      onChange={(e) => handleBriefField("ambienceCue", e.target.value)}
                    />
                  </div>
                )}

                <div className="brief-grid">
                  <div className="field">
                    <label htmlFor="brief-tone">Authorial Tone</label>
                    <input
                      id="brief-tone"
                      type="text"
                      className="input"
                      value={musicalBrief.authorTone ?? ""}
                      onChange={(e) => handleBriefField("authorTone", e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="brief-intensity">Energy Ceiling</label>
                    <input
                      id="brief-intensity"
                      type="text"
                      className="input"
                      value={musicalBrief.intensity ?? ""}
                      onChange={(e) => handleBriefField("intensity", e.target.value)}
                    />
                  </div>
                </div>

                <div className="brief-grid">
                  <div className="field">
                    <label htmlFor="brief-mood">Mood</label>
                    <input
                      id="brief-mood"
                      type="text"
                      className="input"
                      value={musicalBrief.mood}
                      onChange={(e) => handleBriefField("mood", e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="brief-tempo">Tempo</label>
                    <input
                      id="brief-tempo"
                      type="text"
                      className="input"
                      value={musicalBrief.tempoBpm}
                      onChange={(e) => handleBriefField("tempoBpm", e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="brief-instrumentation">Instrumentation</label>
                  <input
                    id="brief-instrumentation"
                    type="text"
                    className="input"
                    value={musicalBrief.instrumentation}
                    onChange={(e) => handleBriefField("instrumentation", e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="brief-avoid">Avoid</label>
                  <input
                    id="brief-avoid"
                    type="text"
                    className="input"
                    value={musicalBrief.avoid ?? ""}
                    onChange={(e) => handleBriefField("avoid", e.target.value)}
                  />
                </div>

                {musicalBrief.narrativeArc.length > 0 && (
                  <div className="field">
                    <span className="field-legend">Narrative Arc</span>
                    <div className="arc-list">
                      {musicalBrief.narrativeArc.map((beat, idx) => (
                        <div className="arc-row" key={idx}>
                          <input
                            type="text"
                            className="input tabular"
                            aria-label={`Timestamp ${idx + 1}`}
                            value={beat.timestamp}
                            onChange={(e) => handleArcField(idx, "timestamp", e.target.value)}
                          />
                          <input
                            type="text"
                            className="input"
                            aria-label={`Cue ${idx + 1}`}
                            value={beat.cue}
                            onChange={(e) => handleArcField(idx, "cue", e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="brief-prompt">Production Brief</label>
                  <textarea
                    id="brief-prompt"
                    className="textarea textarea-compact"
                    value={musicalBrief.promptBrief}
                    onChange={(e) => handleBriefField("promptBrief", e.target.value)}
                  />
                </div>
              </div>
            )}
          </form>
        </section>

        <section className="studio-pane stack" aria-labelledby="takes-heading">
          {flags.sceneChunking && activeScene && activeScene.segments.length > 0 && (
            <StoryboardPanel
              scene={activeScene}
              imageMaxUsd={maxEstimate.imageMaxUsd}
              generatingSegmentImages={generatingSegmentImages}
              copiedTakeId={copiedTakeId}
              continuousSegmentId={continuousSegmentId}
              onStartContinuous={setContinuousSegmentId}
              onClearSegments={() => void handleClearSegments()}
              onUpdateSegmentMode={(segId, mode) => void handleUpdateSegmentMode(segId, mode)}
              onGenerateSegmentAudio={(seg) => void handleGenerateSegmentAudio(seg)}
              onGenerateSegmentImage={(seg) => void handleGenerateSegmentImage(seg)}
              onGenerateSegmentBoth={(seg) => handleGenerateSegmentBoth(seg)}
              onGenerateAll={(includeArt) => void handleGenerateAllSegments(includeArt)}
              onDeleteTake={(take) => void handleDeleteTake(take)}
              onDeleteImage={(img) => void handleDeleteImage(img)}
              onCopyTakeLink={(sceneId, take) => void handleCopyTakeLink(sceneId, take)}
              onSelectSegmentImage={(segId, imgId) => {
                void api.updateSegment(activeScene.id, segId, { activeImageId: imgId });
              }}
              renderPlayer={(props) => <BroadsheetPlayer {...props} />}
              icons={{
                trash: <IconTrash />,
                download: <IconDownload />,
                link: <IconLink />,
                check: <IconCheck />,
                play: <IconPlay />,
                pause: <IconPause />,
              }}
            />
          )}

          <div className="artwork-section">
            <div className="section-header">
              <h2>Artwork</h2>
              <div className="artwork-actions">
                <button
                  type="button"
                  className="btn-quiet tabular"
                  disabled={generatingImage || !sceneText.trim()}
                  onClick={() => void handleGenerateImage()}
                >
                  {generatingImage
                    ? "Generating..."
                    : selectedImage
                      ? `Regenerate (≤ ${formatUsd(maxEstimate.imageMaxUsd)})`
                      : `Generate Artwork (≤ ${formatUsd(maxEstimate.imageMaxUsd)})`}
                </button>
                {activeScene && selectedImage && (
                  <>
                    <a
                      className="icon-btn"
                      href={api.imageTakeUrl(activeScene.id, selectedImage.id, true)}
                      download
                      aria-label={`Download artwork v${selectedImage.version}`}
                      title={`Download artwork v${selectedImage.version}`}
                    >
                      <IconDownload />
                    </a>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      aria-label={`Delete artwork v${selectedImage.version}`}
                      title={`Delete artwork v${selectedImage.version}`}
                      disabled={generatingImage}
                      onClick={() => void handleDeleteImage(selectedImage)}
                    >
                      <IconTrash />
                    </button>
                  </>
                )}
              </div>
            </div>

            {activeScene && activeScene.images.length > 0 && (
              <div className="takes-list" role="group" aria-label="Artwork versions">
                {activeScene.images.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    className="take-tab tabular"
                    aria-pressed={selectedImage?.id === img.id}
                    onClick={() => {
                      setSelectedImageId(img.id);
                      void api.updateScene(activeScene.id, { activeImageId: img.id });
                    }}
                  >
                    <span>v{img.version}</span>
                  </button>
                ))}
              </div>
            )}

            {activeScene && selectedImage && (
              <>
                <div className="artwork-frame">
                  <img
                    className="artwork-img"
                    src={api.imageTakeUrl(activeScene.id, selectedImage.id)}
                    alt={`Artwork v${selectedImage.version} for ${activeScene.title}`}
                  />
                </div>
                <div className="meta-line tabular">
                  <span>
                    v{selectedImage.version} · 16:9 · 1K · Real {formatUsd(selectedImage.costUsd)}
                  </span>
                  <span>{new Date(selectedImage.createdAt).toLocaleString()}</span>
                </div>
              </>
            )}
          </div>

          <div className="section-header">
            <h2 id="takes-heading">Takes</h2>
            {selectedTake && activeScene && (
              <div className="takes-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={
                    copiedTakeId === selectedTake.id
                      ? `Copied link to take v${selectedTake.version}`
                      : `Copy share link for take v${selectedTake.version}`
                  }
                  title={`Copy link to v${selectedTake.version}`}
                  onClick={() => void handleCopyTakeLink(activeScene.id, selectedTake)}
                >
                  {copiedTakeId === selectedTake.id ? <IconCheck /> : <IconLink />}
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label={`Delete take v${selectedTake.version}`}
                  title={`Delete take v${selectedTake.version}`}
                  disabled={isGenerating}
                  onClick={() => void handleDeleteTake(selectedTake)}
                >
                  <IconTrash />
                </button>
              </div>
            )}
          </div>

          {!activeScene || activeScene.takes.length === 0 ? (
            <p className="empty-state">
              {isGenerating
                ? "Generating first take..."
                : "Generate a theme to audition takes and refine sections."}
            </p>
          ) : (
            <>
              <div className="takes-list" role="group" aria-label="Track versions">
                {activeScene.takes.map((take) => {
                  const parentVersion = take.parentTakeId
                    ? parentVersionMap.get(take.parentTakeId)
                    : undefined;
                  return (
                    <button
                      key={take.id}
                      type="button"
                      className="take-tab tabular"
                      aria-pressed={selectedTake?.id === take.id}
                      onClick={() => {
                        setSelectedTakeId(take.id);
                        setActualAudioSeconds(null);
                      }}
                    >
                      <span>v{take.version}</span>
                      {parentVersion !== undefined && (
                        <span className="take-lineage">from v{parentVersion}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedTake && (
                <>
                  <div className="player-block">
                    <BroadsheetPlayer
                      key={selectedTake.id}
                      src={api.audioUrl(activeScene.id, selectedTake.id)}
                      downloadUrl={api.audioUrl(activeScene.id, selectedTake.id, true)}
                      version={selectedTake.version}
                      onDuration={(dur) => setActualAudioSeconds(dur)}
                    />
                    <div className="meta-line tabular">
                      <span>
                        v{selectedTake.version}
                        {(actualAudioSeconds ?? selectedTake.durationSeconds) !== null
                          ? ` · ${formatDuration((actualAudioSeconds ?? selectedTake.durationSeconds)!)}`
                          : ""}{" "}
                        · {formatUsd(selectedTake.costUsd)} ·{" "}
                        {(selectedTake.byteSize / 1024 / 1024).toFixed(2)} MB
                      </span>
                      <span>{new Date(selectedTake.createdAt).toLocaleString()}</span>
                    </div>
                  </div>

                  <form className="refine-form" onSubmit={handleRefine}>
                    <div className="field">
                      <label htmlFor="refine-input">Refine v{selectedTake.version}</label>
                      <textarea
                        id="refine-input"
                        name="instruction"
                        className="textarea textarea-compact"
                        required
                        placeholder="From 0:45 to 1:10, drop percussion and bring in solo cello"
                        value={editInstruction}
                        onChange={(e) => setEditInstruction(e.target.value)}
                        onKeyDown={handleRefineKeyDown}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary tabular"
                      disabled={isGenerating || submittingJob || !editInstruction.trim()}
                    >
                      {isGenerating
                        ? "Refining..."
                        : `Refine from v${selectedTake.version} (${formatUsd(maxEstimate.musicMaxUsd)})`}
                    </button>
                  </form>

                  {selectedTake.songPlan && (
                    <div className="field">
                      <span className="field-legend">Song Plan</span>
                      <SongPlanView plan={selectedTake.songPlan} />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </section>
      </div>

      {/* Mobile library drawer */}
      <dialog
        ref={drawerDialogRef}
        className="drawer-dialog"
        aria-label="Saved scenes"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="masthead">
          <div className="masthead-left">
            <button
              type="button"
              className="icon-btn icon-btn-active"
              aria-label="Close library"
              aria-expanded="true"
              onClick={() => drawerDialogRef.current?.close()}
            >
              <IconMenu />
            </button>
            <span className="brand">
              Resonare<span className="brand-mark">.</span>
            </span>
            <span className="app-version tabular">v{__APP_VERSION__}</span>
          </div>
        </div>
        <div style={{ overflowY: "auto", flex: 1 }}>{libraryList}</div>
      </dialog>

      {/* Cost Ledger dialog */}
      <dialog
        ref={costDialogRef}
        className="cost-dialog"
        aria-labelledby="cost-dialog-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="cost-dialog-head">
          <h1 id="cost-dialog-title">Cost Ledger</h1>
          <div className="cost-dialog-actions">
            <a className="btn" href={api.costsCsvUrl()} download="resonare-costs.csv">
              Export CSV
            </a>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close cost ledger"
              onClick={() => costDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
        </div>

        <div className="cost-dialog-content">
          <div className="cost-metrics tabular">
            <div className="cost-metric">
              <span className="cost-metric-label">Real Spend</span>
              <span className="cost-metric-value">{formatUsd(costs?.totalCostUsd ?? 0)}</span>
            </div>
            <div className="cost-metric">
              <span className="cost-metric-label">Est. (Max Bound)</span>
              <span className="cost-metric-value">
                {formatUsd(costs?.totalEstimatedCostUsd ?? 0)}
              </span>
            </div>
            <div className="cost-metric">
              <span className="cost-metric-label">Last 24h Real</span>
              <span className="cost-metric-value">{formatUsd(costs?.todayCostUsd ?? 0)}</span>
            </div>
            <div className="cost-metric">
              <span className="cost-metric-label">API Calls</span>
              <span className="cost-metric-value">{costs?.totalCalls ?? 0}</span>
            </div>
          </div>

          <section className="field">
            <h2>By Model</h2>
            {!costs || costs.byModel.length === 0 ? (
              <p className="empty-state">No API calls recorded yet.</p>
            ) : (
              <div className="cost-table-wrap">
                <table className="cost-table tabular">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th className="num">Calls</th>
                      <th className="num">Input Tokens</th>
                      <th className="num">Output Tokens</th>
                      <th className="num">Est. Max</th>
                      <th className="num">Real</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.byModel.map((row) => (
                      <tr key={row.model}>
                        <td>{row.model}</td>
                        <td className="num">{row.calls}</td>
                        <td className="num">{formatTokenCount(row.inputTokens)}</td>
                        <td className="num">
                          {formatTokenCount(row.outputTokens + row.thoughtTokens)}
                        </td>
                        <td className="num">{formatUsd(row.estimatedCostUsd)}</td>
                        <td className="num">{formatUsd(row.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {costs && costs.byScene.length > 0 && (
            <section className="field">
              <h2>By Scene</h2>
              <div className="cost-table-wrap">
                <table className="cost-table tabular">
                  <thead>
                    <tr>
                      <th>Scene</th>
                      <th className="num">Calls</th>
                      <th className="num">Est. Max</th>
                      <th className="num">Real</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.byScene.map((row, idx) => (
                      <tr key={`${row.sceneId ?? "deleted"}-${idx}`}>
                        <td>
                          {row.sceneTitle}
                          {row.deleted ? " (deleted)" : ""}
                        </td>
                        <td className="num">{row.calls}</td>
                        <td className="num">{formatUsd(row.estimatedCostUsd)}</td>
                        <td className="num">{formatUsd(row.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {costs && costs.events.length > 0 && (
            <section className="field">
              <h2>History</h2>
              <div className="cost-table-wrap">
                <table className="cost-table tabular">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Scene</th>
                      <th>Action</th>
                      <th>Model</th>
                      <th className="num">Tokens</th>
                      <th className="num">Est. Max</th>
                      <th className="num">Real</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.events.map((ev) => {
                      const totalTokens =
                        ev.inputTokens + ev.outputTokens + ev.thoughtTokens;
                      return (
                        <tr key={ev.id}>
                          <td>{new Date(ev.createdAt).toLocaleString()}</td>
                          <td>{ev.sceneTitle}</td>
                          <td>{operationLabel(ev.operation)}</td>
                          <td>{ev.model}</td>
                          <td className="num">
                            {totalTokens > 0 ? formatTokenCount(totalTokens) : "flat"}
                          </td>
                          <td className="num">{formatUsd(ev.estimatedCostUsd)}</td>
                          <td className="num">{formatUsd(ev.costUsd)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="cost-footnote tabular">
            Rates: lyria-4 $0.10 flat/song (45s–5:00) · gemini-4-neon $3.00/1M input ($0.15/1M
            cached), $15.00/1M output+thought · gemini-nano-banana-2.1 $0.0336/1K image ($30/1M image
            tokens) + $1.50/1M input, $7.50/1M text+thought. Deleted scenes remain in the ledger.
          </p>
        </div>
      </dialog>

      {/* API key dialog */}
      <dialog
        ref={keyDialogRef}
        aria-labelledby="key-dialog-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleSaveApiKey}>
          <div className="section-header">
            <h1 id="key-dialog-title">Gemini API Key</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close API key settings"
              onClick={() => keyDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <p className="meta-line tabular" style={{ margin: 0 }}>
            <span>
              Status:{" "}
              {apiKeyStatus?.source === "custom"
                ? `Custom key (${apiKeyStatus.maskedKey})`
                : apiKeyStatus?.source === "env"
                  ? `Server env (${apiKeyStatus.maskedKey})`
                  : "Not configured"}
            </span>
          </p>
          <div className="field">
            <label htmlFor="gemini-key-input">New or Replacement Key</label>
            <input
              id="gemini-key-input"
              name="apiKey"
              type="password"
              className="input"
              autoComplete="off"
              spellCheck={false}
              placeholder="AIza..."
              required
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            {apiKeyStatus?.source === "custom" && (
              <button
                type="button"
                className="btn"
                disabled={savingKey}
                onClick={() => void handleClearApiKey()}
              >
                Use Env Key
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={savingKey}>
              {savingKey ? "Saving..." : "Save Key"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Reference Story Chapters dialog */}
      <dialog
        ref={samplesDialogRef}
        aria-labelledby="samples-dialog-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="dialog-body">
          <div className="section-header">
            <h1 id="samples-dialog-title">Reference Story</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close reference chapters"
              onClick={() => samplesDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="samples-list">
            {referenceChapters.map((ch) => (
              <button
                key={ch.slug}
                type="button"
                className="sample-item-btn"
                disabled={importingChapter !== null}
                onClick={() => void handleImportReferenceChapter(ch.slug)}
              >
                <span className="scene-item-name">{ch.title}</span>
                <span className="scene-item-meta tabular">
                  {importingChapter === ch.slug
                    ? "Loading..."
                    : `${ch.wordCount.toLocaleString()} words · ${ch.series}`}
                </span>
              </button>
            ))}
          </div>
        </div>
      </dialog>

      {/* Delete confirmation dialog */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-dialog-title"
        onClose={(e) => {
          const dialog = e.currentTarget;
          const choice = dialog.returnValue;
          dialog.returnValue = "";
          if (choice === "delete") {
            void handleConfirmDelete();
          }
        }}
      >
        <div className="dialog-body">
          <h1 id="delete-dialog-title">Delete scene?</h1>
          <p style={{ margin: 0 }}>
            Removes &ldquo;{activeScene?.title}&rdquo; and all saved audio and artwork takes from
            disk. Cost history is preserved.
          </p>
          <form method="dialog" className="dialog-actions">
            <button type="submit" value="cancel" className="btn" autoFocus>
              Cancel
            </button>
            <button type="submit" value="delete" className="btn btn-danger">
              Delete
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
