/** Trades the OTP from the embed URL for a playback session. */
import type { PlayerParams } from './params';

export interface WatermarkLayer {
  type: 'moving' | 'static';
  text: string;
  color: string;
  opacity: number;
  /** Font size in px when the video is 720 px tall. */
  size: number;
  interval?: number;
  skip?: number;
  x?: number;
  y?: number;
}

export interface Chapter {
  /** Seconds. */
  start: number;
  title: string;
}

export interface Caption {
  id: number;
  language: string;
  label: string;
  default: boolean;
  url: string;
}

/** The parts of the player profile (backend: apps/playback/theme.py) this player uses. */
export interface PlayerTheme {
  primaryColor: string;
  skipSeconds: number;
  speedControl: boolean;
  speeds: number[];
  captionsControl: boolean;
  volumeControl: boolean;
  qualityControl: boolean;
  chapters: boolean;
  fullscreen: boolean;
  keyboardShortcuts: boolean;
}

export interface Session {
  sessionToken: string;
  expiresAt: string;
  video: { id: string; title: string; duration: number | null };
  sources: {
    mode: 'proxy' | 'cdn';
    dash: string | null;
    hls: string | null;
    cdnBase: string | null;
    cdnQuery: string | null;
  };
  license: { clearkey: string };
  poster: string | null;
  captions: Caption[];
  chapters: Chapter[];
  watermark: WatermarkLayer[];
  theme: PlayerTheme;
}

export class PlaybackError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const API = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000')
  .trim()
  .replace(/\/$/, '');

export async function startSession(params: PlayerParams, api = API): Promise<Session> {
  let response: Response;
  try {
    response = await fetch(`${api}/v1/playback/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        otp: params.otp,
        playbackInfo: params.playbackInfo,
        // Firefox has no ancestorOrigins; the API falls back to the referrer.
        ancestorOrigins: Array.from(window.location.ancestorOrigins ?? []),
        referrer: document.referrer,
        player: params.player ?? '',
      }),
    });
  } catch {
    throw new PlaybackError('network', 'We could not reach the server. Check your connection.');
  }
  const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
  if (!response.ok)
    throw new PlaybackError(
      body.code ?? 'error',
      body.message ?? 'This video can’t be played right now.',
    );
  return body as unknown as Session;
}

/** Adds the CloudFront signature to URLs on the CDN; every other URL is returned unchanged. */
export function signUrl(url: string, sources: Session['sources']): string {
  const { cdnBase, cdnQuery } = sources;
  if (!cdnBase || !cdnQuery || !url.startsWith(cdnBase)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${cdnQuery}`;
}
