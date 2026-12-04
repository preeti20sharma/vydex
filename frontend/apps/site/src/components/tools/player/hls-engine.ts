/**
 * hls.js adapter for the HLS player test. This module (and hls.js with it) is loaded with a
 * dynamic import, only on the HLS test page and only when a stream is loaded.
 */
import Hls, { type Level } from 'hls.js';

import type { CreateEngine, Engine, EngineStats, Rendition } from './engine';

const toRendition = (level: Level, index: number): Rendition => ({
  index,
  width: level.width,
  height: level.height,
  bitrate: level.bitrate,
  codecs: [level.videoCodec, level.audioCodec].filter(Boolean).join(', ') || null,
});

const kb = (bytes: number) => `${Math.round(bytes / 1000)} KB`;

export const createEngine: CreateEngine = (video, url, { onEvent, onChange }) =>
  new Promise<Engine>((resolve, reject) => {
    const label = `hls.js ${Hls.version}`;

    if (!Hls.isSupported()) {
      // Safari on older iPhones plays HLS itself but offers no Media Source Extensions.
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        onEvent({
          level: 'warn',
          name: 'Native playback',
          detail: 'This browser plays HLS itself, so hls.js stats are not available.',
        });
        resolve({
          label: `${label} (native fallback)`,
          stats: () => ({
            live: Number.isFinite(video.duration) ? false : video.duration ? true : null,
            rendition: null,
            segmentSeconds: null,
            bandwidth: null,
            auto: true,
          }),
          renditions: () => [],
          setRendition: () => {},
          destroy: () => {
            video.removeAttribute('src');
            video.load();
          },
        });
        return;
      }
      reject(new Error('This browser has no Media Source Extensions, which hls.js needs.'));
      return;
    }

    const hls = new Hls({ enableWorker: true });
    let ready = false;
    let live: boolean | null = null;
    let segmentSeconds: number | null = null;
    const loadedLevels = new Set<number>();

    hls.on(Hls.Events.MANIFEST_LOADED, (_e, data) => {
      onEvent({
        level: 'info',
        name: 'Manifest loaded',
        detail: `${data.levels.length} variant(s)`,
      });
    });

    hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
      onEvent({
        level: 'info',
        name: 'Manifest parsed',
        detail: `${data.levels.length} rendition(s)${data.audioTracks.length ? `, ${data.audioTracks.length} audio track(s)` : ''}`,
      });
      ready = true;
      resolve(engine);
      onChange();
    });

    hls.on(Hls.Events.LEVEL_LOADED, (_e, data) => {
      live = data.details.live;
      segmentSeconds = data.details.averagetargetduration ?? data.details.targetduration;
      // Live playlists reload every few seconds; log each rendition's first load only.
      if (!loadedLevels.has(data.level)) {
        loadedLevels.add(data.level);
        onEvent({
          level: 'info',
          name: 'Playlist loaded',
          detail: `Rendition ${data.level + 1}: ${data.details.fragments.length} segments, ${live ? 'live' : 'on demand'}, target ${data.details.targetduration} s`,
        });
      }
      onChange();
    });

    hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
      const level = hls.levels[data.level];
      onEvent({
        level: 'info',
        name: 'Rendition switched',
        detail: level
          ? `${level.height ? `${level.width}×${level.height}` : 'audio'} at ${Math.round(level.bitrate / 1000)} kbps`
          : `Rendition ${data.level + 1}`,
      });
      onChange();
    });

    hls.on(Hls.Events.FRAG_LOADED, (_e, data) => {
      if (data.frag.type !== 'main') return;
      onEvent({
        level: 'info',
        name: 'Segment loaded',
        detail: `#${data.frag.sn} · ${data.frag.duration.toFixed(2)} s · ${kb(data.payload.byteLength)} · rendition ${data.frag.level + 1}`,
      });
    });

    hls.on(Hls.Events.ERROR, (_e, data) => {
      onEvent({
        level: data.fatal ? 'error' : 'warn',
        name: data.fatal ? 'Fatal error' : 'Error',
        detail: `${data.type}: ${data.details}${data.response?.code ? ` (HTTP ${data.response.code})` : ''}`,
      });
      if (!data.fatal) return;
      if (!ready) {
        hls.destroy();
        reject(
          new Error(
            data.response?.code
              ? `The server answered HTTP ${data.response.code} for the playlist.`
              : 'The playlist could not be loaded. Check the URL, that the server allows cross-origin requests (CORS), and that it uses https.',
          ),
        );
        return;
      }
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
      else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
    });

    const engine: Engine = {
      label,
      stats: (): EngineStats => {
        const level = hls.levels[hls.currentLevel];
        return {
          live,
          rendition: level ? toRendition(level, hls.currentLevel) : null,
          segmentSeconds,
          bandwidth: Number.isFinite(hls.bandwidthEstimate) ? hls.bandwidthEstimate : null,
          auto: hls.autoLevelEnabled,
        };
      },
      renditions: () => hls.levels.map(toRendition),
      setRendition: (index) => {
        hls.currentLevel = index === 'auto' ? -1 : index;
        onEvent({
          level: 'info',
          name: index === 'auto' ? 'Automatic quality' : 'Rendition locked',
          detail: index === 'auto' ? undefined : `Rendition ${index + 1}`,
        });
      },
      destroy: () => hls.destroy(),
    };

    hls.loadSource(url);
    hls.attachMedia(video);
  });
