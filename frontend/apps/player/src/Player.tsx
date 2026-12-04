import type {
  PlayerCommand,
  PlayerState,
  PlayerTheme,
  WatermarkLayer,
} from '@vaultstream/player-sdk';
import {
  type CSSProperties,
  type KeyboardEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { type Chapter, PlaybackError, type Session, withCdnQuery } from './api';
import { type Bridge, createBridge } from './bridge';
import { chapterAt } from './chapters';
import type { ChatClient } from './chat/client';
import { createEngine, type Engine, encryptedMediaAvailable } from './engine';
import { errorTitle } from './errors';
import { formatTime, qualityLabel } from './format';
import { Heartbeat } from './heartbeat';
import { reportIntegrity } from './integrity';
import {
  behindLive,
  clampToRange,
  EMPTY_RANGE,
  isAtLiveEdge,
  liveTolerance,
  type SeekRange,
  timeAtFraction,
  validRange,
} from './live';
import type { DemoMedia, MediaLike } from './media';
import type { DisplayParams } from './params';
import {
  AirPlayIcon,
  CaptionsIcon,
  ChatIcon,
  CloseIcon,
  FullscreenIcon,
  LockIcon,
  PauseIcon,
  PipIcon,
  PlayIcon,
  ReplayIcon,
  SearchIcon,
  SettingsIcon,
  SkipIcon,
  VolumeIcon,
} from './ui/icons';
import { LiveBadge, LiveScrubber } from './ui/LiveControls';
import { Menu, type MenuItem } from './ui/Menu';
import { ProgressBar } from './ui/ProgressBar';
import { useMediaState } from './useMediaState';
import { at, type Cue, parseThumbnails, parseVtt, type Thumbnail } from './vtt';
import { Watermark } from './watermark';

export interface CaptionTrack {
  id: string;
  language: string;
  label: string;
  isDefault: boolean;
  load: () => Promise<Cue[]>;
}

export type PlayerSource =
  | { kind: 'session'; session: Session }
  | { kind: 'demo'; media: DemoMedia; tracks: CaptionTrack[]; chapters: Chapter[]; title: string };

type MenuName = 'settings' | 'speed' | 'quality' | 'captions' | null;

// Chat and polls load only for live streams that have them, so videos don't pay for them.
const ChatPanel = lazy(() => import('./chat/ChatPanel').then((m) => ({ default: m.ChatPanel })));
const PollOverlay = lazy(() => import('./chat/PollCard').then((m) => ({ default: m.PollOverlay })));
/** Below this width the chat covers the video instead of sitting beside it. */
const COMPACT_WIDTH = 640;

const HIDE_CONTROLS_MS = 2600;
const RESUME_MIN_SECONDS = 10;
const CAPTION_SIZES = {
  small: 'clamp(11px, 3.6vh, 30px)',
  medium: 'clamp(12px, 4.6vh, 38px)',
  large: 'clamp(14px, 5.8vh, 48px)',
};

const resumeKey = (videoId: string) => `vs-resume:${videoId}`;

function loadResume(videoId: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(resumeKey(videoId)));
    return value > RESUME_MIN_SECONDS ? value : null;
  } catch {
    return null; // storage blocked in third-party iframes on some browsers
  }
}

function saveResume(videoId: string, time: number, duration: number) {
  try {
    if (time > RESUME_MIN_SECONDS && time < duration - RESUME_MIN_SECONDS)
      window.localStorage.setItem(resumeKey(videoId), String(Math.floor(time)));
    else window.localStorage.removeItem(resumeKey(videoId));
  } catch {
    /* ignore */
  }
}

/** Seconds buffered ahead of the playhead. */
function bufferAhead(media: MediaLike): number {
  const ranges = media.buffered;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= media.currentTime + 0.5 && ranges.end(i) >= media.currentTime)
      return ranges.end(i) - media.currentTime;
  }
  return 0;
}

function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const SHAPES = { circle: 'rounded-full', rounded: 'rounded-2xl', square: 'rounded-md' } as const;

function IconButton({
  label,
  onClick,
  children,
  pressed,
  expanded,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  pressed?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="grid size-9 shrink-0 place-items-center rounded-md text-[22px] text-white/90 transition hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
    >
      {children}
    </button>
  );
}

export function Player({
  source,
  params,
  theme,
  watermark,
  onPreview,
}: {
  source: PlayerSource;
  params: DisplayParams;
  theme: PlayerTheme;
  watermark: WatermarkLayer[];
  onPreview?: (command: Extract<PlayerCommand, { type: 'preview' }>) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<Engine | null>(null);
  /** Settles once the last engine has let go of the video element (see the engine effect). */
  const engineReleased = useRef<Promise<void>>(Promise.resolve());
  const bridgeRef = useRef<Bridge | null>(null);
  const [media, setMedia] = useState<MediaLike | null>(
    source.kind === 'demo' ? source.media : null,
  );
  const mediaRef = useRef<MediaLike | null>(media);
  mediaRef.current = media;
  const [error, setError] = useState<PlaybackError | null>(null);
  const [ready, setReady] = useState(source.kind === 'demo');
  const [qualities, setQualities] = useState<number[]>(
    source.kind === 'demo' ? [1080, 720, 480] : [],
  );
  const [quality, setQuality] = useState(source.kind === 'demo' ? 1080 : 0);
  const [autoQuality, setAutoQuality] = useState(true);
  const [menu, setMenu] = useState<MenuName>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [thumbnails, setThumbnails] = useState<Thumbnail[]>([]);
  const state = useMediaState(media);

  const session = source.kind === 'session' ? source.session : null;
  const isLive = !!session?.isLive;
  const dvrWindow = isLive ? Math.max(0, session?.dvrWindow ?? 0) : 0;
  const tolerance = liveTolerance(
    session?.live?.segmentSeconds ?? 4,
    session?.live?.latencyMode ?? 'normal',
  );
  const chatConfig = isLive && session?.chat && session.chat.mode !== 'off' ? session.chat : null;
  const [range, setRange] = useState<SeekRange>(EMPTY_RANGE);
  const [streamEnded, setStreamEnded] = useState(false);
  const [keepWatching, setKeepWatching] = useState(false);
  const [chatClient, setChatClient] = useState<ChatClient | null>(null);
  /** null: the default for the player's size (open beside the video, closed when it would cover it). */
  const [chatOpen, setChatOpen] = useState<boolean | null>(null);
  const [compact, setCompact] = useState(false);
  const chapters = theme.chapters
    ? session
      ? session.chapters
      : source.kind === 'demo'
        ? source.chapters
        : []
    : [];
  const tracks = useMemo<CaptionTrack[]>(() => {
    if (source.kind === 'demo') return source.tracks;
    return source.session.captions.map((c) => ({
      id: String(c.id),
      language: c.language,
      label: c.label,
      isDefault: c.default,
      load: async () => {
        const response = await fetch(c.url, { credentials: 'omit' });
        if (!response.ok) throw new Error(`captions ${response.status}`);
        return parseVtt(await response.text());
      },
    }));
  }, [source]);
  const [trackId, setTrackId] = useState<string | null>(() => {
    const wanted = params.ccLanguage?.toLowerCase();
    const match = wanted ? tracks.find((t) => t.language.toLowerCase() === wanted) : undefined;
    return (match ?? tracks.find((t) => t.isDefault))?.id ?? null;
  });
  const lastTrack = useRef<string | null>(trackId ?? tracks[0]?.id ?? null);
  const cueCache = useRef(new Map<string, Cue[]>());
  const [cues, setCues] = useState<Cue[]>([]);
  const [searchCues, setSearchCues] = useState<Cue[]>([]);

  const lite = params.litemode;
  const customControls = params.controls === 'on';
  const primary = params.primaryColor ?? theme.primaryColor;

  // ------------------------------------------------------------------ bridge to the page
  // Created first, so the effects below can already send events.
  const onCommand = useRef<(command: PlayerCommand) => void>(() => undefined);
  useEffect(() => {
    const bridge = createBridge((command) => onCommand.current(command));
    bridgeRef.current = bridge;
    return () => {
      bridge.destroy();
      bridgeRef.current = null;
    };
  }, []);

  // ------------------------------------------------------------------ engine
  useEffect(() => {
    if (source.kind !== 'session') return;
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let engine: Engine | null = null;
    setMedia(video);
    // Engines take turns on the one video element: a new engine starts only after the previous
    // one is destroyed. Otherwise a late destroy (React's double effect run in development, or a
    // quick source change) detaches the element from the engine that replaced it.
    const previous = engineReleased.current;
    let release!: () => void;
    engineReleased.current = new Promise<void>((resolve) => (release = resolve));
    previous
      .then(() =>
        cancelled
          ? null
          : createEngine(video, source.session, {
              onQualityChange: (height) => {
                setQuality(height);
                bridgeRef.current?.send({ type: 'qualitychange', height });
              },
              onError: (err) => !cancelled && setError(err),
            }),
      )
      .then(async (created) => {
        if (!created) return release();
        if (cancelled) {
          await created.destroy();
          return release();
        }
        engine = created;
        engineRef.current = created;
        setQualities(created.qualities());
        setQuality(created.current());
        if (params.speed) video.playbackRate = params.speed;
        if (params.startTime) video.currentTime = params.startTime;
        setReady(true);
      })
      .catch((err: unknown) => {
        release();
        if (cancelled) return;
        setError(
          err instanceof PlaybackError
            ? err
            : new PlaybackError('playback_error', 'This video could not be loaded.'),
        );
      });
    return () => {
      cancelled = true;
      engineRef.current = null;
      if (engine) void engine.destroy().finally(release);
    };
  }, [source, params.speed, params.startTime]);

  // ------------------------------------------------------------------ live: edge, chat, end
  const currentRange = useCallback(
    (): SeekRange => engineRef.current?.seekRange() ?? EMPTY_RANGE,
    [],
  );
  useEffect(() => {
    if (!isLive || !ready) return;
    // The edge moves even while paused, so poll rather than wait for media events.
    const update = () => {
      const next = currentRange();
      setRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [isLive, ready, currentRange]);

  useEffect(() => {
    if (!isLive || !media) return;
    // An ended live playlist (the broadcast stopped) plays out to the end.
    const onEnded = () => setStreamEnded(true);
    media.addEventListener('ended', onEnded);
    return () => media.removeEventListener('ended', onEnded);
  }, [isLive, media]);

  useEffect(() => {
    if (!chatConfig) return;
    let cancelled = false;
    let client: ChatClient | null = null;
    let unsubscribe: (() => void) | undefined;
    void import('./chat/client').then(({ ChatClient: Client }) => {
      if (cancelled) return;
      const created = new Client({ chat: chatConfig });
      client = created;
      unsubscribe = created.subscribe(() => {
        const status = created.getState().streamStatus;
        if (status === 'ended') setStreamEnded(true);
      });
      created.connect();
      setChatClient(created);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
      client?.destroy();
      setChatClient(null);
    };
  }, [chatConfig]);

  useEffect(() => {
    const el = root.current;
    if (!isLive || !el) return;
    const measure = () => setCompact(el.clientWidth < COMPACT_WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isLive]);

  // ------------------------------------------------------------------ start: resume, autoplay
  useEffect(() => {
    if (!ready || !media) return;
    const videoId = isLive ? undefined : session?.video.id;
    const saved =
      videoId && theme.autoResume !== 'off' && !params.startTime ? loadResume(videoId) : null;
    if (saved && theme.autoResume === 'auto') media.currentTime = saved;
    if (saved && theme.autoResume === 'ask') setResumeAt(saved);
    else if (params.autoplay) {
      media.muted = true; // browsers only autoplay muted video
      media.play().catch(() => undefined);
    }
    bridgeRef.current?.send({
      type: 'ready',
      duration: Number.isFinite(media.duration) ? media.duration : 0,
      qualities: engineRef.current?.qualities() ?? qualities,
    });
    // Run once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, media]);

  // ------------------------------------------------------------------ commands from the page
  const snapshot = (): PlayerState => {
    const m = mediaRef.current;
    return {
      currentTime: m?.currentTime ?? 0,
      duration: m && Number.isFinite(m.duration) ? m.duration : 0,
      paused: m?.paused ?? true,
      ended: m?.ended ?? false,
      playbackRate: m?.playbackRate ?? 1,
      quality,
      qualities,
      ready,
    };
  };
  onCommand.current = (command) => {
    const m = mediaRef.current;
    switch (command.type) {
      case 'hello':
        if (ready) bridgeRef.current?.send({ type: 'state', requestId: 'hello', ...snapshot() });
        return;
      case 'getState':
        bridgeRef.current?.send({ type: 'state', requestId: command.requestId, ...snapshot() });
        return;
      case 'play':
        m?.play().catch(() => undefined);
        return;
      case 'pause':
        m?.pause();
        return;
      case 'seek':
        if (m && Number.isFinite(command.time)) m.currentTime = Math.max(0, command.time);
        return;
      case 'setSpeed':
        if (m && command.rate >= 0.25 && command.rate <= 4) m.playbackRate = command.rate;
        return;
      case 'setQuality':
        chooseQuality(command.height);
        return;
      case 'preview':
        if (source.kind === 'demo') onPreview?.(command);
        return;
      case 'integrity':
        if (!session) return;
        void reportIntegrity(session.sessionToken, command).then((answer) =>
          bridgeRef.current?.send({ type: 'integrity', ...answer }),
        );
        return;
    }
  };
  useEffect(() => {
    if (!media) return;
    let lastSent = 0;
    let lastSaved = 0;
    // Live streams have nowhere to resume to.
    const videoId = session && !session.isLive ? session.video.id : undefined;
    const send = bridgeRef.current;
    const onPlay = () => {
      setResumeAt(null);
      send?.send({ type: 'play' });
    };
    const onPause = () => {
      send?.send({ type: 'pause' });
      if (videoId) saveResume(videoId, media.currentTime, media.duration);
    };
    const onEnded = () => {
      send?.send({ type: 'ended' });
      if (videoId) saveResume(videoId, 0, media.duration);
    };
    const onTime = () => {
      const now = performance.now();
      if (now - lastSent >= 250) {
        lastSent = now;
        send?.send({
          type: 'timeupdate',
          currentTime: media.currentTime,
          duration: Number.isFinite(media.duration) ? media.duration : 0,
        });
      }
      if (videoId && !media.paused && now - lastSaved > 5000) {
        lastSaved = now;
        saveResume(videoId, media.currentTime, media.duration);
      }
    };
    media.addEventListener('play', onPlay);
    media.addEventListener('pause', onPause);
    media.addEventListener('ended', onEnded);
    media.addEventListener('timeupdate', onTime);
    return () => {
      media.removeEventListener('play', onPlay);
      media.removeEventListener('pause', onPause);
      media.removeEventListener('ended', onEnded);
      media.removeEventListener('timeupdate', onTime);
    };
  }, [media, session]);

  // ------------------------------------------------------------------ heartbeats (sessions only)
  const heartbeatRef = useRef<Heartbeat | null>(null);
  useEffect(() => {
    if (!session || !media) return;
    const heartbeat = new Heartbeat({
      sessionToken: session.sessionToken,
      encryptedMedia: encryptedMediaAvailable,
      isLive: !!session.isLive,
      snapshot: () => {
        const stats = engineRef.current?.stats();
        return {
          position: media.currentTime,
          rendition: { height: stats?.height ?? 0, bitrate: stats?.bitrate ?? 0 },
          bufferSeconds: bufferAhead(media),
          droppedFrames: stats?.droppedFrames ?? 0,
        };
      },
      onStop: (stop) => {
        // The viewer was blocked: the session is revoked, so stop and say why.
        media.pause();
        const engine = engineRef.current;
        engineRef.current = null;
        void engine?.destroy();
        setError(new PlaybackError(stop.code, stop.message));
      },
    });
    heartbeatRef.current = heartbeat;
    const handlers: [string, () => void][] = [
      ['playing', () => heartbeat.playingNow()],
      ['pause', () => !media.ended && heartbeat.paused()],
      ['seeking', () => heartbeat.seeking()],
      ['seeked', () => heartbeat.seeked()],
      ['ended', () => heartbeat.ended()],
      ['timeupdate', () => heartbeat.sample(media.currentTime)],
    ];
    handlers.forEach(([name, fn]) => media.addEventListener(name, fn));
    return () => {
      handlers.forEach(([name, fn]) => media.removeEventListener(name, fn));
      heartbeat.destroy();
      heartbeatRef.current = null;
    };
  }, [session, media]);

  useEffect(() => {
    if (!error) return;
    bridgeRef.current?.send({ type: 'error', code: error.code, message: error.message });
    heartbeatRef.current?.error(error.code, error.message);
  }, [error]);

  // ------------------------------------------------------------------ watermark
  const watermarkRef = useRef<Watermark | null>(null);
  useEffect(() => {
    if (!root.current) return;
    const mark = new Watermark(root.current, watermark, () => {
      if (source.kind !== 'session') return;
      mediaRef.current?.pause();
      setError(
        new PlaybackError(
          'tampered',
          'Playback stopped because the video overlay was changed. Reload the page to continue.',
        ),
      );
    });
    watermarkRef.current = mark;
    return () => mark.destroy();
    // The overlay lives as long as the player; layer changes go through update() below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  useEffect(() => watermarkRef.current?.update(watermark), [watermark]);

  // ------------------------------------------------------------------ captions and thumbnails
  useEffect(() => {
    let cancelled = false;
    const load = (id: string | null, apply: (cues: Cue[]) => void) => {
      const track = tracks.find((t) => t.id === id);
      if (!track) return apply([]);
      const cached = cueCache.current.get(track.id);
      if (cached) return apply(cached);
      track
        .load()
        .then((loaded) => {
          cueCache.current.set(track.id, loaded);
          if (!cancelled) apply(loaded);
        })
        .catch(() => !cancelled && apply([]));
    };
    load(trackId, setCues);
    if (theme.captionSearch && searchOpen) load(trackId ?? lastTrack.current, setSearchCues);
    return () => {
      cancelled = true;
    };
  }, [trackId, tracks, searchOpen, theme.captionSearch]);

  useEffect(() => {
    const url = session?.sources.thumbnails;
    if (!url || !ready || !theme.progressBar) return;
    let cancelled = false;
    fetch(withCdnQuery(url, session), { credentials: 'omit' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((text) => !cancelled && setThumbnails(parseThumbnails(text, url)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session, ready, theme.progressBar]);

  // ------------------------------------------------------------------ controls behaviour
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setActive(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setActive(false), HIDE_CONTROLS_MS);
  }, []);
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const togglePlay = () => {
    if (!media || error) return;
    if (media.paused || media.ended) media.play().catch(() => undefined);
    else media.pause();
  };
  const seekTo = (time: number) => {
    if (!media) return;
    if (isLive) {
      media.currentTime = clampToRange(currentRange(), time);
      return;
    }
    media.currentTime = Math.min(Math.max(0, time), state.duration || time);
  };
  const goLive = () => {
    if (!media) return;
    const edge = currentRange();
    if (validRange(edge)) media.currentTime = edge.end;
    media.play().catch(() => undefined);
  };
  const skip = (delta: number) => seekTo((media?.currentTime ?? 0) + delta);
  const setVolume = (value: number) => {
    if (!media) return;
    media.volume = value;
    media.muted = value === 0;
  };
  const toggleMute = () => {
    if (!media) return;
    if (media.muted || media.volume === 0) {
      media.muted = false;
      if (media.volume === 0) media.volume = 0.6;
    } else media.muted = true;
  };
  const toggleFullscreen = () => {
    const el = root.current;
    const video = videoRef.current as
      (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el?.requestFullscreen)
      void el.requestFullscreen().catch(() => video?.webkitEnterFullscreen?.());
    else video?.webkitEnterFullscreen?.();
  };
  const togglePip = () => {
    const video = videoRef.current;
    if (!video) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture();
    else void video.requestPictureInPicture?.().catch(() => undefined);
  };
  const showAirPlay = () => {
    (
      videoRef.current as unknown as { webkitShowPlaybackTargetPicker?: () => void }
    )?.webkitShowPlaybackTargetPicker?.();
  };
  const toggleCaptions = () => {
    if (trackId) {
      lastTrack.current = trackId;
      setTrackId(null);
    } else setTrackId(lastTrack.current ?? tracks[0]?.id ?? null);
  };
  const chooseTrack = (id: string | null) => {
    if (id) lastTrack.current = id;
    setTrackId(id);
  };
  function chooseQuality(height: number | 'auto') {
    setAutoQuality(height === 'auto');
    if (source.kind === 'demo') {
      if (height !== 'auto') setQuality(height);
      return;
    }
    engineRef.current?.setQuality(height);
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!theme.keyboardShortcuts || !media || error) return;
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    const key = event.key.toLowerCase();
    const actions: Record<string, () => void> = {
      ' ': togglePlay,
      k: togglePlay,
      j: () => skip(-theme.skipSeconds),
      l: () => skip(theme.skipSeconds),
      arrowleft: () => skip(-5),
      arrowright: () => skip(5),
      arrowup: () => setVolume(Math.min(1, media.volume + 0.1)),
      arrowdown: () => setVolume(Math.max(0, media.volume - 0.1)),
      m: toggleMute,
      f: () => theme.fullscreen && toggleFullscreen(),
      c: () => theme.captionsControl && tracks.length > 0 && toggleCaptions(),
      escape: () => {
        setMenu(null);
        setSearchOpen(false);
      },
    };
    if (/^[0-9]$/.test(key) && isLive) {
      // Number keys jump through the DVR window, if there is one.
      if (dvrWindow > 0) {
        event.preventDefault();
        seekTo(timeAtFraction(currentRange(), Number(key) / 10));
      }
      return;
    }
    if (/^[0-9]$/.test(key) && state.duration) {
      event.preventDefault();
      seekTo((Number(key) / 10) * state.duration);
      return;
    }
    const action = actions[key];
    if (!action) return;
    if (key === ' ' && target.tagName === 'BUTTON') return; // let the focused button act
    event.preventDefault();
    action();
    poke();
  };

  // ------------------------------------------------------------------ menus
  const speedLabel = (rate: number) => (rate === 1 ? 'Normal' : `${rate}×`);
  const currentTrack = tracks.find((t) => t.id === trackId) ?? null;
  const qualityValue = autoQuality
    ? `Auto${quality ? ` (${qualityLabel(quality, theme.qualityLabels)})` : ''}`
    : qualityLabel(quality, theme.qualityLabels);
  const canQuality = theme.qualityControl && qualities.length > 1 && !lite;
  const canSpeed = theme.speedControl && !lite;
  const canCaptions = theme.captionsControl && tracks.length > 0 && !lite;

  const speedItems: MenuItem[] = theme.speeds.map((rate) => ({
    key: String(rate),
    label: speedLabel(rate),
    selected: state.rate === rate,
    onSelect: () => {
      if (media) media.playbackRate = rate;
      setMenu(null);
    },
  }));
  const qualityItems: MenuItem[] = [
    {
      key: 'auto',
      label: 'Auto',
      selected: autoQuality,
      onSelect: () => {
        chooseQuality('auto');
        setMenu(null);
      },
    },
    ...qualities.map((height) => ({
      key: String(height),
      label: qualityLabel(height, theme.qualityLabels),
      selected: !autoQuality && quality === height,
      onSelect: () => {
        chooseQuality(height);
        setMenu(null);
      },
    })),
  ];
  const captionItems: MenuItem[] = [
    {
      key: 'off',
      label: 'Off',
      selected: trackId === null,
      onSelect: () => {
        chooseTrack(null);
        setMenu(null);
      },
    },
    ...tracks.map((t) => ({
      key: t.id,
      label: t.label,
      selected: t.id === trackId,
      onSelect: () => {
        chooseTrack(t.id);
        setMenu(null);
      },
    })),
  ];
  const back = theme.settingsMenu ? () => setMenu('settings') : undefined;
  const closeMenu = () => setMenu(null);
  const encryptionFooter = session ? (
    <span className="flex items-center gap-1.5">
      <LockIcon /> {session.encryption}
    </span>
  ) : null;

  let openMenu: React.ReactNode = null;
  if (menu === 'settings') {
    const rows: MenuItem[] = [];
    if (canSpeed)
      rows.push({
        key: 'speed',
        label: 'Speed',
        value: speedLabel(state.rate),
        onSelect: () => setMenu('speed'),
      });
    if (canQuality)
      rows.push({
        key: 'quality',
        label: 'Quality',
        value: qualityValue,
        onSelect: () => setMenu('quality'),
      });
    if (canCaptions)
      rows.push({
        key: 'captions',
        label: 'Captions',
        value: currentTrack?.label ?? 'Off',
        onSelect: () => setMenu('captions'),
      });
    openMenu = (
      <Menu
        key="settings"
        label="Settings"
        items={rows}
        footer={encryptionFooter}
        onClose={closeMenu}
      />
    );
  } else if (menu === 'speed') {
    openMenu = (
      <Menu
        key="speed"
        label="Playback speed"
        title="Speed"
        onBack={back}
        onClose={closeMenu}
        items={speedItems}
      />
    );
  } else if (menu === 'quality') {
    openMenu = (
      <Menu
        key="quality"
        label="Quality"
        title="Quality"
        onBack={back}
        onClose={closeMenu}
        items={qualityItems}
      />
    );
  } else if (menu === 'captions') {
    openMenu = (
      <Menu
        key="captions"
        label="Captions"
        title="Captions"
        onBack={back}
        onClose={closeMenu}
        items={captionItems}
      />
    );
  }

  // ------------------------------------------------------------------ render
  const activeCue = trackId ? at(cues, state.currentTime) : null;
  const currentChapter = chapters.length ? chapterAt(chapters, state.currentTime) : null;
  const controlsShown =
    customControls &&
    !error &&
    (active || state.paused || menu !== null || scrubbing || searchOpen);
  const showBigPlay =
    customControls && !error && ready && state.paused && !state.ended && resumeAt === null;
  const showEnd = customControls && !error && state.ended && !params.loop && !isLive;
  const showChat = !!chatClient && (chatOpen ?? !compact);
  const chatBeside = showChat && !compact;
  const behind = behindLive(range, state.currentTime);
  const timeText = isLive ? (
    <LiveBadge
      atEdge={isAtLiveEdge(range, state.currentTime, tolerance)}
      behind={behind}
      onGoLive={goLive}
    />
  ) : (
    theme.timeText && (
      <span className="whitespace-nowrap px-1 text-xs tabular-nums text-white/90 sm:text-sm">
        {formatTime(state.currentTime)}{' '}
        <span className="text-white/50">/ {formatTime(state.duration)}</span>
      </span>
    )
  );
  const pipAvailable =
    session &&
    theme.pictureInPicture &&
    !lite &&
    typeof document !== 'undefined' &&
    document.pictureInPictureEnabled;
  const airplayAvailable =
    session &&
    theme.airplay &&
    !lite &&
    typeof window !== 'undefined' &&
    'WebKitPlaybackTargetAvailabilityEvent' in window;
  const matches =
    query.trim().length >= 2
      ? searchCues
          .filter((c) => c.text.toLowerCase().includes(query.trim().toLowerCase()))
          .slice(0, 50)
      : [];

  return (
    <div
      ref={root}
      className="relative h-full w-full select-none overflow-hidden bg-black font-sans text-white outline-none"
      style={{ '--vs-primary': primary } as CSSProperties}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerMove={poke}
      onPointerDown={poke}
      onContextMenu={(event) => event.preventDefault()}
      data-controls={controlsShown ? 'shown' : 'hidden'}
    >
      {/* The stage: the whole player, or what the chat column leaves of it. */}
      <div
        className="absolute inset-0"
        style={chatBeside ? { right: 'min(20rem, 40%)' } : undefined}
      >
        {source.kind === 'session' ? (
          <video
            ref={videoRef}
            className="absolute inset-0 h-full w-full object-contain"
            playsInline
            preload="metadata"
            poster={session?.poster ? withCdnQuery(session.poster, session) : undefined}
            loop={params.loop}
            controls={params.controls === 'native'}
            controlsList="nodownload noremoteplayback"
            disablePictureInPicture={!theme.pictureInPicture}
            aria-label={session?.video.title ?? 'Video'}
          />
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              background: `radial-gradient(120% 90% at 20% 10%, ${rgba(primary, 0.55)}, transparent 55%), radial-gradient(90% 80% at 90% 90%, rgba(99,102,241,0.45), transparent 60%), #0b0f14`,
            }}
          >
            <span className="rounded-full bg-black/30 px-3 py-1 text-xs uppercase tracking-widest text-white/70">
              {source.title}
            </span>
          </div>
        )}

        {customControls && (
          <div
            className="absolute inset-0"
            onClick={() => {
              if (menu || searchOpen) {
                setMenu(null);
                return;
              }
              togglePlay();
            }}
            onDoubleClick={() => theme.fullscreen && toggleFullscreen()}
          />
        )}

        {activeCue && (
          <div
            className={`pointer-events-none absolute inset-x-0 flex justify-center px-[6%] transition-[bottom] ${controlsShown ? 'bottom-20' : 'bottom-6'}`}
            aria-live="off"
          >
            <span
              className="whitespace-pre-line rounded px-2 py-0.5 text-center leading-snug"
              style={{
                color: theme.captionColor,
                backgroundColor: rgba(theme.captionBackground, theme.captionBackgroundOpacity),
                fontSize: CAPTION_SIZES[theme.captionSize],
              }}
            >
              {activeCue.text}
            </span>
          </div>
        )}

        {theme.logoUrl && !lite && (
          <a
            href={theme.logoLink || undefined}
            target="_blank"
            rel="noopener noreferrer"
            className={`absolute z-20 block max-h-[12%] max-w-[22%] opacity-80 transition hover:opacity-100 ${
              {
                'top-left': 'left-3 top-3',
                'top-right': 'right-3 top-3',
                'bottom-left': 'bottom-16 left-3',
                'bottom-right': 'bottom-16 right-3',
              }[theme.logoPosition]
            }`}
            onClick={(event) => {
              event.stopPropagation();
              if (!theme.logoLink) event.preventDefault();
            }}
          >
            <img src={theme.logoUrl} alt="" className="max-h-12 w-auto" />
          </a>
        )}

        {!ready && !error && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div
              className="size-10 animate-spin rounded-full border-2 border-white/20 border-t-[var(--vs-primary)]"
              role="status"
              aria-label="Loading"
            />
          </div>
        )}
        {ready && state.waiting && !state.paused && !error && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div
              className="size-10 animate-spin rounded-full border-2 border-white/20 border-t-[var(--vs-primary)]"
              role="status"
              aria-label="Buffering"
            />
          </div>
        )}

        {showBigPlay && (
          <button
            type="button"
            aria-label="Play"
            onClick={(event) => {
              event.stopPropagation();
              togglePlay();
            }}
            className={`absolute left-1/2 top-1/2 z-10 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center bg-[var(--vs-primary)] text-3xl text-white shadow-lg transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white sm:size-20 sm:text-4xl ${SHAPES[theme.playButtonShape]}`}
          >
            <PlayIcon className="translate-x-0.5" />
          </button>
        )}

        {resumeAt !== null && !error && (
          <div
            className="absolute inset-x-0 bottom-20 z-20 flex justify-center px-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-black/80 px-4 py-3 text-sm shadow-xl ring-1 ring-white/10">
              <span>Continue from {formatTime(resumeAt)}?</span>
              <button
                type="button"
                className="rounded-md bg-[var(--vs-primary)] px-3 py-1.5 font-semibold"
                onClick={() => {
                  if (media) {
                    media.currentTime = resumeAt;
                    media.play().catch(() => undefined);
                  }
                  setResumeAt(null);
                }}
              >
                Resume
              </button>
              <button
                type="button"
                className="rounded-md px-3 py-1.5 text-white/80 hover:bg-white/10"
                onClick={() => {
                  setResumeAt(null);
                  if (media) {
                    media.currentTime = 0;
                    media.play().catch(() => undefined);
                  }
                }}
              >
                Start over
              </button>
            </div>
          </div>
        )}

        {showEnd && (
          <div
            className="absolute inset-0 z-20 grid place-items-center bg-black/70 p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex max-w-md flex-col items-center gap-4">
              {theme.endScreen.enabled && theme.endScreen.text && (
                <p className="text-lg font-semibold sm:text-2xl">{theme.endScreen.text}</p>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                {theme.endScreen.enabled && theme.endScreen.buttonUrl && (
                  <a
                    href={theme.endScreen.buttonUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg bg-[var(--vs-primary)] px-5 py-2.5 font-semibold text-white"
                  >
                    {theme.endScreen.buttonLabel || 'Learn more'}
                  </a>
                )}
                {theme.replayAtEnd && (
                  <button
                    type="button"
                    className="flex items-center gap-2 rounded-lg bg-white/15 px-5 py-2.5 font-semibold hover:bg-white/25"
                    onClick={() => {
                      if (media) {
                        media.currentTime = 0;
                        media.play().catch(() => undefined);
                      }
                    }}
                  >
                    <ReplayIcon /> Replay
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {isLive && streamEnded && !keepWatching && !error && (
          <div
            role="status"
            className="absolute inset-0 z-40 grid place-items-center bg-black/80 p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex max-w-sm flex-col items-center gap-2">
              <p className="text-lg font-bold sm:text-2xl">This stream has ended</p>
              <p className="text-sm text-white/75">Thanks for watching.</p>
              {!state.ended && (
                <button
                  type="button"
                  className="mt-2 rounded-lg bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
                  onClick={() => setKeepWatching(true)}
                >
                  Keep watching
                </button>
              )}
            </div>
          </div>
        )}

        {chatClient && !error && (
          <Suspense fallback={null}>
            <PollOverlay client={chatClient} />
          </Suspense>
        )}

        {searchOpen && (
          <aside
            className="absolute bottom-16 right-2 top-2 z-40 flex w-[min(20rem,calc(100%-1rem))] flex-col rounded-lg bg-black/85 text-sm shadow-xl ring-1 ring-white/10 backdrop-blur"
            aria-label="Search captions"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-white/10 p-2">
              <SearchIcon className="shrink-0 text-white/60" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search what's said"
                aria-label="Search captions"
                className="min-w-0 flex-1 bg-transparent py-1 text-white placeholder:text-white/40 focus:outline-none"
              />
              <IconButton label="Close search" onClick={() => setSearchOpen(false)}>
                <CloseIcon />
              </IconButton>
            </div>
            <ul className="flex-1 overflow-y-auto p-1">
              {query.trim().length >= 2 && matches.length === 0 && (
                <li className="px-2 py-3 text-white/50">No matches.</li>
              )}
              {matches.map((cue) => (
                <li key={`${cue.start}-${cue.text}`}>
                  <button
                    type="button"
                    className="flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10"
                    onClick={() => seekTo(cue.start)}
                  >
                    <span className="shrink-0 tabular-nums text-[var(--vs-primary)]">
                      {formatTime(cue.start)}
                    </span>
                    <span className="text-white/85">{cue.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}

        {customControls && (
          <div
            className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-8 transition-opacity duration-200 ${controlsShown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            onClick={(e) => e.stopPropagation()}
          >
            {theme.progressBar && isLive && dvrWindow > 0 && (
              <LiveScrubber
                range={range}
                currentTime={state.currentTime}
                tolerance={tolerance}
                onSeek={seekTo}
                onScrubStart={() => setScrubbing(true)}
                onScrubEnd={() => setScrubbing(false)}
                step={10}
              />
            )}
            {theme.progressBar && !isLive && (
              <ProgressBar
                currentTime={state.currentTime}
                duration={state.duration}
                bufferedEnd={state.bufferedEnd}
                chapters={chapters}
                thumbnails={thumbnails}
                thumbnailUrl={(url) => (session ? withCdnQuery(url, session) : url)}
                onSeek={seekTo}
                onScrubStart={() => setScrubbing(true)}
                onScrubEnd={() => setScrubbing(false)}
                step={5}
              />
            )}
            <div className="flex items-center gap-0.5 px-2 pb-2 pt-1 sm:gap-1">
              <IconButton
                label={state.paused || state.ended ? 'Play' : 'Pause'}
                onClick={togglePlay}
              >
                {state.ended ? <ReplayIcon /> : state.paused ? <PlayIcon /> : <PauseIcon />}
              </IconButton>
              {theme.skipButtons && !lite && (!isLive || dvrWindow > 0) && (
                <>
                  <IconButton
                    label={`Back ${theme.skipSeconds} seconds`}
                    onClick={() => skip(-theme.skipSeconds)}
                  >
                    <SkipIcon seconds={theme.skipSeconds} />
                  </IconButton>
                  <IconButton
                    label={`Forward ${theme.skipSeconds} seconds`}
                    onClick={() => skip(theme.skipSeconds)}
                  >
                    <SkipIcon seconds={theme.skipSeconds} forward />
                  </IconButton>
                </>
              )}
              {theme.volumeControl && !lite && (
                <div className="group/vol flex items-center">
                  <IconButton
                    label={state.muted || state.volume === 0 ? 'Unmute' : 'Mute'}
                    onClick={toggleMute}
                  >
                    <VolumeIcon level={state.muted ? 0 : state.volume} />
                  </IconButton>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={state.muted ? 0 : state.volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    aria-label="Volume"
                    className="hidden h-1 w-0 cursor-pointer accent-[var(--vs-primary)] opacity-0 transition-[width,opacity] group-focus-within/vol:w-20 group-focus-within/vol:opacity-100 group-hover/vol:w-20 group-hover/vol:opacity-100 sm:block"
                  />
                </div>
              )}
              {theme.durationPosition === 'left' && timeText}
              {currentChapter && !lite && (
                <span className="hidden min-w-0 truncate px-1 text-xs text-white/70 sm:inline">
                  · {currentChapter.title}
                </span>
              )}
              <div className="flex-1" />
              {theme.durationPosition === 'right' && timeText}
              {theme.captionSearch && tracks.length > 0 && !lite && (
                <IconButton
                  label="Search captions"
                  onClick={() => setSearchOpen((v) => !v)}
                  pressed={searchOpen}
                >
                  <SearchIcon />
                </IconButton>
              )}
              {canCaptions && (
                <IconButton
                  label={trackId ? 'Turn captions off' : 'Turn captions on'}
                  onClick={
                    theme.settingsMenu
                      ? toggleCaptions
                      : () => setMenu(menu === 'captions' ? null : 'captions')
                  }
                  pressed={!!trackId}
                >
                  <CaptionsIcon on={!!trackId} />
                </IconButton>
              )}
              {!theme.settingsMenu && canSpeed && (
                <button
                  type="button"
                  aria-label="Playback speed"
                  aria-expanded={menu === 'speed'}
                  onClick={() => setMenu(menu === 'speed' ? null : 'speed')}
                  className="h-9 rounded-md px-2 text-sm font-semibold tabular-nums hover:bg-white/15"
                >
                  {state.rate}×
                </button>
              )}
              {!theme.settingsMenu && canQuality && (
                <button
                  type="button"
                  aria-label="Quality"
                  aria-expanded={menu === 'quality'}
                  onClick={() => setMenu(menu === 'quality' ? null : 'quality')}
                  className="h-9 rounded-md px-2 text-xs font-semibold hover:bg-white/15"
                >
                  {autoQuality ? 'Auto' : qualityLabel(quality, theme.qualityLabels)}
                </button>
              )}
              {chatClient && (
                <IconButton
                  label={showChat ? 'Hide chat' : 'Show chat'}
                  onClick={() => setChatOpen(!showChat)}
                  pressed={showChat}
                >
                  <ChatIcon />
                </IconButton>
              )}
              {theme.settingsMenu &&
                (canSpeed || canQuality || canCaptions || session) &&
                !lite && (
                  <IconButton
                    label="Settings"
                    onClick={() => setMenu(menu ? null : 'settings')}
                    expanded={menu !== null}
                  >
                    <SettingsIcon />
                  </IconButton>
                )}
              {pipAvailable && (
                <IconButton label="Picture in picture" onClick={togglePip}>
                  <PipIcon />
                </IconButton>
              )}
              {airplayAvailable && (
                <IconButton label="AirPlay" onClick={showAirPlay}>
                  <AirPlayIcon />
                </IconButton>
              )}
              {theme.fullscreen && (
                <IconButton
                  label={fullscreen ? 'Exit full screen' : 'Full screen'}
                  onClick={toggleFullscreen}
                >
                  <FullscreenIcon exit={fullscreen} />
                </IconButton>
              )}
            </div>
          </div>
        )}
        {customControls && openMenu}
      </div>

      {chatClient && showChat && !error && (
        <Suspense fallback={null}>
          <ChatPanel client={chatClient} compact={compact} onClose={() => setChatOpen(false)} />
        </Suspense>
      )}

      {error && (
        <div
          role="alert"
          className="absolute inset-0 z-50 grid place-items-center bg-black/85 p-6 text-center"
        >
          <div className="flex max-w-sm flex-col items-center gap-2">
            <p className="text-lg font-bold">{errorTitle(error.code, isLive)}</p>
            <p className="text-sm text-white/75">{error.message}</p>
            <p className="text-xs text-white/40">Code: {error.code}</p>
          </div>
        </div>
      )}
    </div>
  );
}
