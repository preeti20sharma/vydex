// Unit tests cover the plain-TypeScript parts (page builder, bridge, offline and integrity
// clients). The WebView component needs a React Native renderer, so it is typechecked only.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
