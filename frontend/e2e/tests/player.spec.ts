/**
 * The player in a real browser, without the media pipeline:
 * - demo mode (what the dashboard previews), operated with the keyboard;
 * - a stubbed playback session whose "manifest" is a clip the browser records itself, to check
 *   the real Shaka engine plays it, engine stats reach the heartbeats, the watermark is drawn,
 *   and the last heartbeat goes out with navigator.sendBeacon when the page is hidden.
 * The full OTP → session → license flow with real media is in pipeline.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';

import { API_URL, PLAYER_URL } from '../support/env';

const OTP = 'e2e'.padEnd(32, 'x');
const PLAYBACK_INFO = 'eyJ2aWRlb0lkIjoiZTJlIn0.c2ln';

/**
 * The watermark is drawn in a closed shadow root. This init script keeps a handle on every shadow
 * root the page attaches, so the test can find the canvas inside; the player itself is unchanged.
 */
async function exposeShadowRoots(page: Page) {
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
}

/** Painted watermark pixels: canvases in the recorded shadow roots with any non-transparent pixel. */
function watermarkPixels(page: Page) {
  return page.evaluate(() => {
    const roots = (window as unknown as { __e2eShadowRoots?: ShadowRoot[] }).__e2eShadowRoots;
    let painted = 0;
    for (const root of roots ?? []) {
      for (const canvas of Array.from(root.querySelectorAll('canvas'))) {
        const ctx = canvas.getContext('2d');
        if (!ctx || !canvas.width || !canvas.height) continue;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted += 1;
      }
    }
    return painted;
  });
}

test.describe('demo mode', () => {
  test('plays a fake timeline and is operable with the keyboard', async ({ page }) => {
    await page.goto(`${PLAYER_URL}/?demo=1`);
    const play = page.getByRole('button', { name: 'Play' }).first();
    await expect(play).toBeVisible();

    // Keyboard: focus the big play button and start playback with Enter.
    await play.focus();
    await page.keyboard.press('Enter');
    const pause = page.getByRole('button', { name: 'Pause' }).first();
    await expect(pause).toBeVisible();
    const seek = page.getByRole('slider', { name: 'Seek' });
    const start = Number(await seek.getAttribute('aria-valuenow'));
    await expect
      .poll(async () => Number(await seek.getAttribute('aria-valuenow')))
      .toBeGreaterThan(start);

    // The settings menu takes focus, moves with the arrow keys and returns focus on close.
    const settings = page.getByRole('button', { name: 'Settings' });
    await settings.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Settings' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Enter'); // first row: Speed
    const speedMenu = page.getByRole('menu', { name: 'Playback speed' });
    await expect(speedMenu.getByRole('menuitemradio', { name: 'Normal' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(speedMenu).toBeHidden();
    await expect(settings).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(settings).toBeFocused();

    // Focus is visible on the controls (WCAG 2.4.7).
    const outline = await settings.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });
});

test.describe('stubbed session', () => {
  test('real engine: plays, reports stats, draws the watermark, beacons on hide', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Records its clip with Chromium’s MediaRecorder.');
    await exposeShadowRoots(page);

    // A 4-second 640x360 MP4 (H.264) recorded by the browser itself: no ffmpeg needed.
    await page.goto(`${PLAYER_URL}/?demo=1`);
    const recorded = await page.evaluate(async () => {
      const record = async () => {
        const canvas = Object.assign(document.createElement('canvas'), {
          width: 640,
          height: 360,
        });
        const ctx = canvas.getContext('2d')!;
        const stream = canvas.captureStream(25);
        const recorder = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs=avc1' });
        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => chunks.push(e.data);
        let frame = 0;
        const draw = () => {
          ctx.fillStyle = `hsl(${(frame += 7) % 360} 60% 40%)`;
          ctx.fillRect(0, 0, 640, 360);
        };
        draw();
        const timer = setInterval(draw, 40);
        recorder.start();
        await new Promise((resolve) => setTimeout(resolve, 4000));
        const stopped = new Promise((resolve) => (recorder.onstop = resolve));
        recorder.stop();
        await stopped;
        clearInterval(timer);
        return new Blob(chunks, { type: 'video/mp4' });
      };
      /** The recording really plays past 1s at 640x360 (now and then a recording is unplayable). */
      const playable = (blob: Blob) =>
        new Promise<boolean>((resolve) => {
          const probe = document.createElement('video');
          probe.muted = true;
          probe.ontimeupdate = () => {
            if (probe.currentTime > 1) resolve(probe.videoHeight === 360);
          };
          probe.onerror = () => resolve(false);
          setTimeout(() => resolve(false), 8000);
          probe.src = URL.createObjectURL(blob);
          probe.play().catch(() => resolve(false));
        });
      let blob = await record();
      let ok = await playable(blob);
      for (let attempt = 1; attempt < 4 && !ok; attempt += 1) {
        blob = await record();
        ok = await playable(blob);
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      bytes.forEach((b) => (binary += String.fromCharCode(b)));
      return { ok, data: btoa(binary) };
    });
    expect(recorded.ok, 'the browser recorded a playable clip').toBe(true);
    const clip = Buffer.from(recorded.data, 'base64');

    const media = `${API_URL}/e2e-media/clip.mp4`;
    // The browser's media loader asks for byte ranges; answer them as a file server would.
    await page.route(`${API_URL}/e2e-media/**`, async (route) => {
      const range = /bytes=(\d+)-(\d*)/.exec((await route.request().headerValue('range')) ?? '');
      if (!range) return route.fulfill({ status: 200, contentType: 'video/mp4', body: clip });
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1;
      return route.fulfill({
        status: 206,
        contentType: 'video/mp4',
        headers: {
          'accept-ranges': 'bytes',
          'content-range': `bytes ${start}-${end}/${clip.length}`,
        },
        body: clip.subarray(start, end + 1),
      });
    });
    await page.route(`${API_URL}/v1/playback/session`, (route) =>
      route.fulfill({
        json: {
          sessionToken: 'e2e-session',
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          video: { id: 'e2e', title: 'E2E clip', duration: 4, width: 640, height: 360 },
          sources: {
            mode: 'proxy',
            dash: media,
            hls: null,
            cdnBase: null,
            cdnQuery: null,
            thumbnails: null,
          },
          license: {
            clearkey: `${API_URL}/license/v1/clearkey`,
            keyBase: `${API_URL}/license/v1/keys`,
          },
          poster: null,
          captions: [],
          chapters: [],
          watermark: [
            {
              type: 'static',
              text: 'e2e viewer@example.com',
              color: '#FFFFFF',
              opacity: 0.8,
              size: 24,
              x: 0.1,
              y: 0.1,
            },
          ],
          theme: {},
          encryption: 'Encrypted',
          isLive: false,
          dvrWindow: null,
          live: null,
          chat: null,
        },
      }),
    );
    const heartbeats: { body: Record<string, unknown>; contentType: string; type: string }[] = [];
    await page.route(`${API_URL}/v1/playback/heartbeat`, async (route) => {
      const request = route.request();
      heartbeats.push({
        body: JSON.parse(request.postData() ?? '{}') as Record<string, unknown>,
        contentType: (await request.headerValue('content-type')) ?? '',
        type: request.resourceType(),
      });
      await route.fulfill({ json: { interval: 1, stop: null } });
    });

    const video = page.locator('video');
    // The engine has loaded the media; the viewer presses play (a real user gesture, so the
    // browser's autoplay policy never decides the outcome). currentTime then advances.
    // (This caught a race: a superseded engine's late destroy detached the video element.)
    await page.goto(`${PLAYER_URL}/?otp=${OTP}&playbackInfo=${PLAYBACK_INFO}`);
    await expect(video).toBeAttached();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThanOrEqual(1);
    await page.getByRole('button', { name: 'Play' }).first().click();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(1);

    // The watermark canvas has painted pixels.
    await expect.poll(() => watermarkPixels(page)).toBeGreaterThan(50);

    // Heartbeats carry the engine's stats.
    await expect.poll(() => heartbeats.map((h) => h.body.event)).toContain('start');
    await expect.poll(() => heartbeats.length).toBeGreaterThan(1);
    const last = heartbeats.at(-1)!.body as {
      position: number;
      rendition: { height: number; bitrate: number };
      droppedFrames: number;
      bufferSeconds: number;
      signals: { webdriver: boolean };
    };
    expect(last.position).toBeGreaterThan(0);
    expect(last.rendition.height).toBe(360);
    expect(typeof last.droppedFrames).toBe('number');
    expect(last.signals.webdriver).toBe(true); // automation is reported, as the piracy rules expect

    // Page hidden or closed: the pending watch time goes out with sendBeacon, as text/plain.
    const before = heartbeats.length;
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const beaconSent = () =>
      heartbeats.slice(before).find((h) => h.contentType.startsWith('text/plain'));
    await expect
      .poll(() => Boolean(beaconSent()), { message: 'a sendBeacon heartbeat' })
      .toBe(true);
    const beacon = beaconSent();
    expect(beacon!.type).toBe('ping');
    expect(beacon!.body.sessionToken).toBe('e2e-session');
  });

  test('a refused session shows why', async ({ page }) => {
    await page.route(`${API_URL}/v1/playback/session`, (route) =>
      route.fulfill({
        status: 403,
        json: { code: 'domain_not_allowed', message: 'This video cannot be played on this site.' },
      }),
    );
    await page.goto(`${PLAYER_URL}/?otp=${OTP}&playbackInfo=${PLAYBACK_INFO}`);
    await expect(page.getByRole('alert')).toContainText(
      'This video cannot be played on this site.',
    );
    await expect(page.getByRole('alert')).toContainText('domain_not_allowed');
  });
});
