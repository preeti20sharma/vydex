/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Plugin } from 'vite';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const sdkRoot = fileURLToPath(new URL('../../packages/player-sdk/', import.meta.url));

/** Dev only: serve player.js (built from packages/player-sdk on each request) like production. */
function playerSdk(): Plugin {
  return {
    name: 'vaultstream-player-sdk',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (path !== '/player.js' && path !== '/v1/player.js') return next();
        build({
          configFile: `${sdkRoot}vite.config.ts`,
          root: sdkRoot,
          logLevel: 'silent',
          build: { write: false, sourcemap: false },
        })
          .then((result) => {
            const output = (Array.isArray(result) ? result[0] : result) as {
              output: { code?: string }[];
            };
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(output.output[0]?.code ?? '');
          })
          .catch(next);
      });
    },
  };
}

export default defineConfig({
  // Deployed at player.<domain>/v1/ ; relative base keeps the build path-agnostic.
  base: './',
  plugins: [react(), tailwindcss(), playerSdk()],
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
