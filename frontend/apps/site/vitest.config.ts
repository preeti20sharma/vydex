import { fileURLToPath } from 'node:url';

import mdx from '@mdx-js/rollup';
import { defineConfig } from 'vitest/config';

// Tests import content through the same `@/` alias as the app, and the MDX stories compile the
// way Next compiles them, so content validation runs on the real files.
export default defineConfig({
  plugins: [mdx()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
});
