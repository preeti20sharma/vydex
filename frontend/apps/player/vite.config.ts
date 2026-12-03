/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

export default defineConfig({
  // Deployed at player.<domain>/v1/ ; relative base keeps the build path-agnostic.
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5174, fs: { allow: [repoRoot] } },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        // Shaka gets its own chunk so the app bundle can be budgeted separately (scripts/check-size.mjs).
        manualChunks: (id) => (id.includes('shaka-player') ? 'shaka' : undefined),
      },
    },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test-setup.ts'], css: false },
});
