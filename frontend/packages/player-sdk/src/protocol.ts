/**
 * postMessage contract between the customer page (player.js) and the player iframe.
 * Every message carries `source` and `version` so unrelated messages on the page are ignored.
 * The full `getInstance()` API (play, pause, seek, events) is built on this in phase 5.
 */
export const MESSAGE_SOURCE = 'vaultstream-player';
export const PROTOCOL_VERSION = 1;

export type PlayerCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; time: number }
  | { type: 'setSpeed'; rate: number }
  | { type: 'setQuality'; height: number | 'auto' }
  | { type: 'getState'; requestId: string };

export type PlayerEvent =
  | { type: 'ready'; duration: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'timeupdate'; currentTime: number }
  | { type: 'ended' }
  | { type: 'error'; code: string; message: string }
  | { type: 'qualitychange'; height: number }
  | { type: 'state'; requestId: string; currentTime: number; duration: number; paused: boolean };

export interface Envelope<T> {
  source: typeof MESSAGE_SOURCE;
  version: typeof PROTOCOL_VERSION;
  payload: T;
}

export function wrap<T>(payload: T): Envelope<T> {
  return { source: MESSAGE_SOURCE, version: PROTOCOL_VERSION, payload };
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
  const data = event.data as Partial<Envelope<T>> | null;
  if (!data || typeof data !== 'object') return null;
  if (data.source !== MESSAGE_SOURCE || data.version !== PROTOCOL_VERSION) return null;
  return (data.payload ?? null) as T | null;
}
