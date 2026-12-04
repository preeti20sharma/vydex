/** Piracy tracker: seeded findings, the viewer timeline and the CSV export (a real download). */
import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { app } from '../support/dashboard';
import { OWNER_STATE } from '../support/env';

test.use({ storageState: OWNER_STATE });

test('export the ranked viewers as CSV', async ({ page }) => {
  await page.goto(app('piracy'));
  await expect(page.getByRole('heading', { level: 1, name: 'Piracy tracker' })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const csv = await readFile((await download.path())!, 'utf8');
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  expect(header).toMatch(/user/i);
  expect(header).toMatch(/score/i);
  expect(rows.length).toBeGreaterThan(0);
});
