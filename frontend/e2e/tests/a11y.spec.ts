/**
 * WCAG 2.1 AA checks with axe-core on the key pages, in the light and the dark theme.
 * Results and known issues: docs/accessibility.md.
 */
import { expect, test } from '@playwright/test';

import { expectNoAxeViolations } from '../support/axe';
import { app } from '../support/dashboard';
import { OWNER_STATE, PLAYER_URL, SITE_URL } from '../support/env';

const THEMES = ['light', 'dark'] as const;

for (const colorScheme of THEMES) {
  test.describe(`marketing site (${colorScheme})`, () => {
    test.use({ colorScheme });

    for (const [name, path] of [
      ['home', '/'],
      ['pricing', '/pricing/'],
      ['tool: VOD bandwidth calculator', '/tools/vod-bandwidth-calculator/'],
    ] as const) {
      test(name, async ({ page }, testInfo) => {
        await page.goto(`${SITE_URL}${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        // Count-up numbers and the hero player mock settle first.
        await page.waitForLoadState('networkidle');
        await expectNoAxeViolations(page, testInfo, `site-${name}-${colorScheme}`);
      });
    }
  });

  test.describe(`dashboard (${colorScheme})`, () => {
    test.use({ colorScheme, storageState: OWNER_STATE });

    for (const [name, path, heading] of [
      ['overview', '', /Welcome/],
      ['videos', 'videos', 'Videos'],
      ['player studio', 'player-studio', 'Player studio'],
      ['billing', 'billing', 'Billing'],
    ] as const) {
      test(name, async ({ page }, testInfo) => {
        await page.goto(app(path));
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await page.waitForLoadState('networkidle');
        // Skeletons have gone: the page is in its loaded state.
        await expect(page.locator('.MuiSkeleton-root')).toHaveCount(0);
        await expectNoAxeViolations(page, testInfo, `dashboard-${name}-${colorScheme}`);
      });
    }
  });
}

test('player in demo mode', async ({ page }, testInfo) => {
  await page.goto(`${PLAYER_URL}/?demo=1`);
  await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
  await expectNoAxeViolations(page, testInfo, 'player-demo');
  // And with the controls showing, after the viewer starts playback.
  await page.getByRole('button', { name: 'Play' }).first().click();
  await page.mouse.move(200, 200);
  await expectNoAxeViolations(page, testInfo, 'player-demo-playing');
});
