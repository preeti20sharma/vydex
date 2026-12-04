/**
 * Post-build step on the static export: preload the self-hosted fonts every page's first screen
 * uses, so headings and body text render in their own face without a late swap (no layout
 * shift from fonts, brief section 12). The fonts are the Latin subsets of the variable heading
 * face (Plus Jakarta Sans: one file holds every weight, so the 700 and 800 headings share it) and
 * the body face (Inter).
 *
 * The files come from @fontsource-variable through the shared fonts.css, so webpack gives them
 * content-hashed names. This script finds those names in out/_next/static/media, checks that the
 * built stylesheet points at exactly those URLs (a preload of any other URL would download the
 * font twice), and adds `<link rel="preload" as="font" crossorigin>` to the head of every page.
 * Running it twice changes nothing. Run by `pnpm build`, before check-links.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FONTS = ['plus-jakarta-sans-latin-wght-normal', 'inter-latin-wght-normal'];

const out = join(import.meta.dirname, '..', 'out');
const media = join(out, '_next', 'static', 'media');
const cssDir = join(out, '_next', 'static', 'css');
if (!existsSync(media) || !existsSync(cssDir)) {
  console.error('preload-fonts: no out/_next/static; run next build first');
  process.exit(1);
}

const css = readdirSync(cssDir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => readFileSync(join(cssDir, f), 'utf8'))
  .join('\n');

const hrefs = FONTS.map((stem) => {
  const matches = readdirSync(media).filter(
    (f) => f.startsWith(`${stem}.`) && f.endsWith('.woff2'),
  );
  if (matches.length !== 1) {
    console.error(`preload-fonts: expected one ${stem}.*.woff2 in out, found ${matches.length}`);
    process.exit(1);
  }
  const href = `/_next/static/media/${matches[0]}`;
  if (!css.includes(href)) {
    console.error(`preload-fonts: the stylesheet does not use ${href}; refusing to preload it`);
    process.exit(1);
  }
  return href;
});

const tags = hrefs
  .map((href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin=""/>`)
  .join('');

const pages = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '_next' ? [] : pages(path);
    return name.endsWith('.html') ? [path] : [];
  });

let changed = 0;
for (const page of pages(out)) {
  const html = readFileSync(page, 'utf8');
  if (html.includes(tags)) continue;
  // Right after the charset and viewport, ahead of the stylesheet that references the fonts.
  const anchor = html.indexOf('<link rel="stylesheet"');
  const at = anchor >= 0 ? anchor : html.indexOf('</head>');
  if (at < 0) continue;
  writeFileSync(page, html.slice(0, at) + tags + html.slice(at));
  changed++;
}
console.warn(`preload-fonts: ${hrefs.length} fonts preloaded on ${changed} pages`);
