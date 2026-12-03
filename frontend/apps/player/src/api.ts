/** The playback session: the player trades the embed code's OTP for everything it needs. */
import type { PlayerTheme, WatermarkLayer } from '@vaultstream/player-sdk';

import type { PlayerParams } from './params';

export interface SessionCaption {
  id: number;
  language: string;
  label: string;
  default: boolean;
  url: string;
}

export interface Chapter {
  start: number;
  title: string;
}

export interface Session {
  sessionToken: string;
  expiresAt: string;
  video: {
    id: string;
    title: string;
    duration: number | null;
    width: number | null;
    height: number | null;
  };
  sources: {
    mode: 'proxy' | 'cdn';
    dash: string | null;
    hls: string | null;
    cdnBase: string | null;
    cdnQuery: string | null;
    thumbnails: string | null;
  };
  license: { clearkey: string; keyBase: string };
  poster: string | null;
  captions: SessionCaption[];
  chapters: Chapter[];
  watermark: WatermarkLayer[];
  theme: Partial<PlayerTheme>;
  encryption: string;
}

export class PlaybackError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PlaybackError';
    this.code = code;
  }
}

export const API_URL: string = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
).replace(/\/$/, '');

function ancestorOrigins(): string[] {
  const list = window.location.ancestorOrigins;
  return list ? Array.from(list) : [];
}

export async function startSession(
  params: Pick<PlayerParams, 'otp' | 'playbackInfo' | 'player' | 'theme'>,
  fetchImpl: typeof fetch = fetch,
): Promise<Session> {
  let response: Response;
  try {
    response = await fetchImpl(`${API_URL}/v1/playback/session`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        otp: params.otp,
        playbackInfo: params.playbackInfo,
        ancestorOrigins: ancestorOrigins(),
        referrer: document.referrer,
        player: params.player ?? params.theme ?? '',
      }),
    });
  } catch {
    throw new PlaybackError('network', 'Could not reach the video service. Check your connection.');
  }
  const body = (await response.json().catch(() => null)) as
    (Session & { code?: string; message?: string }) | null;
  if (!response.ok || !body) {
    throw new PlaybackError(
      body?.code ?? `http_${response.status}`,
      body?.message ?? 'This video could not be loaded.',
    );
  }
  return body;
}

/** Append the CDN signature to a URL on the CDN (cdn delivery mode only). */
export function withCdnQuery(url: string, session: Pick<Session, 'sources'>): string {
  const { cdnBase, cdnQuery } = session.sources;
  if (!cdnBase || !cdnQuery || !url.startsWith(cdnBase) || url.includes('Key-Pair-Id=')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${cdnQuery}`;
}
