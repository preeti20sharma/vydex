/**
 * The React Native side of the bridge: parse what the page posts, and build the JavaScript that
 * runs a player command in it. The commands mirror `player.js` (`play`, `pause`, `seek`,
 * `setSpeed`, `setQuality`, `reportIntegrity`).
 */
import type { IntegrityPlatform } from '@vaultstream/player-sdk';

import { type BridgeMessage, PLAYER_EVENTS, scriptJson } from './html';

export type PlayerEventName = (typeof PLAYER_EVENTS)[number] | 'bridge';

export interface BridgeEvent {
  event: PlayerEventName;
  data: Record<string, unknown>;
}

/** A message from the page, or null for anything that isn't ours. */
export function parseBridgeMessage(raw: unknown): BridgeEvent | null {
  if (typeof raw !== 'string' || raw.length > 64 * 1024) return null;
  let message: Partial<BridgeMessage>;
  try {
    message = JSON.parse(raw) as Partial<BridgeMessage>;
  } catch {
    return null;
  }
  if (!message || message.source !== 'vaultstream-sdk' || typeof message.event !== 'string') {
    return null;
  }
  const known: readonly string[] = [...PLAYER_EVENTS, 'bridge'];
  if (!known.includes(message.event)) return null;
  const data = message.data && typeof message.data === 'object' ? message.data : {};
  return { event: message.event as PlayerEventName, data };
}

export type PlayerCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; time: number }
  | { type: 'setSpeed'; rate: number }
  | { type: 'setQuality'; height: number | 'auto' }
  | { type: 'integrity'; platform: IntegrityPlatform; token: string; appId?: string };

/** JavaScript for `WebView.injectJavaScript`: runs one command on the page's player. */
export function commandScript(command: PlayerCommand): string {
  let call: string;
  switch (command.type) {
    case 'play':
    case 'pause':
      call = `p.${command.type}()`;
      break;
    case 'seek':
      call = `p.seek(${Number(command.time) || 0})`;
      break;
    case 'setSpeed':
      call = `p.setSpeed(${Number(command.rate) || 1})`;
      break;
    case 'setQuality':
      call = `p.setQuality(${command.height === 'auto' ? "'auto'" : Number(command.height) || "'auto'"})`;
      break;
    case 'integrity':
      call = `p.reportIntegrity(${scriptJson({
        platform: command.platform,
        token: command.token,
        appId: command.appId ?? '',
      })})`;
      break;
  }
  // injectJavaScript needs the script to end with a value.
  return `(function(){var p=window.__vaultstream;if(p){${call};}})();true;`;
}
