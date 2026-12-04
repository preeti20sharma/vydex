/**
 * Webhooks in the dashboard: add an endpoint, send a test event, read it in the delivery log
 * (drawer, replay), rotate the secret and delete the endpoint. The URL is a public host, so the
 * test delivery really goes out; whatever it answers, the log must record it.
 */
import { expect, test } from '@playwright/test';

import { app, dashboardApi, dialog } from '../support/dashboard';
import { OWNER_STATE, unique } from '../support/env';

test.use({ storageState: OWNER_STATE });

// Leave no e2e endpoints behind, even when a step fails (an organization may have 20).
test.afterEach(async ({ page }) => {
  if (!page.url().startsWith('http')) return;
  const hooks = await dashboardApi<{ id: number; url: string }[]>(
    page,
    'GET',
    '/api/app/developers/webhooks/',
  );
  for (const hook of Array.isArray(hooks.data) ? hooks.data : []) {
    if (hook.url.startsWith('https://example.com/e2e-hooks/')) {
      await dashboardApi(page, 'DELETE', `/api/app/developers/webhooks/${hook.id}/`);
    }
  }
});

test('endpoint lifecycle with the delivery log drawer and dialogs', async ({ page }) => {
  test.setTimeout(120_000);
  const url = `https://example.com/e2e-hooks/${unique()}`;
  await page.goto(app('developers?tab=webhooks'));
  await expect(page.getByRole('heading', { name: 'Webhook endpoints' })).toBeVisible();

  // Add: the signing secret is shown once.
  await page.getByRole('button', { name: 'Add endpoint' }).click();
  const add = dialog(page, 'Add a webhook endpoint');
  await add.getByLabel('Endpoint URL').fill(url);
  await add.getByRole('checkbox', { name: /video:ready/ }).check();
  await add.getByRole('checkbox', { name: /video:deleted/ }).check();
  await add.getByRole('button', { name: 'Add endpoint' }).click();
  const added = dialog(page, 'Endpoint added');
  await expect(added.getByText(/whsec_[A-Za-z0-9+/=]+/)).toBeVisible();
  await added.getByRole('button', { name: /stored it/ }).click();
  const row = page.getByRole('row').filter({ hasText: url });
  await expect(row).toBeVisible();
  await expect(row.getByText('2 events')).toBeVisible();

  // Test event: the answer shows inline, delivered or not.
  await row.getByRole('button', { name: 'Test' }).click();
  const testDialog = dialog(page, 'Send a test event');
  await testDialog.getByRole('button', { name: 'Send test event' }).click();
  await expect(testDialog.getByTestId('test-result')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(testDialog).toBeHidden();

  // Delivery log: filter to this endpoint, open the delivery, replay it.
  await page.getByRole('combobox', { name: 'Endpoint' }).click();
  await page.getByRole('option', { name: url }).click();
  const delivery = page
    .getByRole('row')
    .filter({ hasText: 'video:ready' })
    .filter({ hasText: 'Test' })
    .first();
  await expect(delivery).toBeVisible();
  await delivery.getByRole('button', { name: /Details for delivery/ }).click();
  const drawer = dialog(page, 'video:ready delivery');
  await expect(drawer.getByText('Payload', { exact: true })).toBeVisible();
  await expect(drawer.getByText('webhook-id', { exact: true })).toBeVisible();
  await expect(drawer.locator('code[data-language="json"]').first()).toContainText(
    '"event": "video:ready"',
  );
  await drawer.getByRole('button', { name: 'Replay' }).click();
  await expect(drawer.getByText(/Sent again as delivery #\d+/)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Rotate: confirm, then the new secret is shown with the overlap note.
  await row.getByRole('button', { name: `Actions for ${url}` }).click();
  await page.getByRole('menuitem', { name: 'Rotate signing secret' }).click();
  await dialog(page, 'Rotate the signing secret?')
    .getByRole('button', { name: 'Rotate secret' })
    .click();
  const rotated = dialog(page, 'New signing secret');
  await expect(rotated.getByText(/whsec_/)).toBeVisible();
  await rotated.getByRole('button', { name: /stored it/ }).click();

  // Delete: confirm, and the row goes.
  await row.getByRole('button', { name: `Actions for ${url}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await dialog(page, 'Delete this endpoint?')
    .getByRole('button', { name: 'Delete endpoint' })
    .click();
  await expect(page.getByRole('row').filter({ hasText: url })).toHaveCount(0);
});
