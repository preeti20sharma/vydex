/**
 * Entry for the standalone player.js script (an IIFE that sets one global, named in brand.json
 * `playerGlobal`):
 *
 *   <script src="https://player.<domain>/v1/player.js"></script>
 *   <script>
 *     const player = Vaultstream.getInstance(document.querySelector('iframe'));
 *   </script>
 */
import { getInstance, PlayerClient } from './client';
import { PROTOCOL_VERSION } from './protocol';

declare const __PLAYER_GLOBAL__: string;

const api = Object.freeze({ getInstance, PlayerClient, protocolVersion: PROTOCOL_VERSION });

(window as unknown as Record<string, unknown>)[__PLAYER_GLOBAL__] = api;

export default api;
