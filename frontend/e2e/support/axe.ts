import { writeFile } from 'node:fs/promises';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

/** WCAG 2.1 A and AA: what brief section 12 asks for. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface AxeOptions {
  /** CSS selectors to leave out, each with a reason in the caller. */
  exclude?: string[];
  /** Scan only inside this selector. */
  include?: string;
}

/** Run axe on the page as it is now; attach the full report and fail on any violation. */
export async function expectNoAxeViolations(
  page: Page,
  testInfo: TestInfo,
  label: string,
  options: AxeOptions = {},
) {
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (options.include) builder = builder.include(options.include);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();
  const report = testInfo.outputPath(`axe-${label.replace(/[^\w-]+/g, '_')}.json`);
  await writeFile(report, JSON.stringify(results.violations, null, 2));
  await testInfo.attach(`axe-${label}`, { path: report, contentType: 'application/json' });
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n` +
      v.nodes
        .slice(0, 6)
        .map((n) => `    ${n.target.join(' ')}\n      ${n.failureSummary?.replace(/\n/g, ' ')}`)
        .join('\n'),
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}
