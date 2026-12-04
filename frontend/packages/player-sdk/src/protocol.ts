/**
 * postMessage contract between the customer page (player.js) and the player iframe.
 * Every message carries `source` and `version` so unrelated messages on the page are ignored.
 */
import type { PlayerTheme, WatermarkLayer } from './theme';

export const MESSAGE_SOURCE = 'vaultstream-player';
export const PROTOCOL_VERSION = 1;

export type PlayerCommand =
  | { type: 'hello' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; time: number }
  | { type: 'setSpeed'; rate: number }
  | { type: 'setQuality'; height: number | 'auto' }
  | { type: 'getState'; requestId: string }
  /**
   * Mobile SDKs: an app integrity verdict token (Play Integrity on Android, App Attest on iOS)
   * for the player to send with its playback session. Answered by an `integrity` event.
   */
  | { type: 'integrity'; platform: IntegrityPlatform; token: string; appId?: string }
  /** Dashboard previews only (`?demo=1`). A real playback session ignores it. */
  | { type: 'preview'; theme?: Partial<PlayerTheme>; watermark?: WatermarkLayer[] };

export type IntegrityPlatform = 'android' | 'ios';

export interface PlayerState {
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  playbackRate: number;
  /** Height of the quality playing now; 0 when unknown. */
  quality: number;
  qualities: number[];
  ready: boolean;
}

export type PlayerEvent =
  | { type: 'ready'; duration: number; qualities: number[] }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'timeupdate'; currentTime: number; duration: number }
  | { type: 'ended' }
  | { type: 'error'; code: string; message: string }
  | { type: 'qualitychange'; height: number }
  /** `unverified` until the server verifies verdicts; `error` when it could not be sent. */
  | { type: 'integrity'; verdict: string; provider: string | null }
  | ({ type: 'state'; requestId: string } & PlayerState);

export interface Envelope<T> {
  source: typeof MESSAGE_SOURCE;
  version: typeof PROTOCOL_VERSION;
  payload: T;
}

export function wrap<T>(payload: T): Envelope<T> {
  return { source: MESSAGE_SOURCE, version: PROTOCOL_VERSION, payload };
}

function unwrap<T>(data: unknown): T | null {
  const envelope = data as Partial<Envelope<T>> | null;
  if (!envelope || typeof envelope !== 'object') return null;
  if (envelope.source !== MESSAGE_SOURCE || envelope.version !== PROTOCOL_VERSION) return null;
  const payload = envelope.payload as { type?: unknown } | null | undefined;
  return payload && typeof payload === 'object' && typeof payload.type === 'string'
    ? (payload as T)
    : null;
}

/**
 * Accepts a message only from the expected origin and window, and only if it is ours.
 * Never trust `event.data` from any other origin: a hostile frame could fake player events.
 */
export function readEnvelope<T>(
  event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
  expected: { origin: string; window?: MessageEventSource | null },
): T | null {
  if (event.origin !== expected.origin) return null;
  if (expected.window !== undefined && event.source !== expected.window) return null;
  return unwrap<T>(event.data);
}

/**
 * The player's side: commands come only from the page that embeds it (``window.parent``), and from
 * that page's origin when the browser tells us what it is.
 */
export function readCommand(
  event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
  expected: { parent: MessageEventSource | null; parentOrigin?: string | null },
): PlayerCommand | null {
  if (!expected.parent || event.source !== expected.parent) return null;
  if (expected.parentOrigin && event.origin !== expected.parentOrigin) return null;
  return unwrap<PlayerCommand>(event.data);
}
