/** Sign-in and sign-up against the real API (allauth headless). */
import { expect, test, type APIRequestContext } from '@playwright/test';

import { app, signIn } from '../support/dashboard';
import { DEMO_ANALYST, unique } from '../support/env';

/** Mailpit (Docker Compose) catches the verification email; set to finish the signup flow. */
const MAILPIT_URL = process.env.E2E_MAILPIT_URL?.replace(/\/$/, '');

/** The 8-character confirmation code (ABCD-EFGH) from the newest email to this address. */
async function mailpitCode(request: APIRequestContext, base: string, email: string) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const query = encodeURIComponent(`to:"${email}"`);
    const search = await request.get(`${base}/api/v1/search?query=${query}`);
    const id = ((await search.json()) as { messages?: { ID: string }[] }).messages?.[0]?.ID;
    if (id) {
      const message = await request.get(`${base}/api/v1/message/${id}`);
      const text = ((await message.json()) as { Text?: string }).Text ?? '';
      const code = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`No confirmation email for ${email} in Mailpit`);
}

test.describe('sign in', () => {
  test('a wrong password says so and keeps the visitor on the form', async ({ page }) => {
    // A made-up address, so the lockout (5 failures per email and IP) never hits a demo user.
    await page.goto(app('auth/login'));
    await page.getByLabel('Work email').fill(`nobody-${unique()}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    // Shown under the password field, which is marked invalid and describes the error.
    await expect(page.getByText(/are not correct/)).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('the analyst signs in, lands on the overview and can sign out', async ({ page }) => {
    await signIn(page, DEMO_ANALYST);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
    await page.getByRole('button', { name: /^Account menu/ }).click();
    await page.getByRole('menuitem', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('a protected page sends a signed-out visitor to sign in and back', async ({ page }) => {
    await page.goto(app('billing'));
    await expect(page).toHaveURL(/\/auth\/login\?next=%2Fbilling/);
  });
});

test.describe('sign up', () => {
  test('a new visitor creates an account and is asked to confirm the email', async ({ page }) => {
    const email = `e2e-${unique()}@example.com`;
    await page.goto(app('auth/signup'));
    const submit = page.getByRole('button', { name: 'Create account' });
    await page.getByLabel('Full name').fill('Edith Tester');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('a-long-e2e-password-42');
    await page.getByLabel('Confirm password').fill('a-long-e2e-password-42');
    await expect(submit).toBeDisabled(); // the terms are not accepted yet
    await page.getByRole('checkbox', { name: /I agree to the terms/ }).check();
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(page).toHaveURL(/\/auth\/verify-email/);
    await expect(page.getByRole('heading', { level: 1, name: 'Check your inbox' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    if (!MAILPIT_URL) {
      // Locally the email goes to the API's console; CI reads it from Mailpit and goes on.
      test.info().annotations.push({ type: 'note', description: 'E2E_MAILPIT_URL not set' });
      return;
    }
    const code = await mailpitCode(page.request, MAILPIT_URL, email);
    await page.getByLabel('Confirmation code').fill(code);
    await page.getByRole('button', { name: /Confirm|Verify/ }).click();
    // A new signup gets its own organization on the free trial.
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
  });
});
