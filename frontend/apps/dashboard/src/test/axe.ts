import axe from 'axe-core';

/**
 * WCAG 2.1 A/AA rule ids that fail inside `node`. jsdom has no layout, so colour contrast is
 * checked in a real browser by the e2e suite (frontend/e2e/tests/a11y.spec.ts) instead.
 */
export async function axeViolations(node: Element): Promise<string[]> {
  const results = await axe.run(node, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}
