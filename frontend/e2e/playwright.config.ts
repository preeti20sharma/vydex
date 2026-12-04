/**
 * End-to-end tests for the dashboard, player and marketing site.
 *
 * Prerequisites: the API on :8000 with a migrated and seeded database (`python manage.py migrate`
 * and `python manage.py seed_demo`). The dev servers below are reused when already running, and
 * started otherwise. See docs/accessibility.md and the README "Testing" section.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, defineConfig, devices } from '@playwright/test';

import { API_URL, DASHBOARD_URL, PLAYER_URL, SITE_URL } from './support/env';

const frontendDir = fileURLToPath(new URL('..', import.meta.url));
const backendDir = fileURLToPath(new URL('../../backend', import.meta.url));

/**
 * Playwright's own Chromium when it is installed (`pnpm exec playwright install chromium`), else the
 * Chrome already on the machine. `E2E_CHANNEL` forces one (`chrome`, `msedge`, `chromium`).
 */
function browserChannel(): string | undefined {
  if (process.env.E2E_CHANNEL) {
    return process.env.E2E_CHANNEL === 'chromium' ? undefined : process.env.E2E_CHANNEL;
  }
  try {
    return existsSync(chromium.executablePath()) ? undefined : 'chrome';
  } catch {
    return 'chrome';
  }
}
const channel = browserChannel();

const python =
  process.env.E2E_PYTHON ??
  // cmd.exe runs the webServer commands on Windows, and it needs backslashes.
  (process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python');
const port = (url: string, fallback: number) => Number(new URL(url).port || fallback);

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // One API process with SQLite locally; keep the write load modest.
  workers: Number(process.env.E2E_WORKERS ?? 2),
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }], ['github']]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/, use: { channel } },
    {
      name: 'desktop-chrome',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], channel },
    },
    {
      name: 'mobile',
      dependencies: ['setup'],
      use: { ...devices['Pixel 7'], channel },
    },
  ],
  // Reused when already running (the usual local case, and CI where Docker Compose runs the API).
  webServer: [
    {
      name: 'api',
      command:
        process.env.E2E_API_COMMAND ??
        `${python} -m uvicorn config.asgi:application --port ${port(API_URL, 8000)}`,
      cwd: backendDir,
      url: `${API_URL}/healthz`,
      env: {
        DJANGO_SETTINGS_MODULE: process.env.DJANGO_SETTINGS_MODULE ?? 'config.settings.local',
        PYTHONUTF8: '1',
      },
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      name: 'dashboard',
      command: 'pnpm --filter @vaultstream/dashboard dev',
      cwd: frontendDir,
      url: DASHBOARD_URL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      name: 'player',
      command: 'pnpm --filter @vaultstream/player dev',
      cwd: frontendDir,
      url: `${PLAYER_URL}/`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      name: 'site',
      command:
        process.env.E2E_SITE_COMMAND ??
        `pnpm --filter @vaultstream/site exec next dev --port ${port(SITE_URL, 3000)}`,
      cwd: frontendDir,
      url: `${SITE_URL}/`,
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
