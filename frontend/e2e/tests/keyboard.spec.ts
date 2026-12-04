/** Keyboard-only use of the dashboard shell: skip link, menus and the phone navigation drawer. */
import { expect, test } from '@playwright/test';

import { app } from '../support/dashboard';
import { OWNER_STATE } from '../support/env';

test.use({ storageState: OWNER_STATE });

test('the skip link is the first stop and moves focus to the content', async ({ page }) => {
  await page.goto(app('videos'));
  await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible(); // shown when focused
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

test('menus open, move and close with the keyboard and give focus back', async ({ page }) => {
  await page.goto(app(''));
  const account = page.getByRole('button', { name: /^Account menu/ });
  await account.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const items = menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(account).toBeFocused();

  // A focus ring is drawn on the focused control (2.4.7).
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const ring = await account.evaluate((el) => {
    const style = getComputedStyle(el);
    return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
  });
  expect(ring).toBe(true);
});

test('phones: the navigation drawer opens from the keyboard and closes with Escape', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'The drawer replaces the sidebar on small screens only.');
  await page.goto(app(''));
  const open = page.getByRole('button', { name: 'Open navigation' });
  await open.focus();
  await page.keyboard.press('Enter');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Videos' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/videos/);
  await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible();
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(nav).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
});
