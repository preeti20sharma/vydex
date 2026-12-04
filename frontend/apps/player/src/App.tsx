import {
  mergeTheme,
  type PlayerCommand,
  type PlayerTheme,
  type WatermarkLayer,
} from '@vaultstream/player-sdk';
import { useEffect, useMemo, useState } from 'react';

import { PlaybackError, type Session, startSession } from './api';
import { errorTitle } from './errors';
import { DemoMedia } from './media';
import { type DisplayParams, isDemo, parseDisplayParams, parsePlayerParams } from './params';
import { type CaptionTrack, Player, type PlayerSource } from './Player';
import type { Cue } from './vtt';

function Unavailable({ message, code }: { message: string; code?: string }) {
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-2 bg-black p-6 text-center text-white"
    >
      <p className="text-lg font-bold">{errorTitle(code ?? '')}</p>
      <p className="max-w-sm text-sm text-white/70">{message}</p>
      {code && <p className="text-xs text-white/40">Code: {code}</p>}
    </div>
  );
}

function themeFor(base: Partial<PlayerTheme> | undefined, params: DisplayParams): PlayerTheme {
  const theme = mergeTheme(base);
  if (params.primaryColor) theme.primaryColor = params.primaryColor;
  return theme;
}

const DEMO_CUES: Cue[] = Array.from({ length: 38 }, (_, i) => ({
  start: i * 4,
  end: i * 4 + 3.6,
  text: [
    'This is how captions look with your settings.',
    'Viewers can search what is said and jump to it.',
    'Chapters split the timeline into sections.',
  ][i % 3] as string,
}));

function DemoPlayer({ params }: { params: DisplayParams }) {
  const [theme, setTheme] = useState<Partial<PlayerTheme>>({});
  const [watermark, setWatermark] = useState<WatermarkLayer[]>([]);
  const source = useMemo<PlayerSource>(() => {
    const tracks: CaptionTrack[] = [
      {
        id: 'demo-en',
        language: 'en',
        label: 'English',
        isDefault: true,
        load: async () => DEMO_CUES,
      },
    ];
    return {
      kind: 'demo',
      media: new DemoMedia(150),
      tracks,
      chapters: [
        { start: 0, title: 'Introduction' },
        { start: 42, title: 'Main lesson' },
        { start: 110, title: 'Summary' },
      ],
      title: 'Preview',
    };
  }, []);
  useEffect(() => () => (source.kind === 'demo' ? source.media.destroy() : undefined), [source]);
  const onPreview = (command: Extract<PlayerCommand, { type: 'preview' }>) => {
    if (command.theme) setTheme(command.theme);
    if (command.watermark) setWatermark(command.watermark);
  };
  return (
    <Player
      source={source}
      params={params}
      theme={themeFor(theme, params)}
      watermark={watermark}
      onPreview={onPreview}
    />
  );
}

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: PlaybackError }
  | { status: 'ready'; session: Session };

function SessionPlayer({ search }: { search: string }) {
  const parsed = useMemo(() => parsePlayerParams(search), [search]);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  useEffect(() => {
    if (!parsed.ok) return;
    let cancelled = false;
    startSession(parsed.params)
      .then((session) => !cancelled && setLoaded({ status: 'ready', session }))
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoaded({
          status: 'error',
          error:
            error instanceof PlaybackError
              ? error
              : new PlaybackError('unknown', 'This video could not be loaded.'),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [parsed]);

  const source = useMemo<PlayerSource | null>(
    () => (loaded.status === 'ready' ? { kind: 'session', session: loaded.session } : null),
    [loaded],
  );

  if (!parsed.ok) return <Unavailable message={parsed.error} />;
  if (loaded.status === 'error')
    return <Unavailable message={loaded.error.message} code={loaded.error.code} />;
  if (loaded.status === 'loading' || !source) {
    return (
      <div className="grid h-full place-items-center bg-black">
        <div
          className="size-10 animate-spin rounded-full border-2 border-white/20 border-t-white"
          role="status"
          aria-label="Loading"
        />
      </div>
    );
  }
  return (
    <Player
      source={source}
      params={parsed.params}
      theme={themeFor(loaded.session.theme, parsed.params)}
      watermark={loaded.session.watermark}
    />
  );
}

export function App({ search = window.location.search }: { search?: string }) {
  if (isDemo(search)) return <DemoPlayer params={parseDisplayParams(search)} />;
  return <SessionPlayer search={search} />;
}
