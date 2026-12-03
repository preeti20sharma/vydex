/**
 * Importing `@/content` runs every schema and cross-reference check, so a passing import is the
 * main assertion. The rest checks what the schemas cannot see: copy rules from the brief.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { comparisons, faqCategories, features, glossaryTerms, solutions, stories } from '@/content';
import { footerColumns, headerMenus } from '@/content/navigation';
import { allRoutes } from '@/lib/routes';

describe('content', () => {
  it('has the page counts the brief asks for', () => {
    expect(features).toHaveLength(12);
    expect(solutions).toHaveLength(8);
    expect(stories.length).toBeGreaterThanOrEqual(3);
    expect(comparisons.length).toBeGreaterThanOrEqual(3);
    expect(glossaryTerms.length).toBeGreaterThanOrEqual(20);
    expect(faqCategories.flatMap((c) => c.items).length).toBeGreaterThanOrEqual(30);
  });

  it('never hard-codes the brand name, so one config constant renames the site', () => {
    const offenders = sourceFiles(join(process.cwd(), 'src')).filter((f) =>
      /Vaultstream/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('only links to pages that exist', () => {
    const paths = new Set(allRoutes().map((r) => r.path));
    const internal = [
      ...headerMenus.flatMap((m) =>
        'groups' in m && m.groups
          ? [...m.groups.flatMap((g) => g.links.map((l) => l.href)), m.aside?.href]
          : [m.href],
      ),
      ...footerColumns.flatMap((c) => c.links.map((l) => l.href)),
    ].filter(
      (h): h is string => typeof h === 'string' && h.startsWith('/') && !h.startsWith('/app/'),
    );
    const missing = internal
      .map((h) => h.split('#')[0]!.split('?')[0]!)
      .filter((h) => !paths.has(h));
    expect(missing).toEqual([]);
  });
});

describe('route registry', () => {
  const routes = allRoutes();

  it('has unique paths with trailing slashes', () => {
    expect(new Set(routes.map((r) => r.path)).size).toBe(routes.length);
    for (const r of routes) expect(r.path).toMatch(/^\/(?:[a-z0-9-]+\/)*$/);
  });

  it('keeps titles and descriptions inside search-result limits', () => {
    for (const r of routes) {
      expect(r.title.length, r.path).toBeLessThanOrEqual(70);
      expect(r.description.length, r.path).toBeGreaterThanOrEqual(50);
      expect(r.description.length, r.path).toBeLessThanOrEqual(170);
    }
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|mdx)$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}
