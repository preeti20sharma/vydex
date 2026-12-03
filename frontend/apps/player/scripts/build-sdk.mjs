// Builds player.js (packages/player-sdk) into this app's dist/, so it is served beside the player
// at player.<domain>/v1/player.js. Run after `vite build`.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

await build({
  configFile: fileURLToPath(
    new URL('../../../packages/player-sdk/vite.config.ts', import.meta.url),
  ),
  root: fileURLToPath(new URL('../../../packages/player-sdk/', import.meta.url)),
  logLevel: 'warn',
  build: { outDir: fileURLToPath(new URL('../dist', import.meta.url)), emptyOutDir: false },
});
console.warn('player.js written to dist/player.js');
