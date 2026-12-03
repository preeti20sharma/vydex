/// <reference types="vitest/config" />
// Builds the standalone player.js (`pnpm --filter @vaultstream/player-sdk build`). The player
// app's build runs the same config and writes player.js next to the player (see its build-sdk
// script), so it is served at player.<domain>/v1/player.js.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const brand = JSON.parse(readFileSync(new URL('../../../brand.json', import.meta.url), 'utf8')) as {
  playerGlobal: string;
};

export default defineConfig({
  define: { __PLAYER_GLOBAL__: JSON.stringify(brand.playerGlobal) },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2019',
    lib: {
      entry: fileURLToPath(new URL('./src/global.ts', import.meta.url)),
      formats: ['iife'],
      name: `${brand.playerGlobal}PlayerSdk`,
      fileName: () => 'player.js',
    },
  },
  test: { environment: 'jsdom', globals: true },
});
