import { expect, type Page } from '@playwright/test';

import { DASHBOARD_URL, DEMO_PASSWORD } from './env';

/** Absolute dashboard URL for an app path such as `videos` or `developers?tab=webhooks`. */
export const app = (path = '') => `${DASHBOARD_URL}${path.replace(/^\//, '')}`;

/** Sign in through the real form and wait for the shell. */
export async function signIn(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto(app('auth/login'));
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app\/?(\?.*)?$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/**
 * Call the dashboard API from inside the page, with the session cookie and CSRF header the app
 * itself uses. For setup and cleanup that is not what a test is about.
 */
export async function dashboardApi<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const cookie = () =>
        document.cookie
          .split('; ')
          .find((c) => c.startsWith('vs_csrftoken='))
          ?.split('=')[1] ?? '';
      if (method !== 'GET' && !cookie()) {
        await fetch('/api/app/csrf/', { credentials: 'include' });
      }
      const response = await fetch(path, {
        method,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(method === 'GET' ? {} : { 'X-CSRFToken': decodeURIComponent(cookie()) }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      return { status: response.status, data: data as never };
    },
    { method, path, body },
  );
}

/** The single open MUI dialog (or drawer) with this accessible name. */
export const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
