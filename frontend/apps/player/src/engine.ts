/**
 * Attaches a session to a <video>: encrypted DASH through Shaka Player, or HLS through the
 * browser's own player on Safari and iOS.
 */
import { PlaybackError, signUrl, type Session } from './session';

export interface Quality {
  height: number;
}

export interface Engine {
  qualities: Quality[];
  /** `null` lets the player choose. */
  setQuality(height: number | null): void;
  destroy(): Promise<void>;
}

/** Apple browsers play HLS natively and do not support ClearKey, so they never get DASH. */
export function prefersNativeHls(video: HTMLVideoElement, vendor = navigator.vendor): boolean {
  return vendor.startsWith('Apple') && video.canPlayType('application/vnd.apple.mpegurl') !== '';
}

const FAILED = 'Playback stopped. Reload the page to try again.';

export async function attach(
  video: HTMLVideoElement,
  session: Session,
  onError: (error: PlaybackError) => void,
): Promise<Engine> {
  const { sources } = session;
  if (sources.hls && prefersNativeHls(video)) {
    const failed = () => onError(new PlaybackError('playback_failed', FAILED));
    video.addEventListener('error', failed);
    video.src = sources.hls;
    return {
      qualities: [],
      setQuality: () => undefined,
      async destroy() {
        video.removeEventListener('error', failed);
        video.removeAttribute('src');
        video.load();
      },
    };
  }

  const { default: shaka } = await import('shaka-player');
  shaka.polyfill.installAll();
  if (!sources.dash || !shaka.Player.isBrowserSupported())
    throw new PlaybackError('unsupported', 'This browser can’t play protected video.');

  const player = new shaka.Player();
  try {
    await player.attach(video);
    player.configure({
      drm: { servers: { 'org.w3.clearkey': session.license.clearkey } },
      streaming: { bufferingGoal: 30, rebufferingGoal: 2 },
      abr: { restrictToElementSize: true },
    });
    const net = player.getNetworkingEngine();
    net?.registerRequestFilter((type, request) => {
      request.uris = request.uris.map((uri) => signUrl(uri, sources));
      // Only the license request carries the token: media URLs already have it or a signature.
      if (type === shaka.net.NetworkingEngine.RequestType.LICENSE)
        request.headers['Authorization'] = `Bearer ${session.sessionToken}`;
    });
    player.addEventListener('error', () => onError(new PlaybackError('playback_failed', FAILED)));
    await player.load(sources.dash);
  } catch (error) {
    await player.destroy();
    console.error('Playback failed to start', error);
    throw new PlaybackError('playback_failed', 'This video could not be loaded. Reload the page.');
  }

  const heights = new Set(player.getVariantTracks().map((t) => t.height ?? 0));
  return {
    qualities: [...heights]
      .filter(Boolean)
      .sort((a, b) => b - a)
      .map((height) => ({ height })),
    setQuality(height) {
      player.configure({ abr: { enabled: height === null } });
      const track = player.getVariantTracks().find((t) => t.height === height);
      if (track) player.selectVariantTrack(track, true);
    },
    destroy: () => player.destroy(),
  };
}
