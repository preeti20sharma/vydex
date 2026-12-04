// Performance budget for the dashboard, like the player's: the JS a first visit downloads before
// anything renders (the entry chunk plus every chunk index.html preloads), the entry chunk on its
// own, and the largest route chunk loaded on demand. Sizes are gzip. Run after `vite build`.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const BUDGETS = {
  // Set in Phase 12 at about 10 % over the measured sizes: initial 431 KB (React, MUI, MUI X
  // Charts and the app shell; charts are preloaded because the Overview, the landing page, draws
  // them), entry 115 KB, largest route 132 KB (Videos, with the Uppy uploader and the data grid).
  initial: 475 * KB,
  entry: 130 * KB,
  route: 150 * KB,
};

const dist = new URL('../dist/', import.meta.url);
const assets = new URL('assets/', dist);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const gz = (file) => gzipSync(readFileSync(new URL(file, assets))).length;
const kb = (n) => `${(n / KB).toFixed(1)} KB`;

const initialFiles = [
  ...html.matchAll(/<script[^>]+src="[^"]*\/assets\/([^"]+\.js)"/g),
  ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="[^"]*\/assets\/([^"]+\.js)"/g),
].map((m) => m[1]);
const entryFile = html.match(/<script[^>]+src="[^"]*\/assets\/([^"]+\.js)"/)?.[1];
if (!entryFile) {
  console.error('No entry script in dist/index.html.');
  process.exit(1);
}
const initial = [...new Set(initialFiles)].reduce((sum, f) => sum + gz(f), 0);
const entry = gz(entryFile);
const lazy = readdirSync(assets)
  .filter((f) => f.endsWith('.js') && !initialFiles.includes(f))
  .map((f) => ({ f, size: gz(f) }))
  .sort((a, b) => b.size - a.size);
const route = lazy[0]?.size ?? 0;

const rows = [
  ['Initial JS (entry + preloaded)', initial, BUDGETS.initial],
  [`Entry chunk (${entryFile})`, entry, BUDGETS.entry],
  [`Largest lazy chunk (${lazy[0]?.f ?? 'none'})`, route, BUDGETS.route],
];
let over = false;
for (const [label, size, budget] of rows) {
  console.warn(`Dashboard ${label}, gzip: ${kb(size)} / ${kb(budget)}`);
  if (size > budget) over = true;
}
if (over) {
  console.error('Dashboard bundle is over budget. See scripts/check-size.mjs.');
  process.exit(1);
}
