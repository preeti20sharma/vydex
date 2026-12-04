import createMDX from '@next/mdx';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const nextConfig: NextConfig = {
  // Fully static: deployed to S3 + CloudFront, no Node server.
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  // The shared UI kit ships TypeScript source.
  transpilePackages: ['@vaultstream/ui'],
  // brand.json, plans.json and the workspace packages live above this app.
  outputFileTracingRoot: repoRoot,
  experimental: {
    externalDir: true,
    // Import only the components a page uses from the barrel files.
    optimizePackageImports: ['@vaultstream/ui', '@mui/material', '@mui/icons-material'],
  },
  // Linting runs once for the whole workspace (pnpm lint), not per app build.
  eslint: { ignoreDuringBuilds: true },
  webpack(config: { module: { rules: object[] } }) {
    // The caption generator's transformers.js loads the ONNX runtime's WebAssembly from its own
    // CDN at run time. Without this, webpack would also copy the 27 MB file that onnxruntime-web
    // references through `new URL(…, import.meta.url)` into out/, where nothing uses it.
    config.module.rules.push({ test: /[\\/]onnxruntime-web[\\/]/, parser: { url: false } });
    return config;
  },
};

// Long-form content (customer stories, legal pages) is MDX imported by the page templates.
const withMDX = createMDX({ extension: /\.mdx$/ });

// `next dev` gets its own build folder: `next build` rewrites .next/, and doing that under a
// running dev server leaves it answering every request with a bare "Internal Server Error".
export default function config(phase: string): NextConfig {
  return withMDX({
    ...nextConfig,
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  });
}
