'use client';

import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import ListAltRounded from '@mui/icons-material/ListAltRounded';
import PlayCircleRounded from '@mui/icons-material/PlayCircleRounded';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Badge, Button, copyText, EmptyState, SkeletonText, TabPanel, Tabs } from '@vaultstream/ui';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';

import { formatKbps } from '@/lib/tools/bandwidth';
import { buildShareUrl, isStreamUrl, readShareSrc } from '@/lib/tools/share';

import { Notice, Panel } from '../parts';
import {
  renditionLabel,
  type CreateEngine,
  type Engine,
  type EngineEvent,
  type EngineStats,
  type Rendition,
} from './engine';

type Status = 'idle' | 'loading' | 'ready' | 'error';
type Tab = 'renditions' | 'events' | 'manifest';

interface LogEntry extends EngineEvent {
  id: number;
  at: number;
}

interface Playback {
  width: number;
  height: number;
  /** Seconds of media buffered ahead of the playhead. */
  bufferAhead: number;
  dropped: number;
  frames: number;
}

const MAX_LOG = 300;
const MAX_MANIFEST = 512 * 1024;
const EMPTY_PLAYBACK: Playback = { width: 0, height: 0, bufferAhead: 0, dropped: 0, frames: 0 };

function readPlayback(video: HTMLVideoElement): Playback {
  let bufferAhead = 0;
  const t = video.currentTime;
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= t + 0.1 && video.buffered.end(i) >= t) {
      bufferAhead = video.buffered.end(i) - t;
      break;
    }
  }
  const quality =
    typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null;
  return {
    width: video.videoWidth,
    height: video.videoHeight,
    bufferAhead,
    dropped: quality?.droppedVideoFrames ?? 0,
    frames: quality?.totalVideoFrames ?? 0,
  };
}

const bps = (value: number | null | undefined) =>
  value ? formatKbps(Math.round(value / 1000)) : '—';

/**
 * Stream tester shared by the HLS and DASH pages. The page passes `loadEngine`, a dynamic import of
 * its own adapter, so each page only ever downloads its own player library, and only on demand.
 */
export function PlayerTest({
  format,
  loadEngine,
  samples,
}: {
  format: 'HLS' | 'DASH';
  loadEngine: () => Promise<{ createEngine: CreateEngine }>;
  samples: readonly { label: string; url: string }[];
}) {
  const id = useId();
  const placeholder = samples[0]?.url ?? '';
  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const loadToken = useRef(0);
  const startedAt = useRef(0);
  const logId = useRef(0);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [renditions, setRenditions] = useState<Rendition[]>([]);
  const [playback, setPlayback] = useState<Playback>(EMPTY_PLAYBACK);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [manifest, setManifest] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    text: string;
    truncated: boolean;
    error?: string;
  }>({ status: 'idle', text: '', truncated: false });
  const [tab, setTab] = useState<Tab>('renditions');
  const [shareUrl, setShareUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const addEvent = useCallback((event: EngineEvent) => {
    const entry = { ...event, id: logId.current++, at: performance.now() - startedAt.current };
    setLog((prev) => [entry, ...prev].slice(0, MAX_LOG));
  }, []);

  const refresh = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setStats(engine.stats());
    setRenditions(engine.renditions());
  }, []);

  const fetchManifest = useCallback(async (url: string, token: number) => {
    setManifest({ status: 'loading', text: '', truncated: false });
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (token !== loadToken.current) return;
      setManifest({
        status: 'ready',
        text: text.slice(0, MAX_MANIFEST),
        truncated: text.length > MAX_MANIFEST,
      });
    } catch (e) {
      if (token !== loadToken.current) return;
      setManifest({
        status: 'error',
        text: '',
        truncated: false,
        error: e instanceof Error ? e.message : 'Request failed',
      });
    }
  }, []);

  const load = useCallback(
    async (url: string) => {
      const video = videoRef.current;
      if (!video) return;
      const token = ++loadToken.current;
      engineRef.current?.destroy();
      engineRef.current = null;
      startedAt.current = performance.now();
      setSrc(url);
      setStatus('loading');
      setError(null);
      setStats(null);
      setRenditions([]);
      setPlayback(EMPTY_PLAYBACK);
      setLog([]);
      setShareUrl(buildShareUrl(window.location.href, url));
      setCopied(false);
      addEvent({ level: 'info', name: 'Loading', detail: url });
      void fetchManifest(url, token);
      try {
        const { createEngine } = await loadEngine();
        if (token !== loadToken.current) return;
        const engine = await createEngine(video, url, {
          onEvent: (e) => {
            if (token === loadToken.current) addEvent(e);
          },
          onChange: () => {
            if (token === loadToken.current) refresh();
          },
        });
        if (token !== loadToken.current) {
          engine.destroy();
          return;
        }
        engineRef.current = engine;
        setEngineLabel(engine.label);
        setStatus('ready');
        refresh();
      } catch (e) {
        if (token !== loadToken.current) return;
        setStatus('error');
        setError(e instanceof Error ? e.message : 'The stream could not be loaded.');
      }
    },
    [addEvent, fetchManifest, loadEngine, refresh],
  );

  // A shared link (?src=…) loads its stream on arrival. It never starts playing by itself.
  const fromLink = useRef(false);
  useEffect(() => {
    if (fromLink.current) return;
    fromLink.current = true;
    const shared = readShareSrc(window.location.search);
    if (shared) {
      setInput(shared);
      void load(shared);
    }
  }, [load]);

  // Poll the media element and the player once a second while a stream is attached.
  useEffect(() => {
    if (status !== 'ready') return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video) setPlayback(readPlayback(video));
      if (engineRef.current) setStats(engineRef.current.stats());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(
    () => () => {
      loadToken.current++;
      engineRef.current?.destroy();
    },
    [],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const url = input.trim() || placeholder;
    if (!isStreamUrl(url)) {
      setInputError('Enter a full URL that starts with https://');
      return;
    }
    setInputError(null);
    if (!input.trim()) setInput(url);
    void load(url);
  };

  const rendition = stats?.rendition ?? null;
  const resolution = playback.height
    ? `${playback.width}×${playback.height}`
    : rendition?.height
      ? renditionLabel(rendition)
      : '—';
  const bufferPct = Math.min(100, (playback.bufferAhead / 30) * 100);
  const time = (ms: number) => `+${(ms / 1000).toFixed(2)} s`;

  const statItems: { label: string; value: string; hint?: string }[] = [
    { label: 'Engine', value: engineLabel ?? '—' },
    {
      label: 'Stream type',
      value: stats?.live === true ? 'Live' : stats?.live === false ? 'On demand (VOD)' : '—',
    },
    { label: 'Resolution', value: resolution },
    {
      label: 'Bitrate',
      value: bps(rendition?.bitrate),
      hint: stats ? (stats.auto ? 'Automatic' : 'Locked') : undefined,
    },
    {
      label: 'Segment length',
      value: stats?.segmentSeconds ? `${stats.segmentSeconds.toFixed(2)} s` : '—',
    },
    { label: 'Bandwidth estimate', value: bps(stats?.bandwidth) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Panel>
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <label htmlFor={`${id}-url`} className="text-sm font-semibold text-text">
            {format} stream URL
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id={`${id}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={input}
              placeholder={placeholder}
              onChange={(e) => setInput(e.target.value)}
              aria-invalid={Boolean(inputError)}
              aria-describedby={`${id}-help${inputError ? ` ${id}-err` : ''}`}
              className="min-w-0 flex-1 rounded-[10px] border border-border bg-card px-3.5 py-2.5 font-mono text-sm text-text placeholder:text-text-muted/80 focus:border-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[invalid=true]:border-danger"
            />
            <Button type="submit" loading={status === 'loading'}>
              Load stream
            </Button>
          </div>
          {inputError ? (
            <p id={`${id}-err`} className="text-sm text-danger-strong">
              {inputError}
            </p>
          ) : null}
          <div
            id={`${id}-help`}
            className="flex flex-wrap items-center gap-2 text-xs text-text-muted"
          >
            <span>Leave it empty to test the sample stream, or use a sample:</span>
            {samples.map((s) => (
              <button
                key={s.url}
                type="button"
                onClick={() => {
                  setInput(s.url);
                  setInputError(null);
                }}
                className="rounded-full border border-border px-2.5 py-0.5 font-medium text-text transition-colors hover:border-primary hover:text-primary"
              >
                {s.label}
              </button>
            ))}
          </div>
        </form>
      </Panel>

      <div className="overflow-hidden rounded-card border border-border bg-black shadow-card">
        <div className="relative aspect-video w-full">
          <video
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            aria-label={`${format} test player`}
            className="absolute inset-0 size-full"
          />
          {status === 'idle' ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-slate-300">
              <PlayCircleRounded aria-hidden sx={{ fontSize: 48 }} />
              <p className="text-sm">
                Load a stream to start the test. Nothing plays until you press play.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {status === 'error' && error ? (
        <Notice tone="danger" title="The stream did not load">
          {error}
        </Notice>
      ) : null}

      <Panel title="Stream details" titleId={`${id}-stats`}>
        <dl
          className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-3"
          aria-labelledby={`${id}-stats`}
        >
          {statItems.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wider text-text-muted">
                {item.label}
              </dt>
              <dd className="mt-1 truncate font-semibold tabular-nums text-text" title={item.value}>
                {status === 'loading' && item.value === '—' ? (
                  <span className="text-text-muted">Loading…</span>
                ) : (
                  item.value
                )}
                {item.hint ? (
                  <span className="ml-2 text-xs font-normal text-text-muted">{item.hint}</span>
                ) : null}
              </dd>
            </div>
          ))}
          <div className="col-span-2 min-w-0 md:col-span-2">
            <dt className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Buffer health
            </dt>
            <dd className="mt-1">
              <span className="font-semibold tabular-nums text-text">
                {status === 'ready' ? `${playback.bufferAhead.toFixed(1)} s ahead` : '—'}
              </span>
              <LinearProgress
                variant="determinate"
                value={bufferPct}
                aria-label="Seconds buffered ahead, out of 30"
                color={playback.bufferAhead < 2 && status === 'ready' ? 'warning' : 'primary'}
                sx={{ mt: 1, height: 6, borderRadius: 999 }}
              />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Dropped frames
            </dt>
            <dd className="mt-1 font-semibold tabular-nums text-text">
              {playback.frames
                ? `${playback.dropped} of ${playback.frames.toLocaleString('en-US')}`
                : '—'}
            </dd>
          </div>
        </dl>
      </Panel>

      <Panel>
        <Tabs<Tab>
          idPrefix={`${id}-tabs`}
          aria-label="Stream inspection"
          value={tab}
          onChange={setTab}
          items={[
            {
              value: 'renditions',
              label: `Renditions${renditions.length ? ` (${renditions.length})` : ''}`,
            },
            { value: 'events', label: `Event log${log.length ? ` (${log.length})` : ''}` },
            { value: 'manifest', label: 'Raw manifest' },
          ]}
        />
        <TabPanel idPrefix={`${id}-tabs`} value="renditions" current={tab}>
          {renditions.length ? (
            <div className="flex flex-col gap-4">
              <TextField
                select
                size="small"
                label="Quality"
                value={stats?.auto || !rendition ? 'auto' : String(rendition.index)}
                onChange={(e) => {
                  const v = e.target.value;
                  engineRef.current?.setRendition(v === 'auto' ? 'auto' : Number(v));
                  refresh();
                }}
                sx={{ maxWidth: 260 }}
              >
                <MenuItem value="auto">Automatic (adaptive)</MenuItem>
                {renditions.map((r) => (
                  <MenuItem key={r.index} value={String(r.index)}>
                    {renditionLabel(r)} · {bps(r.bitrate)}
                  </MenuItem>
                ))}
              </TextField>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <caption className="sr-only">Renditions in this stream</caption>
                  <thead className="border-b border-border text-xs uppercase tracking-wider text-text-muted">
                    <tr>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        #
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        Resolution
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        Bitrate
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        Codecs
                      </th>
                      <th scope="col" className="py-2 font-medium">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {renditions.map((r) => (
                      <tr key={r.index} className="border-b border-border last:border-0">
                        <td className="py-2 pr-4 tabular-nums text-text-muted">{r.index + 1}</td>
                        <td className="py-2 pr-4 font-medium tabular-nums text-text">
                          {renditionLabel(r)}
                        </td>
                        <td className="py-2 pr-4 tabular-nums text-text">{bps(r.bitrate)}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-text-muted">
                          {r.codecs ?? '—'}
                        </td>
                        <td className="py-2">
                          {rendition?.index === r.index ? (
                            <Badge tone="primary" dot label="Playing" />
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : status === 'loading' ? (
            <SkeletonText lines={4} />
          ) : (
            <EmptyState
              compact
              icon={<ListAltRounded />}
              title={status === 'error' ? 'No renditions' : 'No stream loaded'}
              description={
                status === 'error'
                  ? 'The stream failed before its renditions were known.'
                  : status === 'ready'
                    ? 'This stream lists no video renditions.'
                    : 'Renditions appear here once a stream loads.'
              }
            />
          )}
        </TabPanel>
        <TabPanel idPrefix={`${id}-tabs`} value="events" current={tab}>
          {log.length ? (
            <div
              tabIndex={0}
              aria-label="Player events, newest first"
              className="max-h-80 overflow-auto rounded-xl border border-border bg-bg font-mono text-xs"
            >
              <ol>
                {log.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex gap-3 border-b border-border px-3 py-1.5 last:border-0"
                  >
                    <span className="shrink-0 tabular-nums text-text-muted">{time(entry.at)}</span>
                    <span
                      className={`shrink-0 font-semibold ${
                        entry.level === 'error'
                          ? 'text-danger-strong'
                          : entry.level === 'warn'
                            ? 'text-warning-strong'
                            : 'text-text'
                      }`}
                    >
                      {entry.level === 'info' ? '' : `${entry.level.toUpperCase()} `}
                      {entry.name}
                    </span>
                    {entry.detail ? (
                      <span className="min-w-0 break-all text-text-muted">{entry.detail}</span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <EmptyState
              compact
              icon={<ListAltRounded />}
              title="No events yet"
              description="Player events such as playlist loads, rendition switches and errors are listed here."
            />
          )}
        </TabPanel>
        <TabPanel idPrefix={`${id}-tabs`} value="manifest" current={tab}>
          {manifest.status === 'loading' ? (
            <SkeletonText lines={6} />
          ) : manifest.status === 'error' ? (
            <Notice tone="warning" title="The manifest could not be fetched for display">
              {manifest.error}. The server may not allow cross-origin requests from this page.
            </Notice>
          ) : manifest.status === 'ready' ? (
            <div>
              <pre
                tabIndex={0}
                aria-label="Manifest text"
                className="max-h-96 overflow-auto whitespace-pre rounded-xl bg-ink p-4 font-mono text-xs leading-relaxed text-slate-200"
              >
                {manifest.text || '(empty response)'}
              </pre>
              {manifest.truncated ? (
                <p className="mt-2 text-xs text-text-muted">Showing the first 512 KB.</p>
              ) : null}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<ListAltRounded />}
              title="No manifest yet"
              description={`The ${format === 'HLS' ? 'playlist' : 'MPD'} text appears here once a stream loads.`}
            />
          )}
        </TabPanel>
      </Panel>

      <Panel
        title="Share this test"
        description="Anyone with the link opens this page with the same stream loaded. It does not start playing on its own."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            readOnly
            value={shareUrl}
            placeholder="Load a stream to get a link"
            aria-label="Share link"
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-[10px] border border-border bg-bg px-3.5 py-2.5 font-mono text-xs text-text placeholder:text-text-muted/80"
          />
          <Button
            variant="outline"
            disabled={!shareUrl}
            startIcon={<ContentCopyRounded />}
            onClick={async () => setCopied(await copyText(shareUrl))}
          >
            <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
          </Button>
        </div>
        {src ? (
          <p className="mt-2 truncate text-xs text-text-muted" title={src}>
            Testing {src}
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
