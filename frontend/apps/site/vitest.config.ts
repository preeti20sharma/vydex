import { fileURLToPath } from 'node:url';

import mdx from '@mdx-js/rollup';
import { defineConfig } from 'vitest/config';

// Tests import content through the same `@/` alias as the app, and the MDX stories compile the
// way Next compiles them, so content validation runs on the real files. Component tests opt into
// jsdom with a `// @vitest-environment jsdom` comment.
export default defineConfig({
  plugins: [mdx()],
  // Page smoke tests render TSX; tsconfig keeps JSX for Next, so compile it here.
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
});
