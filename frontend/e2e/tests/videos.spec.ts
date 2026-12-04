/** The video library: search, layouts, filters and the video drawer, on seeded data. */
import { expect, test } from '@playwright/test';

import { app } from '../support/dashboard';
import { OWNER_STATE } from '../support/env';

test.use({ storageState: OWNER_STATE });

const WELCOME = 'Welcome to Demo Academy';

test('search, switch layouts, filter by status and open a video', async ({ page, isMobile }) => {
  await page.goto(app('videos'));
  await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible();
  await expect(page.getByRole('button', { name: WELCOME, exact: true })).toBeVisible();

  // Search narrows the library, and the query lands in the URL.
  await page.getByRole('searchbox', { name: 'Search videos' }).fill('welcome');
  await expect(page).toHaveURL(/[?&]q=welcome/);
  await expect(page.getByRole('button', { name: WELCOME, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Why videos leak', exact: true })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search videos' }).fill('');

  // The list layout is a table with row checkboxes for bulk actions.
  if (!isMobile) {
    await page.getByRole('button', { name: 'List view' }).click();
    await expect(page.getByRole('grid').or(page.getByRole('table')).first()).toBeVisible();
    await page.getByRole('button', { name: 'Grid view' }).click();
  }

  // Status filter: only failed videos.
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: /^Failed/ }).click();
  await expect(page).toHaveURL(/[?&]status=failed/);
  await expect(page.getByText('Failed').first()).toBeVisible();
  await expect(page.getByRole('button', { name: WELCOME, exact: true })).toHaveCount(0);
  await page.goto(app('videos'));

  // The drawer opens from the title and is addressable by URL.
  await page.getByRole('button', { name: WELCOME, exact: true }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/[?&]video=/);
  await expect(drawer.getByText('Details', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('trash keeps deleted videos for 7 days', async ({ page, isMobile }) => {
  await page.goto(app('videos'));
  if (isMobile) {
    // Phones get one select instead of the folder rail.
    await page.getByRole('combobox', { name: 'Showing' }).click();
    await page.getByRole('option', { name: 'Trash' }).click();
  } else {
    await page.getByRole('button', { name: 'Trash', exact: true }).click();
  }
  await expect(page).toHaveURL(/[?&]view=trash/);
  await expect(page.getByText(/Deleted for good on/).first()).toBeVisible();
});
