/** postMessage between the player and the page around it (see @vaultstream/player-sdk). */
import { type PlayerCommand, type PlayerEvent, readCommand, wrap } from '@vaultstream/player-sdk';

export interface Bridge {
  send(event: PlayerEvent): void;
  destroy(): void;
}

/** The embedding page's origin, when the browser tells us. Events go only there. */
export function parentOrigin(): string | null {
  const ancestors = window.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) return ancestors[0] ?? null;
  try {
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}

export function createBridge(onCommand: (command: PlayerCommand) => void): Bridge {
  const parent = window.parent !== window ? window.parent : null;
  const origin = parentOrigin();
  const listener = (event: MessageEvent) => {
    const command = readCommand(event, { parent, parentOrigin: origin });
    if (command) onCommand(command);
  };
  window.addEventListener('message', listener);
  return {
    send(event) {
      // Without a known origin (no ancestorOrigins and no referrer) events still reach the
      // embedding page; they carry only playback state, never tokens.
      parent?.postMessage(wrap(event), origin ?? '*');
    },
    destroy() {
      window.removeEventListener('message', listener);
    },
  };
}
