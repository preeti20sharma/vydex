/**
 * Post-build check on the static export in out/: every internal link, image and stylesheet in
 * every page resolves to a file, every sitemap URL has a page, and every page has its OG image.
 * Run by `pnpm build`; exits non-zero with a list of what is broken.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const out = join(import.meta.dirname, '..', 'out');
if (!existsSync(out)) {
  console.error('check-links: no out/ folder; run next build first');
  process.exit(1);
}

const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

/** Maps a URL path to a file in out/, as a static host with trailing slashes would. */
function resolves(urlPath) {
  const clean = decodeURI(urlPath.split('#')[0].split('?')[0]);
  if (clean === '') return true; // pure fragment or query link
  const target = join(out, ...clean.split('/').filter(Boolean));
  if (clean.endsWith('/')) return existsSync(join(target, 'index.html'));
  return existsSync(target) || existsSync(`${target}.html`);
}

const problems = [];
const pages = files(out).filter((f) => f.endsWith('.html'));
const attr = /\s(?:href|src)="([^"]+)"/g;

for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  const where = relative(out, page).split(sep).join('/');
  for (const [, raw] of html.matchAll(attr)) {
    const url = raw.replaceAll('&amp;', '&');
    if (!url.startsWith('/') || url.startsWith('//')) continue; // external, mailto:, tel:, data:
    if (url.startsWith('/app/')) continue; // the dashboard is a separate app
    if (!resolves(url)) problems.push(`${where}: broken link ${url}`);
  }
  if (
    !/<meta property="og:image" content="[^"]+\/og\/[a-z0-9-]+\.png"/.test(html) &&
    !where.startsWith('404')
  ) {
    problems.push(`${where}: no og:image`);
  }
}

const sitemap = readFileSync(join(out, 'sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
for (const path of locs) {
  if (!resolves(path)) problems.push(`sitemap.xml: ${path} has no page`);
  const og = path === '/' ? 'home' : path.slice(1, -1).replaceAll('/', '-');
  if (!existsSync(join(out, 'og', `${og}.png`)))
    problems.push(`sitemap.xml: ${path} has no og/${og}.png`);
}

if (problems.length) {
  console.error(`check-links: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const summary = `${pages.length} pages, ${locs.length} sitemap URLs, all links resolve`;
process.stdout.write(`check-links: ${summary}\n`);
