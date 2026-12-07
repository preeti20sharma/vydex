/**
 * Loads the session's stream into the <video>, preferring the strongest protection the browser
 * can play:
 *
 * 1. real DRM when the session lists systems (`session.drm`): Widevine or PlayReady on the CENC
 *    DASH package, else FairPlay on the CBCS HLS package (with the account's certificate);
 * 2. DASH with ClearKey;
 * 3. HLS with AES-128 (Shaka decrypts with WebCrypto; Safari without MSE plays it natively).
 *
 * A DRM-packaged video has no ClearKey or AES-128 package, so a browser with none of its systems
 * gets a clear "unsupported" error. Live streams are HLS only, with Shaka's live sync holding the
 * playhead near the edge. Shaka is loaded on demand so the player's first paint does not wait.
 *
 * Every license, key and certificate request carries the session token; in CDN delivery mode
 * every request to the CDN carries its signature.
 */
import type { DrmSystem, Session } from './api';
import { PlaybackError, withCdnQuery } from './api';
import type { SeekRange } from './live';

export interface Engine {
  /** Heights available, highest first. */
  qualities(): number[];
  /** Height playing now, 0 when unknown. */
  current(): number;
  /** Adaptive (true) or pinned to one height. */
  isAuto(): boolean;
  setQuality(height: number | 'auto'): void;
  /** Rendition and health for heartbeats; bitrate in bits per second, 0 when unknown. */
  stats(): EngineStats;
  /** What can be seeked to; for live streams, the DVR window ending at the live edge. */
  seekRange(): SeekRange;
  destroy(): Promise<void>;
}

export interface EngineStats {
  height: number;
  bitrate: number;
  droppedFrames: number;
}

export interface EngineEvents {
  onQualityChange(height: number): void;
  onError(error: PlaybackError): void;
}

const MP4_VIDEO = 'video/mp4; codecs="avc1.42E01E"';
const MP4_AUDIO = 'audio/mp4; codecs="mp4a.40.2"';

/** EME key system names for the session's DRM systems. */
export const KEY_SYSTEMS: Record<DrmSystem, string> = {
  widevine: 'com.widevine.alpha',
  playready: 'com.microsoft.playready',
  fairplay: 'com.apple.fps',
};

/** Whether the browser offers an EME key system for CMAF content. */
export async function keySystemSupported(keySystem: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.requestMediaKeySystemAccess) return false;
  const config: MediaKeySystemConfiguration =
    keySystem === KEY_SYSTEMS.fairplay
      ? { initDataTypes: ['sinf', 'skd'], videoCapabilities: [{ contentType: 'video/mp4' }] }
      : {
          initDataTypes: keySystem === 'org.w3.clearkey' ? ['cenc', 'keyids'] : ['cenc'],
          videoCapabilities: [{ contentType: MP4_VIDEO }],
          audioCapabilities: [{ contentType: MP4_AUDIO }],
        };
  try {
    await navigator.requestMediaKeySystemAccess(keySystem, [config]);
    return true;
  } catch {
    return false;
  }
}

export function clearKeySupported(): Promise<boolean> {
  return keySystemSupported('org.w3.clearkey');
}

/** What to load when the session offers real DRM. */
export interface DrmChoice {
  manifest: string;
  /** Shaka `drm.servers`: key system -> license URL. */
  servers: Record<string, string>;
  /** FairPlay: where Shaka fetches the account's Apple certificate. */
  certificateUri: string | null;
}

/**
 * The DRM to play with: null when the session has no DRM systems (play ClearKey or AES-128),
 * 'unsupported' when it has some but the browser offers none of them.
 */
export async function chooseDrm(
  session: Pick<Session, 'drm' | 'sources' | 'isLive'>,
  supported: (keySystem: string) => Promise<boolean> = keySystemSupported,
): Promise<DrmChoice | null | 'unsupported'> {
  const drm = session.drm;
  if (session.isLive || !drm || drm.systems.length === 0) return null;
  const { dash, hls } = session.sources;
  if (dash) {
    const servers: Record<string, string> = {};
    for (const system of ['widevine', 'playready'] as const) {
      const url = drm.licenseUrls[system];
      if (drm.systems.includes(system) && url && (await supported(KEY_SYSTEMS[system]))) {
        servers[KEY_SYSTEMS[system]] = url;
      }
    }
    if (Object.keys(servers).length > 0) return { manifest: dash, servers, certificateUri: null };
  }
  const fairplay = drm.licenseUrls.fairplay;
  if (
    hls &&
    fairplay &&
    drm.systems.includes('fairplay') &&
    (await supported(KEY_SYSTEMS.fairplay))
  ) {
    return {
      manifest: hls,
      servers: { [KEY_SYSTEMS.fairplay]: fairplay },
      certificateUri: drm.fairplayCertificateUrl,
    };
  }
  return 'unsupported';
}

/** Shaka's `drm` configuration for a choice, or ClearKey for the Encrypted tier. */
export function drmConfig(choice: DrmChoice | null, session: Pick<Session, 'license'>) {
  if (!choice) return { servers: { 'org.w3.clearkey': session.license.clearkey } };
  const advanced: Record<string, { serverCertificateUri: string }> = {};
  if (choice.certificateUri) {
    advanced[KEY_SYSTEMS.fairplay] = { serverCertificateUri: choice.certificateUri };
  }
  return { servers: choice.servers, advanced };
}

const drmUnsupported = () =>
  new PlaybackError(
    'drm_unsupported',
    'This video is protected with DRM that this browser does not support. Try a current version of Chrome, Edge, Firefox or Safari.',
  );

let emeProbe: Promise<boolean> | null = null;

/**
 * Whether the browser offers encrypted media at all (reported in heartbeats): ClearKey, which the
 * engine uses, or FairPlay on Safari. Checked once per page.
 */
export function encryptedMediaAvailable(): Promise<boolean> {
  emeProbe ??= clearKeySupported().then(async (clearKey) => {
    if (clearKey || typeof navigator === 'undefined' || !navigator.requestMediaKeySystemAccess)
      return clearKey;
    try {
      await navigator.requestMediaKeySystemAccess('com.apple.fps', [
        { initDataTypes: ['sinf'], videoCapabilities: [{ contentType: 'video/mp4' }] },
      ]);
      return true;
    } catch {
      return false;
    }
  });
  return emeProbe;
}

/** The media element's own seekable window (native HLS). */
function nativeSeekRange(video: HTMLVideoElement): SeekRange {
  const ranges = video.seekable;
  if (!ranges || ranges.length === 0) return { start: 0, end: 0 };
  return { start: ranges.start(0), end: ranges.end(ranges.length - 1) };
}

/**
 * Buffering and live-sync settings. VOD keeps the defaults it always had; low-latency live keeps
 * a small buffer and a tight target, normal live sits about three segments behind the edge.
 */
export function streamingConfig(session: Pick<Session, 'isLive' | 'live'>) {
  const retryParameters = { maxAttempts: 3 };
  if (!session.isLive) return { bufferingGoal: 30, rebufferingGoal: 2, retryParameters };
  const low = session.live?.latencyMode === 'low';
  const segment = Math.max(1, session.live?.segmentSeconds || (low ? 1 : 4));
  return {
    bufferingGoal: low ? 6 : 20,
    rebufferingGoal: low ? 0.5 : 2,
    retryParameters: { maxAttempts: 5 },
    liveSync: {
      enabled: true,
      targetLatency: low ? Math.max(3, segment * 3) : segment * 3,
      targetLatencyTolerance: low ? 1 : segment,
      maxPlaybackRate: 1.1,
      minPlaybackRate: 0.95,
    },
  };
}

/**
 * Playlist retries. A broadcast turns `live` as soon as the encoder connects, a few seconds
 * before the transcoder uploads its first playlist, so a viewer who opens it then gets 404s for a
 * moment: keep retrying the live playlist for about 20 s instead of giving up after one retry.
 */
export function manifestConfig(session: Pick<Session, 'isLive'>): {
  retryParameters: { maxAttempts: number; baseDelay?: number; backoffFactor?: number };
} {
  if (!session.isLive) return { retryParameters: { maxAttempts: 3 } };
  return { retryParameters: { maxAttempts: 7, baseDelay: 1000, backoffFactor: 1.5 } };
}

function droppedFrames(video: HTMLVideoElement): number {
  return video.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0;
}

/** Shaka error -> something to show the viewer. */
export function describeShakaError(error: { code?: number; category?: number; data?: unknown[] }) {
  const status = Array.isArray(error.data) ? error.data[1] : undefined;
  if (error.category === 1 && (status === 401 || status === 403)) {
    return new PlaybackError(
      'session_expired',
      'This viewing session has ended. Reload the page to keep watching.',
    );
  }
  if (error.category === 1) {
    return new PlaybackError(
      'network',
      'The video stopped loading. Check your connection and try again.',
    );
  }
  if (error.category === 6) {
    return new PlaybackError(
      'drm_error',
      'This browser could not unlock the video. Try another browser.',
    );
  }
  if (error.category === 4) {
    return new PlaybackError('unsupported', 'This browser cannot play this video.');
  }
  return new PlaybackError(
    `playback_${error.code ?? 'error'}`,
    'Something went wrong while playing this video.',
  );
}

/** Safari without MSE (older iPhones): the browser plays HLS itself, keys via ?session= URIs. */
function nativeHls(video: HTMLVideoElement, session: Session): Engine | null {
  if (!session.sources.hls || !video.canPlayType('application/vnd.apple.mpegurl')) return null;
  video.src = withCdnQuery(session.sources.hls, session);
  return {
    qualities: () => [],
    current: () => video.videoHeight || 0,
    isAuto: () => true,
    setQuality: () => undefined,
    stats: () => ({
      height: video.videoHeight || 0,
      bitrate: 0,
      droppedFrames: droppedFrames(video),
    }),
    seekRange: () => nativeSeekRange(video),
    destroy: async () => {
      video.removeAttribute('src');
      video.load();
    },
  };
}

export async function createEngine(
  video: HTMLVideoElement,
  session: Session,
  events: EngineEvents,
): Promise<Engine> {
  const { default: shaka } = await import('shaka-player');
  shaka.polyfill.installAll();
  const hasDrm = !session.isLive && (session.drm?.systems.length ?? 0) > 0;
  if (!shaka.Player.isBrowserSupported()) {
    // Native HLS can only play the AES-128 package; DRM needs Shaka's EME handling.
    const native = hasDrm ? null : nativeHls(video, session);
    if (native) return native;
    if (hasDrm) throw drmUnsupported();
    throw new PlaybackError(
      'unsupported',
      'This browser cannot play protected video. Try a current version of Chrome, Edge, Firefox or Safari.',
    );
  }

  const player = new shaka.Player();
  await player.attach(video);
  const { RequestType } = shaka.net.NetworkingEngine;
  const token = session.sessionToken;
  const choice = await chooseDrm(session);
  if (choice === 'unsupported') {
    await player.destroy();
    throw drmUnsupported();
  }
  player.getNetworkingEngine()?.registerRequestFilter((type, request) => {
    if (
      type === RequestType.LICENSE ||
      type === RequestType.KEY ||
      type === RequestType.SERVER_CERTIFICATE
    ) {
      if (!request.uris.some((uri) => uri.includes('session='))) {
        request.headers['Authorization'] = `Bearer ${token}`;
      }
    }
    request.uris = request.uris.map((uri) => withCdnQuery(uri, session));
  });
  player.configure({
    streaming: streamingConfig(session),
    manifest: manifestConfig(session),
    abr: { enabled: true },
    drm: drmConfig(choice, session),
  });

  const heightNow = () => player.getVariantTracks().find((t) => t.active)?.height ?? 0;
  let lastHeight = 0;
  const reportQuality = () => {
    const height = heightNow();
    if (height && height !== lastHeight) {
      lastHeight = height;
      events.onQualityChange(height);
    }
  };
  player.addEventListener('adaptation', reportQuality);
  player.addEventListener('variantchanged', reportQuality);
  player.addEventListener('error', (event) => {
    const detail = (
      event as unknown as { detail: { code?: number; category?: number; data?: unknown[] } }
    ).detail;
    events.onError(describeShakaError(detail));
  });

  const { hls } = session.sources;
  // Live broadcasts are packaged as HLS only.
  const dash = session.isLive ? null : session.sources.dash;
  let loaded = false;
  if (choice) {
    try {
      await player.load(choice.manifest);
    } catch (error) {
      throw describeShakaError(error as { code?: number; category?: number; data?: unknown[] });
    }
    loaded = true;
  } else if (dash && (await clearKeySupported())) {
    try {
      await player.load(dash);
      loaded = true;
    } catch (error) {
      if (!hls) throw describeShakaError(error as { code?: number; category?: number });
    }
  }
  if (!loaded) {
    if (!hls) throw new PlaybackError('unsupported', 'This browser cannot play this video.');
    try {
      await player.load(hls);
    } catch (error) {
      throw describeShakaError(error as { code?: number; category?: number; data?: unknown[] });
    }
  }
  reportQuality();

  let destroyed: Promise<void> | null = null;
  return {
    qualities: () =>
      [
        ...new Set(
          player
            .getVariantTracks()
            .map((t) => t.height ?? 0)
            .filter(Boolean),
        ),
      ].sort((a, b) => b - a),
    current: heightNow,
    isAuto: () => player.getConfiguration().abr.enabled,
    setQuality: (height) => {
      if (height === 'auto') {
        player.configure({ abr: { enabled: true } });
        return;
      }
      const track = player
        .getVariantTracks()
        .filter((t) => t.height === height)
        .sort((a, b) => b.bandwidth - a.bandwidth)[0];
      if (!track) return;
      player.configure({ abr: { enabled: false } });
      player.selectVariantTrack(track, true);
      reportQuality();
    },
    stats: () => {
      const stats = player.getStats();
      const active = player.getVariantTracks().find((t) => t.active);
      return {
        height: active?.height ?? (Number.isFinite(stats.height) ? stats.height : 0),
        bitrate:
          active?.bandwidth ?? (Number.isFinite(stats.streamBandwidth) ? stats.streamBandwidth : 0),
        droppedFrames: Number.isFinite(stats.droppedFrames)
          ? stats.droppedFrames
          : droppedFrames(video),
      };
    },
    seekRange: () => {
      const range = player.seekRange();
      return { start: range.start, end: range.end };
    },
    // The player may tear the engine down early (a blocked viewer) and again on unmount.
    destroy: () => (destroyed ??= player.destroy()),
  };
}
