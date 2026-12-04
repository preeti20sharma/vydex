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

export type StreamStatus = 'idle' | 'live' | 'ended' | 'scheduled';

/** A live session's broadcast: how far back viewers may go and how close to the edge to play. */
export interface SessionLive {
  streamId: string;
  status: StreamStatus;
  startedAt: string | null;
  latencyMode: 'low' | 'normal';
  segmentSeconds: number;
  dvr: { enabled: boolean; window: number };
}

/** The live chat socket for this viewer (`url` already carries the token). */
export interface SessionChat {
  mode: 'anonymous' | 'authenticated' | 'off';
  url: string;
  token: string;
  canSend: boolean;
  needsName: boolean;
  name: string | null;
  slowMode: number;
  maxLength: number;
}

export type DrmSystem = 'widevine' | 'playready' | 'fairplay';

/** Real DRM for this session; `systems` is empty on the Encrypted (AES-128/ClearKey) tier. */
export interface SessionDrm {
  provider: string | null;
  systems: DrmSystem[];
  licenseUrls: Partial<Record<DrmSystem, string>>;
  fairplayCertificateUrl: string | null;
  offline: { allowed: boolean; rentalSeconds: number };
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
  /** "Encrypted" or "DRM (Widevine, PlayReady, FairPlay)". */
  encryption: string;
  /** Absent from servers before DRM support; treated as no DRM. */
  drm?: SessionDrm;
  /** Live streams: HLS only, no duration; VOD sessions send false and nulls below. */
  isLive?: boolean;
  /** Seconds viewers can rewind; 0 when DVR is off. */
  dvrWindow?: number | null;
  live?: SessionLive | null;
  chat?: SessionChat | null;
}

/** The chat socket URL with the token, whether or not the server already put it there. */
export function chatSocketUrl(chat: Pick<SessionChat, 'url' | 'token'>): string {
  if (/[?&]token=/.test(chat.url)) return chat.url;
  return `${chat.url}${chat.url.includes('?') ? '&' : '?'}token=${encodeURIComponent(chat.token)}`;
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
