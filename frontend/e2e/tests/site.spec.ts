/** Marketing site: the home page and the free tools (all client-side). */
import { expect, test } from '@playwright/test';

import { SITE_URL } from '../support/env';

test.describe('marketing home', () => {
  test('hero, calls to action, sections and FAQ', async ({ page }) => {
    await page.goto(`${SITE_URL}/`);
    await expect(page).toHaveTitle(/Vaultstream/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Your videos play where you allow. Nowhere else.',
    );
    const hero = page.locator('section[aria-labelledby="home-title"]');
    await expect(hero.getByRole('link', { name: 'Start free trial' })).toHaveAttribute(
      'href',
      /signup/,
    );
    // The player mock's controls respond (speed cycles).
    const speed = hero.getByRole('button', { name: /Playback speed/ });
    const before = await speed.textContent();
    await speed.click();
    await expect(speed).not.toHaveText(before ?? '');

    // Metric band: screen readers get the final figure, not the count-up frames.
    await expect(page.getByText('2.4M+', { exact: true }).first()).toBeAttached();
    // FAQ accordion opens.
    const firstQuestion = page.getByRole('button', { expanded: false }).filter({ hasText: /\?$/ });
    const faq = page.locator(`[id="${await firstQuestion.first().getAttribute('id')}"]`);
    await faq.scrollIntoViewIfNeeded();
    await faq.click();
    await expect(faq).toHaveAttribute('aria-expanded', 'true');
  });

  test('prices are in the HTML, not filled in after load', async ({ page }) => {
    // The static export renders plan prices at build time (brief section 3).
    const response = await page.request.get(`${SITE_URL}/pricing/`);
    expect(await response.text()).toMatch(/\$\s?\d/);
    await page.goto(`${SITE_URL}/pricing/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test.describe('free tools', () => {
  test('the tools index lists every tool', async ({ page }) => {
    await page.goto(`${SITE_URL}/tools/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    for (const slug of [
      'vod-bandwidth-calculator',
      'live-bandwidth-calculator',
      'video-compressor',
      'caption-generator',
      'hls-player-test',
      'dash-player-test',
    ]) {
      await expect(page.locator(`main a[href="/tools/${slug}/"]`).first()).toBeVisible();
    }
  });

  test('the VOD bandwidth calculator recalculates as inputs change', async ({ page }) => {
    await page.goto(`${SITE_URL}/tools/vod-bandwidth-calculator/`);
    const total = page
      .locator('dt', { hasText: 'Total bandwidth' })
      .locator('xpath=following-sibling::dd[1]');
    await expect(total).not.toBeEmpty();
    const before = await total.textContent();
    const viewers = page.getByRole('spinbutton', { name: 'Viewers' });
    await viewers.fill('5000');
    await viewers.press('Enter');
    await expect(total).not.toHaveText(before ?? '');
    // The sales card on the right rail and the "More tools" list.
    await expect(
      page.getByRole('complementary', { name: 'Free trial and more tools' }),
    ).toBeVisible();
  });

  test('the live calculator and the stream testers load', async ({ page }) => {
    await page.goto(`${SITE_URL}/tools/live-bandwidth-calculator/`);
    await expect(page.getByRole('spinbutton', { name: 'Concurrent viewers' })).toBeVisible();

    // A share link loads the stream URL into the form but never starts playback.
    const src = 'https://example.com/stream/master.m3u8';
    await page.goto(`${SITE_URL}/tools/hls-player-test/?src=${encodeURIComponent(src)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator(`input[value="${src}"]`)).toBeVisible();

    await page.goto(`${SITE_URL}/tools/dash-player-test/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});
