import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

import type { Bridge } from './bridge';
import { chapterAt } from './chapters';
import { attach, type Engine } from './engine';
import { formatTime } from './format';
import type { PlayerParams } from './params';
import { PlaybackError, signUrl, type Session } from './session';
import { start, usePageControl } from './usePageControl';
import { Watermark } from './Watermark';

const HIDE_AFTER = 3000;

const ICONS = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  volume: 'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z',
  muted:
    'M3 9v6h4l5 5V4L7 9zm18 .4L19.6 8 17 10.6 14.4 8 13 9.4l2.6 2.6L13 14.6l1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z',
  fullscreen: 'M5 14H3v7h7v-2H5zm0-4V5h5V3H3v7zm14 9h-5v2h7v-7h-2zM14 3v2h5v5h2V3z',
};

function IconButton({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: keyof typeof ICONS;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="shrink-0 rounded p-1.5 hover:bg-white/15"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
}

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="max-w-28 shrink-0 rounded bg-black/60 px-1 py-1 text-xs text-white"
    >
      {children}
    </select>
  );
}

export function Player({
  session,
  params,
  bridge,
  onError,
}: {
  session: Session;
  params: PlayerParams;
  bridge: Bridge;
  onError: (error: PlaybackError) => void;
}) {
  const { theme, captions, watermark } = session;
  const chapters = theme.chapters ? session.chapters : [];
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const engine = useRef<Engine | null>(null);
  const teardown = useRef<Promise<unknown>>(Promise.resolve());
  const [cuesLoaded, setCuesLoaded] = useState(0);
  const [heights, setHeights] = useState<number[]>([]);
  const [quality, setQuality] = useState('auto');
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(session.video.duration ?? 0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [speed, setSpeed] = useState(params.speed ?? 1);
  const [caption, setCaption] = useState(
    () =>
      captions.find((c) => c.language === params.ccLanguage)?.language ??
      captions.find((c) => c.default)?.language ??
      '',
  );
  const [active, setActive] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The browser's own controls offer full screen and picture-in-picture of the bare <video>, which
  // would leave the watermark behind. With a watermark they are replaced by ours.
  const native = params.controls === 'native' && watermark.length === 0;
  const custom = params.controls !== 'off' && !native;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let stopped = false;
    const report = (error: PlaybackError) => {
      if (!stopped) onError(error);
    };
    // One engine at a time: a new one waits until the last has let go of the <video>.
    const attaching = teardown.current.then(() =>
      stopped ? null : attach(video, session, report),
    );
    attaching.then(
      (attached) => {
        if (stopped || !attached) return;
        engine.current = attached;
        setHeights(attached.qualities.map((q) => q.height));
        setLoaded(true);
        if (params.startTime) video.currentTime = params.startTime;
        if (params.speed) video.playbackRate = params.speed;
      },
      (error: unknown) =>
        report(
          error instanceof PlaybackError
            ? error
            : new PlaybackError('playback_failed', 'This video could not be loaded.'),
        ),
    );
    return () => {
      stopped = true;
      engine.current = null;
      teardown.current = attaching.then((attached) => attached?.destroy()).catch(() => undefined);
    };
  }, [session, params, onError]);

  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    for (const track of Array.from(tracks))
      track.mode = track.language === caption && caption ? 'showing' : 'disabled';
  }, [caption, loaded]);

  const chooseQuality = useCallback((height: number | null) => {
    setQuality(height === null ? 'auto' : String(height));
    engine.current?.setQuality(height);
  }, []);

  usePageControl({
    bridge,
    video: videoRef,
    loaded,
    heights,
    fallbackDuration: session.video.duration ?? 0,
    setQuality: chooseQuality,
  });
  // After usePageControl, so the page hears that playback started.
  useEffect(() => {
    if (loaded && params.autoplay && videoRef.current) start(videoRef.current);
  }, [loaded, params]);

  const wake = useCallback(() => {
    setActive(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setActive(false), HIDE_AFTER);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
  }, []);

  const skip = (seconds: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = Math.min(duration, Math.max(0, video.currentTime + seconds));
  };

  const toggleMute = () => {
    if (videoRef.current) videoRef.current.muted = !videoRef.current.muted;
  };

  // Full screen is the whole player, never the bare <video>, so the watermark stays on top.
  const canFullscreen = theme.fullscreen && document.fullscreenEnabled;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else root.current?.requestFullscreen().catch(() => undefined);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    wake();
    // Sliders, menus and buttons keep their own keys.
    const own = (e.target as HTMLElement).closest('input, select, button');
    if (!custom || !theme.keyboardShortcuts || own || e.ctrlKey || e.metaKey || e.altKey) return;
    const actions: Record<string, () => void> = {
      ' ': toggle,
      k: toggle,
      ArrowLeft: () => skip(-theme.skipSeconds),
      ArrowRight: () => skip(theme.skipSeconds),
      m: toggleMute,
      f: () => canFullscreen && toggleFullscreen(),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };

  const onTamper = useCallback(() => {
    videoRef.current?.pause();
    onError(new PlaybackError('watermark_removed', 'Playback stopped. Reload the page.'));
  }, [onError]);

  const visible = active || !playing;
  const chapter = chapterAt(chapters, time);

  // React has no `load` event for <track>, and the event does not bubble, so catch it on the way down.
  useEffect(() => {
    const video = videoRef.current;
    const loadedCues = () => setCuesLoaded((n) => n + 1);
    video?.addEventListener('load', loadedCues, true);
    return () => video?.removeEventListener('load', loadedCues, true);
  }, []);

  // Lift captions above the control bar while it shows.
  useEffect(() => {
    for (const track of Array.from(videoRef.current?.textTracks ?? []))
      for (const cue of Array.from(track.cues ?? []))
        (cue as VTTCue).line = custom && visible ? -4 : 'auto';
  }, [custom, visible, caption, cuesLoaded]);

  return (
    <div
      ref={root}
      role="region"
      aria-label={`Video player: ${session.video.title}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerMove={wake}
      onPointerDown={wake}
      className={`relative h-full overflow-hidden bg-black text-white ${visible ? '' : 'cursor-none'}`}
      style={{ '--primary': params.primaryColor ?? theme.primaryColor } as CSSProperties}
    >
      <video
        ref={videoRef}
        // Caption files come from the API's origin, which needs CORS mode.
        crossOrigin="anonymous"
        playsInline
        loop={params.loop}
        controls={native}
        disablePictureInPicture={watermark.length > 0}
        poster={session.poster ? signUrl(session.poster, session.sources) : undefined}
        className="h-full w-full object-contain"
        onClick={custom ? toggle : undefined}
        onContextMenu={(e) => e.preventDefault()}
        onPlay={() => {
          setPlaying(true);
          wake();
        }}
        onPause={() => setPlaying(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onVolumeChange={(e) => {
          setMuted(e.currentTarget.muted);
          setVolume(e.currentTarget.volume);
        }}
        onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)}
      >
        {captions.map((c) => (
          <track key={c.id} kind="subtitles" src={c.url} srcLang={c.language} label={c.label} />
        ))}
      </video>

      {watermark.length > 0 ? <Watermark layers={watermark} onTamper={onTamper} /> : null}

      {!loaded || waiting ? (
        <div
          role="status"
          aria-label="Loading"
          className="pointer-events-none absolute inset-0 m-auto h-10 w-10 animate-spin rounded-full border-4 border-white/25 border-t-white"
        />
      ) : null}

      {custom && loaded && !playing && !waiting ? (
        <button
          type="button"
          aria-label="Play video"
          onClick={toggle}
          className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary"
        >
          <svg viewBox="0 0 24 24" className="h-9 w-9" fill="currentColor" aria-hidden>
            <path d={ICONS.play} />
          </svg>
        </button>
      ) : null}

      {custom && loaded ? (
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8 transition-opacity focus-within:opacity-100 ${visible ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="relative flex items-center">
            <input
              type="range"
              aria-label="Seek"
              aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(time, duration)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setTime(next);
                if (videoRef.current) videoRef.current.currentTime = next;
              }}
              className="h-1.5 w-full cursor-pointer accent-primary"
            />
            {duration > 0
              ? chapters
                  .filter((c) => c.start > 0 && c.start < duration)
                  .map((c) => (
                    <span
                      key={c.start}
                      data-testid="chapter-mark"
                      aria-hidden
                      className="pointer-events-none absolute h-2.5 w-0.5 bg-white"
                      style={{ left: `${(c.start / duration) * 100}%` }}
                    />
                  ))
              : null}
          </div>
          <div className="flex items-center gap-2">
            <IconButton
              label={playing ? 'Pause' : 'Play'}
              icon={playing ? 'pause' : 'play'}
              onClick={toggle}
            />
            {theme.volumeControl ? (
              <>
                <IconButton
                  label={muted ? 'Unmute' : 'Mute'}
                  icon={muted || volume === 0 ? 'muted' : 'volume'}
                  onClick={toggleMute}
                />
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const video = videoRef.current;
                    if (!video) return;
                    video.volume = Number(e.target.value);
                    video.muted = video.volume === 0;
                  }}
                  className="hidden h-1.5 w-20 cursor-pointer accent-primary sm:block"
                />
              </>
            ) : null}
            <span className="whitespace-nowrap text-xs tabular-nums">
              {formatTime(time)} / {formatTime(duration)}
            </span>
            <span className="flex-1" />
            {chapters.length > 0 ? (
              <Select
                label="Chapters"
                value={chapter ? String(chapter.start) : ''}
                onChange={(v) => {
                  if (videoRef.current) videoRef.current.currentTime = Number(v);
                }}
              >
                {chapter ? null : <option value="">Chapters</option>}
                {chapters.map((c) => (
                  <option key={c.start} value={c.start}>
                    {formatTime(c.start)} {c.title}
                  </option>
                ))}
              </Select>
            ) : null}
            {theme.captionsControl && captions.length > 0 ? (
              <Select label="Captions" value={caption} onChange={setCaption}>
                <option value="">Captions off</option>
                {captions.map((c) => (
                  <option key={c.id} value={c.language}>
                    {c.label}
                  </option>
                ))}
              </Select>
            ) : null}
            {theme.speedControl ? (
              <Select
                label="Speed"
                value={String(speed)}
                onChange={(v) => {
                  if (videoRef.current) videoRef.current.playbackRate = Number(v);
                }}
              >
                {[...new Set([...theme.speeds, speed])]
                  .sort((a, b) => a - b)
                  .map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
              </Select>
            ) : null}
            {theme.qualityControl && heights.length > 1 ? (
              <Select
                label="Quality"
                value={quality}
                onChange={(v) => chooseQuality(v === 'auto' ? null : Number(v))}
              >
                <option value="auto">Auto</option>
                {heights.map((h) => (
                  <option key={h} value={h}>
                    {h}p
                  </option>
                ))}
              </Select>
            ) : null}
            {canFullscreen ? (
              <IconButton label="Full screen" icon="fullscreen" onClick={toggleFullscreen} />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
