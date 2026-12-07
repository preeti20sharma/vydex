/**
 * The main flow, upload to playback, end to end with real media:
 *   sign in → upload a synthetic clip → wait for the pipeline (FFmpeg, Shaka Packager) →
 *   create an API key → mint an OTP with the public API → play it in the embedded player
 *   (currentTime advances, the watermark is drawn) → a page on another domain is refused.
 *
 * Needs the whole stack: object storage (MinIO), Celery workers with FFmpeg and Shaka Packager,
 * and `ffmpeg` on this machine to make the clip. CI runs it under Docker Compose with
 * E2E_PIPELINE=1 (see the e2e job in .github/workflows/ci.yml). Elsewhere it skips.
 * The native Windows stack (scripts/native) runs it too; E2E_FFMPEG points at an ffmpeg that
 * is not on the PATH, and E2E_CLIP_SECONDS makes a longer clip (default 6).
 */
import { spawnSync } from 'node:child_process';

import { expect, test, type Page } from '@playwright/test';

import { app, dashboardApi, dialog } from '../support/dashboard';
import { API_URL, OWNER_STATE, PLAYER_URL, unique } from '../support/env';

const enabled = process.env.E2E_PIPELINE === '1';
const ffmpeg = process.env.E2E_FFMPEG ?? 'ffmpeg';
const clipSeconds = Number(process.env.E2E_CLIP_SECONDS ?? 6);
const hasFfmpeg = spawnSync(ffmpeg, ['-hide_banner', '-version']).status === 0;

test.use({ storageState: OWNER_STATE });

/** An embedding page on `origin`, served by the test itself, with the player in an iframe. */
async function embedOn(page: Page, origin: string, playerUrl: string) {
  // Chrome's Local Network Access checks block a public page from framing a localhost player
  // (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS). Only a secure page can be allowed to, so the
  // embedding pages are https (served by the route below, no certificate needed) and the test
  // grants the permission a viewer would be asked for.
  await page
    .context()
    .grantPermissions(['local-network-access'], { origin })
    .catch(() => undefined); // browsers without the permission don't block either
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><title>Embed</title><body style="margin:0">
        <iframe id="player" title="Video" src="${playerUrl}" style="width:960px;height:540px;border:0"
          allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
      </body></html>`,
    }),
  );
  await page.goto(`${origin}/lesson.html`);
  return page.frameLocator('#player');
}

async function mintOtp(page: Page, secret: string, videoId: string, domain: string) {
  const response = await page.request.post(`${API_URL}/v1/videos/${videoId}/otp`, {
    headers: { Authorization: `Apisecret ${secret}` },
    data: {
      ttl: 600,
      whitelisthref: domain,
      userId: 'e2e-viewer',
      email: 'viewer@example.com',
      annotate: [
        {
          type: 'static',
          text: '{email}',
          color: '#FFFFFF',
          opacity: 0.8,
          size: 28,
          x: 0.1,
          y: 0.1,
        },
      ],
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as { otp: string; playbackInfo: string };
}

test('upload to playback, with the domain lock', async ({ page }, testInfo) => {
  test.skip(
    !enabled,
    'Needs the Docker Compose stack (MinIO, media workers with FFmpeg and Shaka Packager): set E2E_PIPELINE=1.',
  );
  test.skip(!hasFfmpeg, 'ffmpeg is needed on this machine to make the test clip.');
  test.skip(testInfo.project.name !== 'desktop-chrome', 'Runs once, on desktop.');
  test.setTimeout(10 * 60_000);

  // Progress pushed to the dashboard over the notifications socket, and the player's key requests.
  type Progress = { type?: string; videoId?: string; status?: string; progress?: number };
  const progress: Progress[] = [];
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/ws/notifications/')) return;
    socket.on('framereceived', ({ payload }) => {
      try {
        const event = JSON.parse(String(payload)) as Progress;
        if (event.type === 'video.progress') progress.push(event);
      } catch {
        // not JSON: ignore
      }
    });
  });
  const keyResponses: number[] = [];
  page.on('response', (response) => {
    if (/\/license\/v1\/(keys\/|clearkey)|\/v1\/(keys\/|clearkey)/.test(response.url())) {
      keyResponses.push(response.status());
    }
  });

  // 1. A short synthetic clip (test pattern and a tone): no third-party media.
  // No dashes or underscores: the title is the file name, with those turned into spaces.
  const title = `e2eclip${unique()}`;
  const file = testInfo.outputPath(`${title}.mp4`);
  const made = spawnSync(ffmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=25',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    String(clipSeconds),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '50',
    '-c:a',
    'aac',
    '-shortest',
    file,
  ]);
  expect(made.status, made.stderr.toString()).toBe(0);

  // 2. Upload through the dashboard (S3 multipart straight to object storage).
  await page.goto(app('videos'));
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  const upload = dialog(page, 'Upload videos');
  await upload.getByTestId('file-input').setInputFiles(file);
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible({
    timeout: 60_000,
  });

  // 3. Wait for transcode and packaging.
  let videoId = '';
  await expect
    .poll(
      async () => {
        const list = await dashboardApi<{
          results?: { id: string; title: string; status: string }[];
        }>(page, 'GET', `/api/app/videos/?q=${encodeURIComponent(title)}`);
        const video = list.data.results?.find((v) => v.title === title);
        videoId = video?.id ?? '';
        if (video?.status === 'failed') throw new Error('The pipeline failed for the test clip.');
        return video?.status;
      },
      { timeout: 8 * 60_000, intervals: [2_000, 5_000] },
    )
    .toBe('ready');
  // The dashboard heard the worker's progress over the socket, up to Ready.
  const mine = progress.filter((event) => event.videoId === videoId);
  expect(mine.some((event) => event.status === 'processing')).toBe(true);
  expect(mine.some((event) => event.status === 'ready' && event.progress === 100)).toBe(true);

  // 4. An API key at the OTP creator level, from the Developers page.
  await page.goto(app('developers?tab=keys'));
  await page.getByRole('button', { name: 'Create API key' }).click();
  const create = dialog(page, 'Create an API key');
  await create.getByLabel('Name').fill(`E2E ${title}`);
  await create.getByRole('button', { name: 'Create key' }).click();
  const shown = dialog(page, /created/);
  const secret = ((await shown.locator('code').first().textContent()) ?? '').trim();
  expect(secret.length).toBeGreaterThan(20);
  await shown.getByRole('button', { name: /stored it/ }).click();

  // 5. Play it, embedded on the allowed site.
  await page.addInitScript(() => {
    const roots: ShadowRoot[] = [];
    (window as unknown as { __e2eShadowRoots: ShadowRoot[] }).__e2eShadowRoots = roots;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
      const root = attach.call(this, init);
      roots.push(root);
      return root;
    };
  });
  const allowed = await mintOtp(page, secret, videoId, 'allowed.e2e.test');
  const player = await embedOn(
    page,
    'https://allowed.e2e.test',
    `${PLAYER_URL}/?otp=${allowed.otp}&playbackInfo=${allowed.playbackInfo}&autoplay=1`,
  );
  const video = player.locator('video');
  await expect(video).toBeAttached({ timeout: 30_000 });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 60_000 })
    .toBeGreaterThan(1);
  // The content key came from the license endpoint (ClearKey for DASH, or the HLS AES key).
  expect(keyResponses).toContain(200);
  const painted = () =>
    player.locator('body').evaluate(() => {
      const roots = (window as unknown as { __e2eShadowRoots?: ShadowRoot[] }).__e2eShadowRoots;
      let count = 0;
      for (const root of roots ?? []) {
        for (const canvas of Array.from(root.querySelectorAll('canvas'))) {
          const ctx = canvas.getContext('2d');
          if (!ctx || !canvas.width || !canvas.height) continue;
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count += 1;
        }
      }
      return count;
    });
  await expect.poll(painted).toBeGreaterThan(50);
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/uploaded-video-playing.png` });
  }

  // 6. The same video embedded on another site is refused, and the player says so.
  const other = await mintOtp(page, secret, videoId, 'allowed.e2e.test');
  const refused = await embedOn(
    page,
    'https://wrong.e2e.test',
    `${PLAYER_URL}/?otp=${other.otp}&playbackInfo=${other.playbackInfo}`,
  );
  await expect(refused.getByRole('alert')).toBeVisible({ timeout: 30_000 });
  await expect(refused.getByRole('alert')).toContainText(/Code: \w+/);
  await expect(refused.locator('video')).toHaveCount(0);
});
