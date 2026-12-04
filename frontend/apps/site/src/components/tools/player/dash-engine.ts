/**
 * dash.js adapter for the DASH player test. This module (and dash.js with it) is loaded with a
 * dynamic import, only on the DASH test page and only when a stream is loaded.
 */
import { MediaPlayer, type MediaPlayerClass, type Representation } from 'dashjs';

import type { CreateEngine, Engine, EngineStats, Rendition } from './engine';

const toRendition = (r: Representation, index: number): Rendition => ({
  index,
  width: r.width,
  height: r.height,
  bitrate: r.bandwidth,
  codecs: r.codecs,
});

type Listener = (event: Record<string, unknown>) => void;

/** dash.js types each event separately; the test page treats them all as plain records. */
const listen = (player: MediaPlayerClass, type: string, fn: Listener) =>
  (player.on as unknown as (type: string, fn: Listener) => void).call(player, type, fn);

const str = (value: unknown) => (typeof value === 'string' ? value : '');

export const createEngine: CreateEngine = (video, url, { onEvent, onChange }) =>
  new Promise<Engine>((resolve, reject) => {
    if (typeof window.MediaSource === 'undefined' && !('ManagedMediaSource' in window)) {
      reject(new Error('This browser has no Media Source Extensions, which dash.js needs.'));
      return;
    }

    const player = MediaPlayer().create();
    let ready = false;
    let segmentSeconds: number | null = null;
    let auto = true;

    listen(player, 'manifestLoaded', () => onEvent({ level: 'info', name: 'Manifest loaded' }));

    listen(player, 'streamInitialized', () => {
      const reps = player.getRepresentationsByType('video');
      onEvent({
        level: 'info',
        name: 'Stream initialized',
        detail: `${reps.length} video representation(s), ${player.isDynamic() ? 'live' : 'on demand'}`,
      });
      if (!ready) {
        ready = true;
        resolve(engine);
      }
      onChange();
    });

    listen(player, 'qualityChangeRendered', (e) => {
      if (e.mediaType !== 'video') return;
      const rep = e.newRepresentation as Representation | undefined;
      onEvent({
        level: 'info',
        name: 'Rendition switched',
        detail: rep
          ? `${rep.width}×${rep.height} at ${Math.round(rep.bandwidth / 1000)} kbps`
          : undefined,
      });
      onChange();
    });

    listen(player, 'fragmentLoadingCompleted', (e) => {
      const request = e.request as
        { mediaType?: string; type?: string; duration?: number; index?: number } | undefined;
      if (!request || request.mediaType !== 'video' || request.type !== 'MediaSegment') return;
      if (request.duration && Number.isFinite(request.duration)) segmentSeconds = request.duration;
      const bytes = e.response instanceof ArrayBuffer ? e.response.byteLength : 0;
      onEvent({
        level: 'info',
        name: 'Segment loaded',
        detail: `#${request.index ?? '?'} · ${(request.duration ?? 0).toFixed(2)} s${bytes ? ` · ${Math.round(bytes / 1000)} KB` : ''}`,
      });
    });

    listen(player, 'bufferStalled', (e) => {
      if (e.mediaType === 'video')
        onEvent({ level: 'warn', name: 'Buffer empty', detail: 'Playback is waiting for data' });
    });

    listen(player, 'playbackError', () =>
      onEvent({
        level: 'error',
        name: 'Playback error',
        detail: 'The media element reported an error',
      }),
    );

    listen(player, 'error', (e) => {
      const err = (e.error ?? {}) as { code?: number; message?: string };
      const message = str(err.message) || 'Unknown error';
      onEvent({
        level: 'error',
        name: 'Error',
        detail: `${err.code ? `${err.code}: ` : ''}${message}`,
      });
      if (!ready) {
        ready = true;
        player.reset();
        reject(
          new Error(
            `The manifest could not be loaded (${message}). Check the URL, that the server allows cross-origin requests (CORS), and that it uses https.`,
          ),
        );
      }
    });

    const engine: Engine = {
      label: `dash.js ${player.getVersion()}`,
      stats: (): EngineStats => {
        const current = player.getCurrentRepresentationForType('video');
        const reps = player.getRepresentationsByType('video');
        const index = current ? reps.findIndex((r) => r.id === current.id) : -1;
        const throughputKbps = player.getAverageThroughput('video');
        return {
          live: player.isDynamic(),
          rendition: current ? toRendition(current, index) : null,
          segmentSeconds:
            segmentSeconds ??
            (current?.segmentDuration && Number.isFinite(current.segmentDuration)
              ? current.segmentDuration
              : null),
          bandwidth:
            Number.isFinite(throughputKbps) && throughputKbps > 0 ? throughputKbps * 1000 : null,
          auto,
        };
      },
      renditions: () => player.getRepresentationsByType('video').map(toRendition),
      setRendition: (index) => {
        auto = index === 'auto';
        player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: auto } } } });
        if (index !== 'auto') player.setRepresentationForTypeByIndex('video', index, true);
        onEvent({
          level: 'info',
          name: auto ? 'Automatic quality' : 'Rendition locked',
          detail: auto ? undefined : `Rendition ${index === 'auto' ? '' : index + 1}`,
        });
        onChange();
      },
      destroy: () => player.reset(),
    };

    player.initialize(video, url, false);
  });
