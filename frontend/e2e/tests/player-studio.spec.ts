/** Player studio: a profile's changes show in the live preview, then save and persist. */
import { expect, test } from '@playwright/test';

import { app, dashboardApi, dialog } from '../support/dashboard';
import { OWNER_STATE, unique } from '../support/env';

test.use({ storageState: OWNER_STATE });

test('create a profile, preview a colour, save it, then delete it', async ({ page }) => {
  const name = `E2E profile ${unique()}`;
  await page.goto(app('player-studio'));
  await expect(page.getByRole('heading', { level: 1, name: 'Player studio' })).toBeVisible();

  await page.getByRole('button', { name: 'New profile' }).click();
  const create = dialog(page, 'New player profile');
  await create.getByLabel('Name').fill(name);
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(create).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Profile name' })).toHaveValue(name);

  // The preview is the real player in demo mode, driven over postMessage before saving.
  const preview = page.frameLocator('iframe[title="Player preview"]');
  await expect(preview.getByRole('button', { name: 'Play' }).first()).toBeVisible();
  const color = page.getByRole('textbox', { name: 'Main color', exact: true });
  await color.fill('#C2410C');
  await expect
    .poll(() =>
      preview
        .locator('[style*="--vs-primary"]')
        .first()
        .evaluate((el) => (el as HTMLElement).style.getPropertyValue('--vs-primary')),
    )
    .toBe('#C2410C');

  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('button', { name: 'Save profile' })).toBeDisabled();

  // Saved on the server: a reload shows the stored colour.
  const profiles = await dashboardApi<
    { id: number; name: string; theme: { primaryColor: string } }[]
  >(page, 'GET', '/api/app/player-profiles/');
  const saved = profiles.data.find((p) => p.name === name);
  expect(saved?.theme.primaryColor.toUpperCase()).toBe('#C2410C');
  await page.reload();
  await page.getByRole('navigation', { name: 'Player profiles' }).getByText(name).click();
  await expect(page.getByRole('textbox', { name: 'Main color', exact: true })).toHaveValue(
    '#C2410C',
  );

  // Clean up through the UI's delete confirmation.
  await page.getByRole('button', { name: 'Delete profile' }).click();
  await dialog(page, 'Delete this profile?')
    .getByRole('button', { name: /Delete/ })
    .click();
  await expect(
    page.getByRole('navigation', { name: 'Player profiles' }).getByText(name),
  ).toHaveCount(0);
});
