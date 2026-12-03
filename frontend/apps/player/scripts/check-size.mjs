// Performance budget: the player's own JS (everything except the Shaka chunk) must stay under
// 150 KB gzip. Run after `vite build`.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET = 150 * 1024;
const dir = new URL('../dist/assets/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('shaka'));
const total = files.reduce((sum, f) => sum + gzipSync(readFileSync(new URL(f, dir))).length, 0);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.warn(`Player JS (gzip, excluding Shaka): ${kb(total)} / ${kb(BUDGET)}`);
if (total > BUDGET) {
  console.error('Player bundle is over budget.');
  process.exit(1);
}
