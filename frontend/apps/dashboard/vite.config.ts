/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8000';

export default defineConfig({
  // Served by nginx / CloudFront under /app on the main domain.
  base: '/app/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Fail loudly instead of drifting to another port, so the dashboard URL stays predictable.
    strictPort: true,
    // brand.json sits at the repo root, outside the pnpm workspace.
    fs: { allow: [repoRoot] },
    // Same-origin in development too, so the session cookie and CSRF work exactly as in prod.
    proxy: {
      '/api': {
        target: api,
        changeOrigin: false,
        // With the API down, say so on the page instead of a generic "Something went wrong".
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (!('writeHead' in res) || res.headersSent) return;
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                code: 'api_unreachable',
                message: `The API is not running at ${api}. Start it (see the README quick start), then try again.`,
              }),
            );
          });
        },
      },
      '/ws': { target: api.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: {
    sourcemap: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: they change far less often than the app code.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'react';
          if (/[\\/](@mui[\\/]x-charts|@mui[\\/]x-internal-gestures|d3-[a-z-]+)[\\/]/.test(id))
            return 'charts';
          if (
            /[\\/](@mui[\\/](material|system|utils|styled-engine)|@emotion|@popperjs)[\\/]/.test(id)
          )
            return 'mui';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    css: false,
    // Page tests render the whole app (lazy routes, MUI, charts); under `pnpm -r test` they share
    // the machine with every other package, so the 5 s default is too tight.
    testTimeout: 20_000,
  },
});
