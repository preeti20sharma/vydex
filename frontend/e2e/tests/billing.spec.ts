/**
 * Billing with the manual (bank transfer) provider: order a top-up pack, get an invoice awaiting
 * payment, find it in the history and cancel it so reruns start clean.
 */
import { expect, test } from '@playwright/test';

import { app, dialog } from '../support/dashboard';
import { OWNER_STATE } from '../support/env';

test.use({ storageState: OWNER_STATE });

test('manual order: quote, invoice awaiting payment, cancel', async ({ page }) => {
  await page.goto(app('billing'));
  await expect(page.getByRole('heading', { level: 1, name: 'Billing' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Current plans' })).toBeVisible();

  // Demo Academy has a paid VOD plan in force, so bandwidth packs are on sale.
  await page
    .getByRole('button', { name: /^Buy \d+ GB bandwidth pack$/ })
    .first()
    .click();
  const order = page.getByRole('dialog');
  await expect(order.getByRole('table', { name: 'Order summary' })).toBeVisible();
  await expect(
    order.getByText('Nothing is charged automatically.', { exact: false }),
  ).toBeVisible();
  await order.getByRole('button', { name: 'Place order' }).click();
  await expect(dialog(page, 'Order placed')).toBeVisible();
  const awaiting = dialog(page, 'Order placed').getByText(/Invoice (\S+) is awaiting payment/);
  await expect(awaiting).toBeVisible();
  const number = /Invoice (\S+) is awaiting payment/.exec(
    (await awaiting.textContent()) ?? '',
  )![1]!;
  await dialog(page, 'Order placed').getByRole('button', { name: 'Done' }).click();

  // History: open the invoice and cancel it.
  await page.getByRole('tab', { name: 'Transaction history' }).click();
  await page.getByRole('button', { name: `View ${number}` }).click();
  const invoice = dialog(page, `Invoice ${number}`);
  await invoice.getByRole('button', { name: 'Cancel invoice' }).click();
  await expect(invoice.getByRole('button', { name: 'Cancel invoice' })).toBeHidden();
  // Focus moves to the new status once the cancel finishes; Escape only reaches the dialog then.
  await expect(invoice.locator(':focus')).toContainText('Cancelled');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('row').filter({ hasText: number })).toContainText(/Void|Cancelled/i);
});
