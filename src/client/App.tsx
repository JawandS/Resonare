import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_READING_WPM,
  MAX_READING_WPM,
  MIN_READING_WPM,
  formatDuration,
  formatUsd,
  type AuthStatus,
  type BookCategory,
  type BookComment,
  type BookReadBundle,
  type BookSummary,
  type Chapter,
  type ChapterKind,
  type CostSummary,
  type FeatureFlags,
  type PublicSharedTake,
  type ReferenceStorySummary,
  type SeriesSummary,
} from "../shared/types";
import { ApiError, api } from "./api";
import { ChapterReader } from "./ChapterReader";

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

function IconInstall() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M6 3.5h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M10 6.5v5m0 0-2-2m2 2 2-2M8 14h4"
        stroke="currentColor"
        strokeWidth="1.5"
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

function IconDebug() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="6.5" y="7" width="7" height="8.5" rx="3.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 7V5.5a2 2 0 0 1 4 0V7M3.5 9.5h3M13.5 9.5h3M3.5 13h3M13.5 13h3M5 6.5l1.8 1.5M15 6.5 13.2 8"
        stroke="currentColor"
        strokeWidth="1.5"
      />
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

function IconSeries() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3" y="3.5" width="4" height="13" stroke="currentColor" strokeWidth="1.5" />
      <rect x="8.5" y="3.5" width="4" height="13" stroke="currentColor" strokeWidth="1.5" />
      <path d="M14 4.5l3 11.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function IconInfo() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 9v4.5M10 6.2v.6" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function IconLock() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="4.5" y="9" width="11" height="8" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function IconFocus() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.5 7.5V3.5h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function IconFocusExit() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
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
  if (op === "analyze") return "Director";
  if (op === "generate") return "Audio";
  if (op === "image") return "Artwork";
  return "Edit";
}

function formatTokenCount(count: number): string {
  if (count <= 0) return "0";
  return count.toLocaleString();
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
        if (block.kind === "heading") return <h3 key={idx}>{block.text}</h3>;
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
  onDuration,
}: {
  src: string;
  downloadUrl: string;
  version: number;
  onDuration?: (seconds: number) => void;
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

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) await el.play().catch(() => {});
    else el.pause();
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
        onEnded={() => setPlaying(false)}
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
        <span className="transport-time-muted">
          {" "}
          / {duration > 0 ? formatDuration(duration) : "--:--"}
        </span>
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

type ThemeMode = "dark" | "light";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

function syncThemeColorMeta(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const meta = document.getElementById("theme-color-meta");
  if (meta) {
    meta.setAttribute("content", theme === "light" ? "#f9f8f4" : "#0e0f0e");
  }
}

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  return Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
}

function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState<boolean>(isRunningStandalone);

  useEffect(() => {
    const media = window.matchMedia?.("(display-mode: standalone)");
    const onDisplayModeChange = () => setStandalone(isRunningStandalone());
    media?.addEventListener?.("change", onDisplayModeChange);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      media?.removeEventListener?.("change", onDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return;
    const promptEvent = deferredPrompt;
    setDeferredPrompt(null);
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Ignore dismissed or aborted browser install prompt
    }
  }, [deferredPrompt]);

  return { canInstall: Boolean(deferredPrompt) && !standalone, promptInstall };
}

function getSystemTheme(): ThemeMode {
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function readStoredThemeOverride(): ThemeMode | null {
  try {
    const saved = localStorage.getItem("resonare-theme");
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

function applyThemeToDocument(override: ThemeMode | null, resolved: ThemeMode): void {
  if (typeof document === "undefined") return;
  if (override) {
    document.documentElement.dataset.theme = override;
  } else {
    delete document.documentElement.dataset.theme;
  }
  const csMeta = document.querySelector('meta[name="color-scheme"]');
  if (csMeta) {
    csMeta.setAttribute("content", override ?? "light dark");
  }
  syncThemeColorMeta(resolved);
}

function useThemePreference(): { theme: ThemeMode; toggleTheme: () => void } {
  const [override, setOverride] = useState<ThemeMode | null>(readStoredThemeOverride);
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(getSystemTheme);

  const theme: ThemeMode = override ?? systemTheme;

  useEffect(() => {
    applyThemeToDocument(override, theme);
  }, [override, theme]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMediaChange = () => setSystemTheme(media?.matches ? "dark" : "light");
    media?.addEventListener?.("change", onMediaChange);

    const onStorage = (event: StorageEvent) => {
      if (event.key === "resonare-theme") {
        setOverride(event.newValue === "light" || event.newValue === "dark" ? event.newValue : null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      media?.removeEventListener?.("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const currentSystem = getSystemTheme();
    const currentEffective = override ?? currentSystem;
    const target: ThemeMode = currentEffective === "dark" ? "light" : "dark";
    const nextOverride: ThemeMode | null = target === currentSystem ? null : target;
    setOverride(nextOverride);
    try {
      if (nextOverride) {
        localStorage.setItem("resonare-theme", nextOverride);
      } else {
        localStorage.removeItem("resonare-theme");
      }
    } catch {
      // Ignore storage errors while still applying theme in memory
    }
  }, [override]);

  return { theme, toggleTheme };
}

function SharedTakeView({ sceneId, takeId }: { sceneId: string; takeId: string }) {
  const { theme, toggleTheme } = useThemePreference();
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

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(window.location.href);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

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
          <a
            className="btn-quiet"
            href="/"
            style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
          >
            Library
          </a>
          <button
            type="button"
            className="icon-btn"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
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
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={copied ? "Link copied" : "Copy share link"}
                onClick={() => void handleCopy()}
              >
                {copied ? <IconCheck /> : <IconLink />}
              </button>
            </div>

            <div className="player-block" style={{ borderBlockStart: 0, paddingBlockStart: 0 }}>
              <BroadsheetPlayer
                src={share.audioUrl}
                downloadUrl={share.downloadUrl}
                version={share.take.version}
                onDuration={(dur) => setActualAudioSeconds(dur)}
              />
            </div>

            {share.imageUrl && (
              <div className="artwork-frame">
                <img
                  className="artwork-img"
                  src={share.imageUrl}
                  alt={`Artwork for ${share.sceneTitle}`}
                />
              </div>
            )}

            {share.sceneText && (
              <section className="field">
                <h2 className="field-legend">Scene</h2>
                <div className="share-scene-card">
                  <p className="share-scene-text">{share.sceneText}</p>
                </div>
              </section>
            )}

            {share.take.songPlan && (
              <section className="stack">
                <h2 className="field-legend">Details</h2>
                <SongPlanView plan={share.take.songPlan} />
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
  return <BookApp />;
}

function getInitialDebugMode(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get("debug");
    if (param === "1" || param === "true") return true;
    if (param === "0" || param === "false") return false;
    return localStorage.getItem("resonare-debug-mode") === "1";
  } catch {
    return false;
  }
}

function getInitialFocusMode(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get("focus");
    if (param === "1" || param === "true") return true;
    if (param === "0" || param === "false") return false;
    return localStorage.getItem("resonare-focus-mode") === "1";
  } catch {
    return false;
  }
}

function getInitialCommentsOpen(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get("comments");
    return param === "1" || param === "true";
  } catch {
    return false;
  }
}

function BookApp() {
  const { theme, toggleTheme } = useThemePreference();
  const [debugMode, setDebugMode] = useState<boolean>(getInitialDebugMode);
  const [focusMode, setFocusMode] = useState<boolean>(getInitialFocusMode);
  const [commentsOpen, setCommentsOpen] = useState<boolean>(getInitialCommentsOpen);
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [seriesList, setSeriesList] = useState<SeriesSummary[]>([]);
  const [activeBookBundle, setActiveBookBundle] = useState<BookReadBundle | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [scrollRequest, setScrollRequest] = useState<{ chapterId: string; seq: number }>({
    chapterId: "",
    seq: 0,
  });
  const [costs, setCosts] = useState<CostSummary | null>(null);

  // Modals state
  const [newSeriesTitle, setNewSeriesTitle] = useState("");
  const [newSeriesAuthor, setNewSeriesAuthor] = useState("");
  const [newSeriesSynopsis, setNewSeriesSynopsis] = useState("");
  const [newSeriesCategory, setNewSeriesCategory] = useState<BookCategory>("promoted");
  const [creatingSeries, setCreatingSeries] = useState(false);

  const [newBookTitle, setNewBookTitle] = useState("");
  const [newBookAuthor, setNewBookAuthor] = useState("");
  const [newBookCategory, setNewBookCategory] = useState<BookCategory>("promoted");
  const [newBookSeriesId, setNewBookSeriesId] = useState<string>("");
  const [newBookWpm, setNewBookWpm] = useState(DEFAULT_READING_WPM);
  const [creatingBook, setCreatingBook] = useState(false);

  const [targetBookId, setTargetBookId] = useState<string | null>(null);
  const [newChapterKind, setNewChapterKind] = useState<ChapterKind>("chapter");
  const [newChapterTitle, setNewChapterTitle] = useState("");
  const [newChapterText, setNewChapterText] = useState("");
  const [newChapterDirection, setNewChapterDirection] = useState("");
  const [addingChapter, setAddingChapter] = useState(false);

  const [appendTargetChapterId, setAppendTargetChapterId] = useState<string | null>(null);
  const [appendSceneTitle, setAppendSceneTitle] = useState("");
  const [appendSceneText, setAppendSceneText] = useState("");
  const [appendingScene, setAppendingScene] = useState(false);

  const [referenceChapters, setReferenceChapters] = useState<ReferenceStorySummary[]>([]);
  const [importingSlug, setImportingSlug] = useState<string | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const drawerDialogRef = useRef<HTMLDialogElement | null>(null);
  const authDialogRef = useRef<HTMLDialogElement | null>(null);
  const costDialogRef = useRef<HTMLDialogElement | null>(null);
  const newSeriesDialogRef = useRef<HTMLDialogElement | null>(null);
  const newBookDialogRef = useRef<HTMLDialogElement | null>(null);
  const addChapterDialogRef = useRef<HTMLDialogElement | null>(null);
  const appendSceneDialogRef = useRef<HTMLDialogElement | null>(null);
  const samplesDialogRef = useRef<HTMLDialogElement | null>(null);

  const refreshCosts = useCallback(async () => {
    try {
      setCosts(await api.getCosts());
    } catch {
      // Non-blocking
    }
  }, []);

  const refreshBooks = useCallback(async () => {
    const [booksRes, seriesRes] = await Promise.all([
      api.listBooks(),
      api.listSeries().catch(() => ({ series: [] as SeriesSummary[] })),
    ]);
    setBooks(booksRes.books);
    setSeriesList(seriesRes.series);
    return booksRes.books;
  }, []);

  const activeBookBundleRef = useRef<BookReadBundle | null>(null);
  activeBookBundleRef.current = activeBookBundle;
  const debugModeRef = useRef<boolean>(debugMode);
  debugModeRef.current = debugMode;
  const focusModeRef = useRef<boolean>(focusMode);
  focusModeRef.current = focusMode;
  const commentsOpenRef = useRef<boolean>(commentsOpen);
  commentsOpenRef.current = commentsOpen;
  const bootedRef = useRef(false);

  const syncUrlParams = useCallback(
    (
      bookId: string,
      chapterId?: string | null,
      debugOverride?: boolean,
      focusOverride?: boolean,
    ) => {
      const params = new URLSearchParams();
      params.set("book", bookId);
      if (chapterId) params.set("chapter", chapterId);
      const isDebug = debugOverride ?? debugModeRef.current;
      const isFocus = focusOverride ?? focusModeRef.current;
      if (isDebug) params.set("debug", "1");
      if (isFocus) params.set("focus", "1");
      if ((isDebug || isFocus) && commentsOpenRef.current) params.set("comments", "1");
      const nextUrl = `/?${params.toString()}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
    },
    [],
  );

  // Keep debug, focus, and comments toggles synced in the URL without leaking a theme override into shared links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete("theme");
    if (debugMode) {
      params.set("debug", "1");
    } else {
      params.delete("debug");
    }
    if (focusMode) {
      params.set("focus", "1");
    } else {
      params.delete("focus");
    }
    if ((debugMode || focusMode) && commentsOpen) {
      params.set("comments", "1");
    } else {
      params.delete("comments");
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [debugMode, focusMode, commentsOpen]);

  // Press Escape (outside inputs/dialogs) to exit Focused Reading Mode
  useEffect(() => {
    if (!focusMode) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      if (document.querySelector("dialog[open]")) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      ) {
        return;
      }
      setFocusMode(false);
      try {
        localStorage.setItem("resonare-focus-mode", "0");
      } catch {
        // Ignore
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusMode]);

  const openBookAtChapter = useCallback(
    async (
      bookId: string,
      chapterId?: string | null,
      opts: { forceReload?: boolean; scrollToChapter?: boolean } = {},
    ) => {
      setErrorMessage(null);
      setNotice(null);
      drawerDialogRef.current?.close();

      const currentBundle = activeBookBundleRef.current;
      if (!opts.forceReload && currentBundle?.book.id === bookId) {
        const targetId = chapterId ?? currentBundle.chapters[0]?.id ?? null;
        if (targetId) {
          setActiveChapterId(targetId);
          if (opts.scrollToChapter !== false) {
            setScrollRequest((prev) => ({ chapterId: targetId, seq: prev.seq + 1 }));
          }
          syncUrlParams(bookId, targetId);
        }
        return;
      }

      const bundle = await api.getBookRead(bookId);
      setActiveBookBundle(bundle);
      try {
        localStorage.setItem("resonare-last-book", bookId);
      } catch {
        // Ignore
      }
      const targetId =
        (chapterId && bundle.chapters.some((c) => c.id === chapterId) ? chapterId : null) ??
        bundle.chapters[0]?.id ??
        null;
      setActiveChapterId(targetId);
      if (targetId && opts.scrollToChapter) {
        setScrollRequest((prev) => ({ chapterId: targetId, seq: prev.seq + 1 }));
      }
      syncUrlParams(bookId, targetId);
    },
    [syncUrlParams],
  );

  const openInitialChapter = useCallback(
    async (bookList: BookSummary[]) => {
      const params = new URLSearchParams(window.location.search);
      const requestedBook = params.get("book");
      const requestedChapter = params.get("chapter");

      if (requestedChapter) {
        for (const b of bookList) {
          if (b.chapters.some((c) => c.id === requestedChapter)) {
            await openBookAtChapter(b.id, requestedChapter, {
              forceReload: true,
              scrollToChapter: true,
            });
            return;
          }
        }
      }
      if (requestedBook) {
        const match = bookList.find((b) => b.id === requestedBook);
        if (match && match.chapters.length > 0) {
          await openBookAtChapter(match.id, match.chapters[0].id, {
            forceReload: true,
            scrollToChapter: false,
          });
          return;
        }
      }
      try {
        const lastBookId = localStorage.getItem("resonare-last-book");
        const lastBook = lastBookId ? bookList.find((b) => b.id === lastBookId && b.chapters.length > 0) : null;
        if (lastBook) {
          await openBookAtChapter(lastBook.id, lastBook.chapters[0].id, {
            forceReload: true,
            scrollToChapter: false,
          });
          return;
        }
      } catch {
        // Ignore
      }
      const orderedFallback = [
        ...bookList.filter((b) => b.category !== "test"),
        ...bookList.filter((b) => b.category === "test"),
      ];
      for (const b of orderedFallback) {
        if (b.chapters.length > 0) {
          await openBookAtChapter(b.id, b.chapters[0].id, {
            forceReload: true,
            scrollToChapter: false,
          });
          return;
        }
      }
      setActiveBookBundle(null);
      setActiveChapterId(null);
    },
    [openBookAtChapter],
  );

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const status = await api.authStatus();
        if (cancelled) return;
        setAuth(status);
        const [bookList, flagRes] = await Promise.all([
          refreshBooks(),
          api.getFlags().catch(() => null),
        ]);
        if (status.authenticated) {
          void refreshCosts();
        }
        if (!cancelled && flagRes?.flags) setFlags(flagRes.flags);
        if (!cancelled) await openInitialChapter(bookList);
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : "Failed to load application.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openInitialChapter, refreshBooks, refreshCosts]);

  // Poll automatically whenever any chapter in the active book or library is producing
  const activeBookId = activeBookBundle?.book.id ?? null;
  const anyChapterProducing =
    activeBookBundle?.chapters.some((c) => c.status === "analyzing" || c.status === "producing") ||
    books.some((b) => b.chapters.some((c) => c.status === "analyzing" || c.status === "producing"));

  useEffect(() => {
    if (!anyChapterProducing) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try {
        const [bookList, seriesRes, bundle] = await Promise.all([
          api.listBooks(),
          api.listSeries().catch(() => null),
          activeBookId ? api.getBookRead(activeBookId).catch(() => null) : Promise.resolve(null),
        ]);
        if (stopped) return;
        setBooks(bookList.books);
        if (seriesRes) setSeriesList(seriesRes.series);
        if (bundle) {
          setActiveBookBundle(bundle);
          if (bundle.chapters.every((c) => c.status === "ready" || c.status === "failed")) {
            void refreshCosts();
          }
        }
      } catch {
        // Keep polling
      }
    }, 2500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [activeBookId, anyChapterProducing, refreshCosts]);

  const refreshActiveBookSilently = useCallback(async () => {
    const bookId = activeBookBundleRef.current?.book.id;
    if (!bookId) return;
    try {
      const fresh = await api.getBookRead(bookId);
      setActiveBookBundle((prev) => (prev?.book.id === fresh.book.id ? fresh : prev));
    } catch {
      // Ignore transient network errors when refreshing in background
    }
  }, []);

  // Keep prose & comments synced when returning to the tab/PWA after background agent updates
  useEffect(() => {
    if (!activeBookId) return;
    let lastSyncAt = Date.now();
    const syncIfStale = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastSyncAt < 5000) return;
      lastSyncAt = now;
      void refreshActiveBookSilently();
    };
    document.addEventListener("visibilitychange", syncIfStale);
    window.addEventListener("focus", syncIfStale);
    return () => {
      document.removeEventListener("visibilitychange", syncIfStale);
      window.removeEventListener("focus", syncIfStale);
    };
  }, [activeBookId, refreshActiveBookSilently]);

  const { canInstall, promptInstall } = usePwaInstall();

  const toggleDebugMode = useCallback(() => {
    setDebugMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("resonare-debug-mode", next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("resonare-focus-mode", next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const exitFocusMode = useCallback(() => {
    setFocusMode(false);
    try {
      localStorage.setItem("resonare-focus-mode", "0");
    } catch {
      // Ignore
    }
  }, []);

  const openCostLedger = async () => {
    await refreshCosts();
    costDialogRef.current?.showModal();
  };

  const openNewBookModal = (presetSeriesId = "", presetCategory: BookCategory = "promoted") => {
    drawerDialogRef.current?.close();
    setNewBookTitle("");
    setNewBookAuthor("");
    setNewBookSeriesId(presetSeriesId);
    setNewBookCategory(presetCategory);
    setNewBookWpm(DEFAULT_READING_WPM);
    newBookDialogRef.current?.showModal();
  };

  const handleCreateSeries = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSeriesTitle.trim() || creatingSeries) return;
    setCreatingSeries(true);
    setErrorMessage(null);
    try {
      const res = await api.createSeries({
        title: newSeriesTitle.trim(),
        author: newSeriesAuthor.trim(),
        synopsis: newSeriesSynopsis.trim(),
        category: newSeriesCategory,
      });
      await refreshBooks();
      setNewSeriesTitle("");
      setNewSeriesAuthor("");
      setNewSeriesSynopsis("");
      setNewSeriesCategory("promoted");
      newSeriesDialogRef.current?.close();
      setNotice(`Created series "${res.series.title}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to create series.");
    } finally {
      setCreatingSeries(false);
    }
  };

  const handleToggleSeriesCategory = async (ser: SeriesSummary) => {
    const next: BookCategory = ser.category === "test" ? "promoted" : "test";
    try {
      await api.updateSeries(ser.id, { category: next });
      await refreshBooks();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to move series.");
    }
  };

  const handleDeleteSeries = async (ser: SeriesSummary) => {
    try {
      await api.deleteSeries(ser.id);
      await refreshBooks();
      if (activeBookBundle?.book.seriesId === ser.id) {
        setActiveBookBundle(await api.getBookRead(activeBookBundle.book.id));
      }
      setNotice(`Removed series "${ser.title}" (books kept standalone).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to remove series.");
    }
  };

  const handleAssignBookSeries = async (
    bookId: string,
    seriesId: string | null,
    seriesPosition?: number | null,
  ) => {
    setErrorMessage(null);
    try {
      await api.updateBook(bookId, {
        seriesId,
        ...(seriesPosition !== undefined ? { seriesPosition } : {}),
      });
      const [bundle] = await Promise.all([api.getBookRead(bookId), refreshBooks()]);
      setActiveBookBundle(bundle);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to update series.");
    }
  };

  const handleResetSeriesContext = async (seriesId: string, includeBooks: boolean) => {
    setErrorMessage(null);
    try {
      await api.resetSeriesContext(seriesId, { includeBooks });
      await refreshBooks();
      if (activeBookBundle) {
        setActiveBookBundle(await api.getBookRead(activeBookBundle.book.id));
      }
      setNotice(
        includeBooks
          ? "Series and member book contexts cleared."
          : "Series art & sonic context cleared.",
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to reset series context.");
    }
  };

  const handleCreateBook = async (e: FormEvent) => {
    e.preventDefault();
    if (!newBookTitle.trim() || creatingBook) return;
    setCreatingBook(true);
    setErrorMessage(null);
    try {
      const selectedSeries = newBookSeriesId
        ? seriesList.find((s) => s.id === newBookSeriesId) ?? null
        : null;
      const res = await api.createBook({
        title: newBookTitle.trim(),
        author: newBookAuthor.trim() || selectedSeries?.author || "",
        category: selectedSeries ? selectedSeries.category : newBookCategory,
        seriesId: selectedSeries ? selectedSeries.id : null,
        readingWpm: newBookWpm,
      });
      await refreshBooks();
      setNewBookTitle("");
      setNewBookAuthor("");
      setNewBookSeriesId("");
      setNewBookCategory("promoted");
      setNewBookWpm(DEFAULT_READING_WPM);
      newBookDialogRef.current?.close();
      // Open add chapter modal right away for the newly created book
      setTargetBookId(res.book.id);
      setNewChapterKind("chapter");
      setNewChapterTitle("");
      setNewChapterText("");
      setNewChapterDirection("");
      addChapterDialogRef.current?.showModal();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to create book.");
    } finally {
      setCreatingBook(false);
    }
  };

  const handleToggleBookCategory = async (book: BookSummary) => {
    const next: BookCategory = book.category === "test" ? "promoted" : "test";
    try {
      await api.updateBook(book.id, { category: next });
      await refreshBooks();
      if (activeBookBundle?.book.id === book.id) {
        setActiveBookBundle(await api.getBookRead(book.id));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to move book.");
    }
  };

  const handleDeleteBook = async (book: BookSummary) => {
    try {
      await api.deleteBook(book.id);
      const list = await refreshBooks();
      void refreshCosts();
      if (activeBookBundle?.book.id === book.id) {
        await openInitialChapter(list);
      }
      setNotice(`Deleted "${book.title}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to delete book.");
    }
  };

  const openAddChapterModal = (bookId: string) => {
    drawerDialogRef.current?.close();
    setTargetBookId(bookId);
    setNewChapterKind("chapter");
    setNewChapterTitle("");
    setNewChapterText("");
    setNewChapterDirection("");
    addChapterDialogRef.current?.showModal();
  };

  const handleAddChapter = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetBookId || !newChapterText.trim() || addingChapter) return;
    setAddingChapter(true);
    setErrorMessage(null);
    try {
      const res = await api.createChapter(targetBookId, {
        title: newChapterTitle.trim() || undefined,
        text: newChapterText.trim(),
        kind: newChapterKind,
        direction: newChapterDirection.trim(),
        autoProduce: true,
      });
      await refreshBooks();
      await openBookAtChapter(targetBookId, res.chapter.id, { forceReload: true });
      addChapterDialogRef.current?.close();
      setNotice(`Producing "${res.chapter.title}" automatically...`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to add chapter.");
    } finally {
      setAddingChapter(false);
    }
  };

  const handleAppendScene = async (e: FormEvent) => {
    e.preventDefault();
    const targetChId = appendTargetChapterId ?? activeChapterId;
    if (!targetChId || !appendSceneText.trim() || appendingScene) return;
    setAppendingScene(true);
    setErrorMessage(null);
    try {
      const res = await api.appendSceneToChapter(targetChId, {
        title: appendSceneTitle.trim() || undefined,
        text: appendSceneText.trim(),
        autoProduce: true,
      });
      await refreshBooks();
      await openBookAtChapter(res.chapter.bookId, res.chapter.id, { forceReload: true });
      setAppendSceneTitle("");
      setAppendSceneText("");
      appendSceneDialogRef.current?.close();
      setNotice("Appending and producing scene...");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to append scene.");
    } finally {
      setAppendingScene(false);
    }
  };

  const handleDeleteChapter = async (chapter: Chapter) => {
    const delTitle = chapter.title;
    try {
      await api.deleteChapter(chapter.id);
      const list = await refreshBooks();
      void refreshCosts();
      const updatedBook = list.find((b) => b.id === chapter.bookId);
      if (updatedBook && updatedBook.chapters.length > 0) {
        await openBookAtChapter(updatedBook.id, updatedBook.chapters[0].id, { forceReload: true });
      } else {
        await openInitialChapter(list);
      }
      setNotice(`Deleted "${delTitle}".`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to delete chapter.");
    }
  };

  const handleRetryProduction = async (chapterId: string) => {
    try {
      const res = await api.produceChapter(chapterId, { force: false });
      await openBookAtChapter(res.chapter.bookId, res.chapter.id, { forceReload: true });
      void refreshBooks();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to resume production.");
    }
  };

  const handleSaveWpm = async (measuredWpm: number) => {
    if (!activeBookBundle) return;
    await api.updateBook(activeBookBundle.book.id, { readingWpm: measuredWpm });
    const [bundle] = await Promise.all([
      api.getBookRead(activeBookBundle.book.id),
      refreshBooks(),
    ]);
    setActiveBookBundle(bundle);
    setNotice(`Calibrated book reading speed to ${measuredWpm} WPM.`);
  };

  const handleResetBookContext = async (reproduce: boolean) => {
    if (!activeBookBundle) return;
    setErrorMessage(null);
    try {
      await api.resetBookContext(activeBookBundle.book.id, { reproduce });
      const [bundle] = await Promise.all([
        api.getBookRead(activeBookBundle.book.id),
        refreshBooks(),
      ]);
      setActiveBookBundle(bundle);
      setNotice(
        reproduce
          ? `Context reset for "${bundle.book.title}". Rebuilding chapters...`
          : `Context cleared for "${bundle.book.title}".`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to reset book context.");
    }
  };

  const handleCreateBookComment = async (payload: {
    chapterId: string;
    sceneId?: string | null;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
    quote: string;
    body: string;
    authorName?: string;
  }): Promise<BookComment> => {
    if (!activeBookBundle) {
      throw new Error("No active book.");
    }
    const { comment } = await api.createBookComment(activeBookBundle.book.id, payload);
    setActiveBookBundle((prev) =>
      prev && prev.book.id === comment.bookId
        ? { ...prev, comments: [...(prev.comments ?? []), comment] }
        : prev,
    );
    return comment;
  };

  const handleToggleCommentResolved = async (comment: BookComment): Promise<void> => {
    const nextResolved = !comment.resolved;
    setActiveBookBundle((prev) =>
      prev
        ? {
            ...prev,
            comments: (prev.comments ?? []).map((c) =>
              c.id === comment.id ? { ...c, resolved: nextResolved } : c,
            ),
          }
        : prev,
    );
    try {
      const { comment: updated } = await api.updateBookComment(comment.id, {
        resolved: nextResolved,
      });
      setActiveBookBundle((prev) =>
        prev
          ? {
              ...prev,
              comments: (prev.comments ?? []).map((c) => (c.id === updated.id ? updated : c)),
            }
          : prev,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setActiveBookBundle((prev) =>
          prev
            ? {
                ...prev,
                comments: (prev.comments ?? []).filter((c) => c.id !== comment.id),
              }
            : prev,
        );
        void refreshActiveBookSilently();
        return;
      }
      setActiveBookBundle((prev) =>
        prev
          ? {
              ...prev,
              comments: (prev.comments ?? []).map((c) =>
                c.id === comment.id ? { ...c, resolved: comment.resolved } : c,
              ),
            }
          : prev,
      );
      setErrorMessage(err instanceof Error ? err.message : "Failed to update comment.");
    }
  };

  const handleUpdateBookComment = async (commentId: string, body: string): Promise<void> => {
    try {
      const { comment: updated } = await api.updateBookComment(commentId, { body });
      setActiveBookBundle((prev) =>
        prev
          ? {
              ...prev,
              comments: (prev.comments ?? []).map((c) => (c.id === updated.id ? updated : c)),
            }
          : prev,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setActiveBookBundle((prev) =>
          prev
            ? {
                ...prev,
                comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
              }
            : prev,
        );
        void refreshActiveBookSilently();
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Failed to edit comment.");
    }
  };

  const handleDeleteBookComment = async (commentId: string): Promise<void> => {
    try {
      await api.deleteBookComment(commentId);
      setActiveBookBundle((prev) =>
        prev
          ? {
              ...prev,
              comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
            }
          : prev,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setActiveBookBundle((prev) =>
          prev
            ? {
                ...prev,
                comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
              }
            : prev,
        );
        void refreshActiveBookSilently();
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : "Failed to delete comment.");
    }
  };

  const handleReplyToComment = async (commentId: string, body: string): Promise<BookComment> => {
    try {
      const { comment: updated } = await api.createBookCommentReply(commentId, { body });
      setActiveBookBundle((prev) =>
        prev
          ? {
              ...prev,
              comments: (prev.comments ?? []).map((c) => (c.id === updated.id ? updated : c)),
            }
          : prev,
      );
      return updated;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setActiveBookBundle((prev) =>
          prev
            ? {
                ...prev,
                comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
              }
            : prev,
        );
        void refreshActiveBookSilently();
      } else {
        setErrorMessage(err instanceof Error ? err.message : "Failed to add reply.");
      }
      throw err;
    }
  };

  const handleDeleteBookCommentReply = async (
    commentId: string,
    replyId: string,
  ): Promise<void> => {
    await api.deleteBookCommentReply(replyId);
    setActiveBookBundle((prev) =>
      prev
        ? {
            ...prev,
            comments: (prev.comments ?? []).map((c) =>
              c.id === commentId
                ? { ...c, replies: (c.replies ?? []).filter((r) => r.id !== replyId) }
                : c,
            ),
          }
        : prev,
    );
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

  const handleImportReference = async (slug: string) => {
    if (importingSlug) return;
    setImportingSlug(slug);
    setErrorMessage(null);
    try {
      const res = await api.importReferenceToBook({
        slug,
        autoProduce: true,
        readingWpm: DEFAULT_READING_WPM,
      });
      await refreshBooks();
      await openBookAtChapter(res.book.id, res.chapter.id, { forceReload: true });
      samplesDialogRef.current?.close();
      setNotice(`Imported "${res.chapter.title}" and started automatic production.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to import chapter.");
    } finally {
      setImportingSlug(null);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setAuth({ authRequired: true, authenticated: false });
    setCosts(null);
  };

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginPassword.trim() || loggingIn) return;
    setLoggingIn(true);
    setLoginError(null);
    try {
      await api.login(loginPassword);
      setLoginPassword("");
      setAuth({ authRequired: true, authenticated: true });
      authDialogRef.current?.close();
      void refreshCosts();
      void refreshBooks();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoggingIn(false);
    }
  };

  if (!auth) {
    return <main className="auth-shell" aria-busy="true" />;
  }

  const canEdit = !auth.authRequired || auth.authenticated;
  const showAuthorTools = debugMode && canEdit;
  const promotedSeries = seriesList.filter((s) => s.category !== "test");
  const testSeries = seriesList.filter((s) => s.category === "test");
  const promotedBooks = books.filter((b) => !b.seriesId && b.category !== "test");
  const testBooks = books.filter((b) => !b.seriesId && b.category === "test");
  const promotedTotalCount =
    promotedBooks.length + promotedSeries.reduce((sum, s) => sum + s.books.length, 0);
  const testTotalCount =
    testBooks.length + testSeries.reduce((sum, s) => sum + s.books.length, 0);
  const hasPromotedItems = promotedSeries.length > 0 || promotedBooks.length > 0;
  const hasTestItems = testSeries.length > 0 || testBooks.length > 0;
  const activeBookInTestShelf =
    testBooks.some((b) => b.id === activeBookBundle?.book.id) ||
    testSeries.some((s) => s.books.some((b) => b.id === activeBookBundle?.book.id));

  const renderBookGroup = (book: BookSummary, opts: { inSeries?: boolean } = {}) => (
    <div key={book.id} className={`book-group${opts.inSeries ? " book-group-in-series" : ""}`}>
      <div className="book-group-head">
        <div className="book-group-title-wrap">
          {opts.inSeries && book.seriesPosition && (
            <span className="book-series-pos tabular">Book {book.seriesPosition}</span>
          )}
          <span className="book-group-title">{book.title}</span>
          {debugMode && (
            <span className="book-group-meta tabular">
              {book.readingWpm} WPM
              {canEdit && book.totalCostUsd > 0 ? ` · ${formatUsd(book.totalCostUsd)}` : ""}
            </span>
          )}
        </div>
        {showAuthorTools && (
          <div className="book-group-actions">
            {!opts.inSeries && (
              <button
                type="button"
                className="btn-quiet book-cat-btn"
                title={book.category === "test" ? "Move to Promoted" : "Move to Test"}
                onClick={() => void handleToggleBookCategory(book)}
              >
                {book.category === "test" ? "Promote" : "Test"}
              </button>
            )}
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={`Add chapter or scene to ${book.title}`}
              title="Add chapter or scene"
              onClick={() => openAddChapterModal(book.id)}
            >
              <IconPlus />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm icon-btn-danger"
              aria-label={`Delete book ${book.title}`}
              title="Delete book"
              onClick={() => void handleDeleteBook(book)}
            >
              <IconTrash />
            </button>
          </div>
        )}
      </div>

      {book.chapters.length === 0 ? (
        <p className="book-empty-chapters">No chapters yet.</p>
      ) : (
        <ul className="scene-list">
          {book.chapters.map((ch) => (
            <li key={ch.id}>
              <button
                type="button"
                className="scene-item-btn"
                aria-current={activeChapterId === ch.id ? "true" : undefined}
                onClick={() => void openBookAtChapter(book.id, ch.id)}
              >
                <span className="scene-item-name">{ch.title}</span>
                {debugMode && (
                  <span className="scene-item-meta tabular">
                    {ch.status === "analyzing" || ch.status === "producing" ? (
                      <span className="status-live">{ch.progressLabel || "Producing..."}</span>
                    ) : ch.status === "failed" ? (
                      <span className="status-error">Needs resume</span>
                    ) : (
                      <>
                        <span>{ch.sceneCount} scenes</span>
                        <span aria-hidden="true">·</span>
                        <span>{ch.readyAudioCount} audio</span>
                        {ch.readyImageCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{ch.readyImageCount} img</span>
                          </>
                        )}
                      </>
                    )}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const renderSeriesGroup = (ser: SeriesSummary) => {
    const containsActive = ser.books.some((b) => b.id === activeBookBundle?.book.id);
    return (
      <details
        key={ser.id}
        className="series-group"
        open={containsActive || debugMode || ser.books.length <= 3}
      >
        <summary className="series-group-summary">
          <span className="series-group-name">{ser.title}</span>
          <span className="series-group-count tabular">
            {ser.books.length} {ser.books.length === 1 ? "book" : "books"}
          </span>
        </summary>
        <div className="series-group-body">
          {showAuthorTools && (
            <div className="series-admin-bar">
              <button
                type="button"
                className="btn-quiet book-cat-btn"
                title={ser.category === "test" ? "Move series to Promoted" : "Move series to Test"}
                onClick={() => void handleToggleSeriesCategory(ser)}
              >
                {ser.category === "test" ? "Promote" : "Test"}
              </button>
              <div className="book-group-actions">
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label={`Add book to ${ser.title}`}
                  title="Add book to series"
                  onClick={() => openNewBookModal(ser.id, ser.category)}
                >
                  <IconPlus />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm icon-btn-danger"
                  aria-label={`Remove series ${ser.title} (keeps books)`}
                  title="Remove series (keeps books)"
                  onClick={() => void handleDeleteSeries(ser)}
                >
                  <IconTrash />
                </button>
              </div>
            </div>
          )}
          {ser.books.length === 0 ? (
            <p className="book-empty-chapters">No books in series yet.</p>
          ) : (
            ser.books.map((b) => renderBookGroup(b, { inSeries: true }))
          )}
        </div>
      </details>
    );
  };

  const booksNavList = (
    <>
      <div className="library-head">
        <span className="library-title">Library ({books.length})</span>
        {showAuthorTools && (
          <div className="takes-actions">
            {flags.referenceStory && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Import reference chapter"
                title="Reference chapters"
                onClick={() => void openSamplesModal()}
              >
                <IconBook />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="New series"
              title="New series"
              onClick={() => {
                drawerDialogRef.current?.close();
                newSeriesDialogRef.current?.showModal();
              }}
            >
              <IconSeries />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="New book"
              title="New book"
              onClick={() => openNewBookModal()}
            >
              <IconPlus />
            </button>
          </div>
        )}
      </div>

      {books.length === 0 && seriesList.length === 0 ? (
        <p className="empty-state">
          {showAuthorTools ? "Add a series, book, or reference chapter to begin." : "No books published yet."}
        </p>
      ) : (
        <div className="books-tree">
          {hasPromotedItems && (
            <section className="book-shelf" aria-label="Promoted books">
              <div className="book-shelf-label tabular">Promoted ({promotedTotalCount})</div>
              {promotedSeries.map(renderSeriesGroup)}
              {promotedBooks.map((b) => renderBookGroup(b))}
            </section>
          )}
          {hasTestItems && (
            <details
              className="book-shelf book-shelf-test"
              open={debugMode || !hasPromotedItems || activeBookInTestShelf}
            >
              <summary className="book-shelf-label book-shelf-summary tabular">
                Test ({testTotalCount})
              </summary>
              {testSeries.map(renderSeriesGroup)}
              {testBooks.map((b) => renderBookGroup(b))}
            </details>
          )}
        </div>
      )}
    </>
  );

  const totalSpendLabel = formatUsd(costs?.totalCostUsd ?? 0);

  return (
    <>
      <header
        className={`masthead${
          focusMode
            ? " masthead-focused"
            : chromeVisible || debugMode
              ? ""
              : " masthead-hidden"
        }`}
      >
        <div className="masthead-left">
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Open books library"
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
          {showAuthorTools && (
            <button
              type="button"
              className="spend-btn masthead-desktop-only tabular"
              aria-label={`View cost ledger, real total spend ${totalSpendLabel}`}
              onClick={() => void openCostLedger()}
            >
              <span className="spend-label">Real Spend</span>
              <span className="spend-amount">{totalSpendLabel}</span>
            </button>
          )}
          {debugMode &&
            (canEdit ? (
              auth.authRequired && (
                <button
                  type="button"
                  className="icon-btn masthead-desktop-only"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={() => void handleLogout()}
                >
                  <IconLogout />
                </button>
              )
            ) : (
              <button
                type="button"
                className="icon-btn masthead-desktop-only"
                aria-label="Sign in to generate new chapters"
                title="Sign in to author & generate"
                onClick={() => {
                  setLoginError(null);
                  setLoginPassword("");
                  authDialogRef.current?.showModal();
                }}
              >
                <IconLock />
              </button>
            ))}
          {activeBookBundle && activeBookBundle.chapters.length > 0 && (
            <button
              type="button"
              className={`icon-btn${focusMode ? " icon-btn-active" : ""}`}
              aria-label={focusMode ? "Exit focused reading mode" : "Enter focused reading mode"}
              aria-pressed={focusMode}
              title={focusMode ? "Exit focused reading mode (Esc)" : "Focused reading mode"}
              onClick={toggleFocusMode}
            >
              <IconFocus />
            </button>
          )}
          {canInstall && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Install Resonare app"
              title="Install Resonare app"
              onClick={() => void promptInstall()}
            >
              <IconInstall />
            </button>
          )}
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
            className={`icon-btn${debugMode ? " icon-btn-active" : ""}`}
            aria-label={debugMode ? "Switch to Reader Mode" : "Switch to Debug Mode"}
            aria-pressed={debugMode}
            title={debugMode ? "Debug Mode (on)" : "Debug Mode (off)"}
            onClick={toggleDebugMode}
          >
            <IconDebug />
          </button>
        </div>
      </header>

      {(errorMessage || (!focusMode && notice)) && (
        <div className="status-strip" role="status" aria-live="polite">
          <span className={`status-label ${errorMessage ? "status-error" : ""}`}>
            {errorMessage || notice}
          </span>
          <button
            type="button"
            className="btn-quiet"
            style={{ minBlockSize: "30px", padding: "0 0.5rem" }}
            onClick={() => {
              setErrorMessage(null);
              setNotice(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className={`book-shell${focusMode ? " book-shell-focused" : ""}`}>
        {!focusMode && (
          <aside className="library-rail" aria-label="Books and chapters">
            {booksNavList}
          </aside>
        )}

        <main className="reader-main">
          {activeBookBundle && activeBookBundle.chapters.length > 0 ? (
            <ChapterReader
              book={activeBookBundle.book}
              chapters={activeBookBundle.chapters}
              comments={activeBookBundle.comments ?? []}
              series={activeBookBundle.series ?? null}
              allSeries={seriesList}
              focusChapterId={scrollRequest.chapterId || null}
              focusRequestSeq={scrollRequest.seq}
              debugMode={debugMode}
              focusMode={focusMode}
              commentsOpen={commentsOpen}
              onCommentsOpenChange={setCommentsOpen}
              onExitFocusMode={exitFocusMode}
              canEdit={canEdit}
              onControlsVisibleChange={setChromeVisible}
              onActiveChapterChange={(chId) => {
                setActiveChapterId(chId);
                syncUrlParams(activeBookBundle.book.id, chId);
              }}
              onSelectBook={(bookId) => {
                void openBookAtChapter(bookId, null, {
                  forceReload: true,
                  scrollToChapter: false,
                });
              }}
              onAssignBookSeries={handleAssignBookSeries}
              onResetSeriesContext={handleResetSeriesContext}
              onCreateComment={handleCreateBookComment}
              onUpdateComment={handleUpdateBookComment}
              onToggleCommentResolved={handleToggleCommentResolved}
              onDeleteComment={handleDeleteBookComment}
              onReplyToComment={handleReplyToComment}
              onDeleteCommentReply={handleDeleteBookCommentReply}
              onSaveWpm={handleSaveWpm}
              onOpenAddScene={(chId) => {
                setAppendTargetChapterId(chId);
                setAppendSceneTitle("");
                setAppendSceneText("");
                appendSceneDialogRef.current?.showModal();
              }}
              onDeleteChapter={(ch) => void handleDeleteChapter(ch)}
              onRetryProduction={(chId) => void handleRetryProduction(chId)}
              onResetBookContext={handleResetBookContext}
              onCopyChapterLink={async (ch) => {
                const params = new URLSearchParams();
                params.set("book", activeBookBundle.book.id);
                params.set("chapter", ch.id);
                const shareUrl = `${window.location.origin}/?${params.toString()}`;
                return copyTextToClipboard(shareUrl);
              }}
              icons={{
                play: <IconPlay />,
                pause: <IconPause />,
                trash: <IconTrash />,
                plus: <IconPlus />,
                info: <IconInfo />,
                close: <IconClose />,
                focusExit: <IconFocusExit />,
                link: <IconLink />,
                check: <IconCheck />,
              }}
            />
          ) : (
            <div className="welcome-empty">
              <h2>Your Books</h2>
              <p>
                {canEdit
                  ? "Add a book and paste a chapter or scene. Resonare automatically splits scenes, assigns subtle score or ambience, paints selective closing visuals, and blends audio as you read."
                  : "Sign in to create books and generate chapters."}
              </p>
              <div className="action-row">
                {canEdit ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => newBookDialogRef.current?.showModal()}
                    >
                      New Book
                    </button>
                    {flags.referenceStory && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void openSamplesModal()}
                      >
                        Load Reference Story
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setLoginError(null);
                      setLoginPassword("");
                      authDialogRef.current?.showModal();
                    }}
                  >
                    Sign In
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Author Unlock Passphrase dialog (reading stays public) */}
      <dialog
        ref={authDialogRef}
        aria-labelledby="unlock-dialog-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleUnlockSubmit}>
          <div className="section-header">
            <h1 id="unlock-dialog-title">Sign In to Author</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => authDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="field">
            <label htmlFor="unlock-passphrase">Passphrase</label>
            <div className="password-row">
              <input
                id="unlock-passphrase"
                name="password"
                type={showLoginPassword ? "text" : "password"}
                className="input"
                autoComplete="current-password"
                required
                value={loginPassword}
                onChange={(e) => {
                  setLoginPassword(e.target.value);
                  if (loginError) setLoginError(null);
                }}
              />
              <button
                type="button"
                className="icon-btn"
                aria-pressed={showLoginPassword}
                aria-label={showLoginPassword ? "Hide passphrase" : "Show passphrase"}
                onClick={() => setShowLoginPassword((prev) => !prev)}
              >
                <IconEye shown={showLoginPassword} />
              </button>
            </div>
          </div>
          {loginError && (
            <p className="error-text" role="alert">
              {loginError}
            </p>
          )}
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary" disabled={loggingIn}>
              {loggingIn ? "Signing in..." : "Unlock"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Mobile Books drawer (top-left hamburger stays anchored to open & close in place) */}
      <dialog
        ref={drawerDialogRef}
        className="drawer-dialog"
        aria-label="Books library"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <div className="masthead">
          <div className="masthead-left">
            <button
              type="button"
              className="icon-btn icon-btn-active"
              aria-label="Close books library"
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
        <div style={{ overflowY: "auto", flex: 1 }}>{booksNavList}</div>
        {debugMode && (
          <div className="drawer-debug-footer">
            {showAuthorTools ? (
              <button
                type="button"
                className="spend-btn drawer-spend-btn tabular"
                aria-label={`View cost ledger, real total spend ${totalSpendLabel}`}
                onClick={() => {
                  drawerDialogRef.current?.close();
                  void openCostLedger();
                }}
              >
                <span>Real Spend</span>
                <span className="spend-amount">{totalSpendLabel}</span>
              </button>
            ) : (
              <span className="drawer-auth-hint">Author tools locked</span>
            )}
            {canEdit ? (
              auth.authRequired && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={() => {
                    drawerDialogRef.current?.close();
                    void handleLogout();
                  }}
                >
                  <IconLogout />
                </button>
              )
            ) : (
              <button
                type="button"
                className="icon-btn"
                aria-label="Sign in to generate new chapters"
                title="Sign in to author & generate"
                onClick={() => {
                  drawerDialogRef.current?.close();
                  setLoginError(null);
                  setLoginPassword("");
                  authDialogRef.current?.showModal();
                }}
              >
                <IconLock />
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* New Series dialog */}
      <dialog
        ref={newSeriesDialogRef}
        aria-labelledby="new-series-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleCreateSeries}>
          <div className="section-header">
            <h1 id="new-series-title">New Series</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => newSeriesDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="field">
            <label htmlFor="series-title-input">Series Title</label>
            <input
              id="series-title-input"
              type="text"
              className="input"
              required
              placeholder="The Zenith Chronicles"
              value={newSeriesTitle}
              onChange={(e) => setNewSeriesTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="series-author-input">Author (optional)</label>
            <input
              id="series-author-input"
              type="text"
              className="input"
              placeholder="Author name"
              value={newSeriesAuthor}
              onChange={(e) => setNewSeriesAuthor(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="series-synopsis-input">Premise (optional)</label>
            <textarea
              id="series-synopsis-input"
              className="textarea"
              rows={3}
              placeholder="Shared world premise carried across books..."
              value={newSeriesSynopsis}
              onChange={(e) => setNewSeriesSynopsis(e.target.value)}
            />
          </div>
          <div className="radio-row" role="radiogroup" aria-label="Series shelf">
            <label className="radio-option">
              <input
                type="radio"
                name="seriesCategory"
                value="promoted"
                className="visually-hidden"
                checked={newSeriesCategory === "promoted"}
                onChange={() => setNewSeriesCategory("promoted")}
              />
              <span>Promoted</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="seriesCategory"
                value="test"
                className="visually-hidden"
                checked={newSeriesCategory === "test"}
                onChange={() => setNewSeriesCategory("test")}
              />
              <span>Test</span>
            </label>
          </div>
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary" disabled={creatingSeries}>
              {creatingSeries ? "Creating..." : "Create Series"}
            </button>
          </div>
        </form>
      </dialog>

      {/* New Book dialog */}
      <dialog
        ref={newBookDialogRef}
        aria-labelledby="new-book-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleCreateBook}>
          <div className="section-header">
            <h1 id="new-book-title">New Book</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => newBookDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="field">
            <label htmlFor="book-title-input">Book Title</label>
            <input
              id="book-title-input"
              type="text"
              className="input"
              required
              placeholder="Zenith Empire"
              value={newBookTitle}
              onChange={(e) => setNewBookTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="book-author-input">Author (optional)</label>
            <input
              id="book-author-input"
              type="text"
              className="input"
              placeholder="Author name"
              value={newBookAuthor}
              onChange={(e) => setNewBookAuthor(e.target.value)}
            />
          </div>
          {seriesList.length > 0 && (
            <div className="field">
              <label htmlFor="book-series-select">Series (optional)</label>
              <select
                id="book-series-select"
                className="input"
                value={newBookSeriesId}
                onChange={(e) => setNewBookSeriesId(e.target.value)}
              >
                <option value="">Standalone book</option>
                {seriesList.map((ser) => (
                  <option key={ser.id} value={ser.id}>
                    {ser.title} ({ser.books.length} {ser.books.length === 1 ? "book" : "books"})
                  </option>
                ))}
              </select>
            </div>
          )}
          {!newBookSeriesId && (
            <div className="radio-row" role="radiogroup" aria-label="Library shelf">
              <label className="radio-option">
                <input
                  type="radio"
                  name="bookCategory"
                  value="promoted"
                  className="visually-hidden"
                  checked={newBookCategory === "promoted"}
                  onChange={() => setNewBookCategory("promoted")}
                />
                <span>Promoted</span>
              </label>
              <label className="radio-option">
                <input
                  type="radio"
                  name="bookCategory"
                  value="test"
                  className="visually-hidden"
                  checked={newBookCategory === "test"}
                  onChange={() => setNewBookCategory("test")}
                />
                <span>Test</span>
              </label>
            </div>
          )}
          <div className="field">
            <div className="bound-label tabular">
              <label htmlFor="book-wpm-input">Reading Speed</label>
              <span>{newBookWpm} WPM</span>
            </div>
            <input
              id="book-wpm-input"
              type="range"
              min={MIN_READING_WPM}
              max={MAX_READING_WPM}
              step={10}
              value={newBookWpm}
              onChange={(e) => setNewBookWpm(Number(e.target.value))}
            />
          </div>
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary" disabled={creatingBook}>
              {creatingBook ? "Creating..." : "Create Book"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Add Chapter or Scene dialog */}
      <dialog
        ref={addChapterDialogRef}
        className="cost-dialog"
        aria-labelledby="add-chapter-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleAddChapter}>
          <div className="section-header">
            <h1 id="add-chapter-title">Add to Book</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => addChapterDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="radio-row" role="radiogroup" aria-label="Content type">
            <label className="radio-option">
              <input
                type="radio"
                name="chapterKind"
                value="chapter"
                className="visually-hidden"
                checked={newChapterKind === "chapter"}
                onChange={() => setNewChapterKind("chapter")}
              />
              <span>Full Chapter (Auto-Split)</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="chapterKind"
                value="scene"
                className="visually-hidden"
                checked={newChapterKind === "scene"}
                onChange={() => setNewChapterKind("scene")}
              />
              <span>Single Scene</span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="chapter-title-input">Title (optional)</label>
            <input
              id="chapter-title-input"
              type="text"
              className="input"
              placeholder="Chapter 1: Another Dawn"
              value={newChapterTitle}
              onChange={(e) => setNewChapterTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="chapter-text-input">Prose</label>
            <textarea
              id="chapter-text-input"
              className="textarea"
              required
              placeholder="Paste the chapter or scene text..."
              value={newChapterText}
              onChange={(e) => setNewChapterText(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="chapter-dir-input">Overall Direction (optional)</label>
            <input
              id="chapter-dir-input"
              type="text"
              className="input"
              placeholder="Restrained prestige cinema, subtle wind ambience..."
              value={newChapterDirection}
              onChange={(e) => setNewChapterDirection(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary" disabled={addingChapter}>
              {addingChapter ? "Starting..." : "Add & Auto-Produce"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Append Scene dialog */}
      <dialog
        ref={appendSceneDialogRef}
        aria-labelledby="append-scene-title"
        {...({ closedby: "any" } as Record<string, string>)}
      >
        <form className="dialog-body" onSubmit={handleAppendScene}>
          <div className="section-header">
            <h1 id="append-scene-title">Add Scene to Chapter</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => appendSceneDialogRef.current?.close()}
            >
              <IconClose />
            </button>
          </div>
          <div className="field">
            <label htmlFor="append-scene-title-in">Scene Title (optional)</label>
            <input
              id="append-scene-title-in"
              type="text"
              className="input"
              value={appendSceneTitle}
              onChange={(e) => setAppendSceneTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="append-scene-text-in">Scene Text</label>
            <textarea
              id="append-scene-text-in"
              className="textarea"
              required
              value={appendSceneText}
              onChange={(e) => setAppendSceneText(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary" disabled={appendingScene}>
              {appendingScene ? "Adding..." : "Add & Produce Scene"}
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
            <h1 id="samples-dialog-title">Reference Stories</h1>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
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
                disabled={importingSlug !== null}
                onClick={() => void handleImportReference(ch.slug)}
              >
                <span className="scene-item-name">{ch.title}</span>
                <span className="scene-item-meta tabular">
                  {importingSlug === ch.slug
                    ? "Importing & producing..."
                    : `${ch.wordCount.toLocaleString()} words · Auto-produce at 400 WPM`}
                </span>
              </button>
            ))}
          </div>
        </div>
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
                      <th className="num">Input</th>
                      <th className="num">Output</th>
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
                        <td className="num">{formatUsd(row.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {costs && costs.events.length > 0 && (
            <section className="field">
              <h2>History</h2>
              <div className="cost-table-wrap">
                <table className="cost-table tabular">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Item</th>
                      <th>Action</th>
                      <th>Model</th>
                      <th className="num">Real</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.events.slice(0, 60).map((ev) => (
                      <tr key={ev.id}>
                        <td>{new Date(ev.createdAt).toLocaleString()}</td>
                        <td>{ev.sceneTitle}</td>
                        <td>{operationLabel(ev.operation)}</td>
                        <td>{ev.model}</td>
                        <td className="num">{formatUsd(ev.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="cost-footnote tabular">
            Rates: lyria-4 $0.10 flat/track · gemini-4-neon $3.00/1M in ($0.15/1M cached),
            $15.00/1M out+thought · gemini-nano-banana-2.1 $0.0336/1K image + tokens.
          </p>
        </div>
      </dialog>
    </>
  );
}
