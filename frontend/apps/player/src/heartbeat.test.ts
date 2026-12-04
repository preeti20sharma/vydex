import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clientSignals, Heartbeat, type HeartbeatOptions } from './heartbeat';

interface Sent {
  event: string;
  position: number;
  watchedSeconds: number;
  signals: Record<string, unknown>;
  [key: string]: unknown;
}

const URL_ = 'https://api.example/v1/playback/heartbeat';

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

/** jsdom's Blob has no text(); read it the old way. */
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

/** Let the pending fetch promise and its .json() settle. */
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
}

function setup(overrides: Partial<HeartbeatOptions> = {}) {
  let position = 0;
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    json({ interval: 10, stop: null }),
  );
  const onStop = vi.fn();
  const sendBeacon = vi.fn((_url: string, _data: Blob) => true);
  const heartbeat = new Heartbeat({
    sessionToken: 'tok',
    url: URL_,
    fetch: fetchMock as unknown as typeof fetch,
    sendBeacon,
    onStop,
    encryptedMedia: async () => true,
    snapshot: () => ({
      position,
      rendition: { height: 720, bitrate: 2_500_000 },
      bufferSeconds: 12.34,
      droppedFrames: 3,
    }),
    ...overrides,
  });
  const bodies = () =>
    fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Sent);
  /** Play for `seconds` of wall time, sampling the position every 250 ms like timeupdate. */
  const play = async (seconds: number, rate = 1) => {
    for (let t = 0; t < seconds * 4; t++) {
      await vi.advanceTimersByTimeAsync(250);
      position += 0.25 * rate;
      heartbeat.sample(position);
    }
  };
  return {
    heartbeat,
    fetchMock,
    onStop,
    sendBeacon,
    bodies,
    play,
    setPosition: (p: number) => (position = p),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Heartbeat', () => {
  it('sends start, then a heartbeat every interval while playing, at the server’s pace', async () => {
    const t = setup();
    t.heartbeat.playingNow();
    await flush();
    expect(t.bodies()).toHaveLength(1);
    expect(t.bodies()[0]).toMatchObject({
      sessionToken: 'tok',
      event: 'start',
      position: 0,
      watchedSeconds: 0,
      rendition: { height: 720, bitrate: 2_500_000 },
      bufferSeconds: 12.3,
      droppedFrames: 3,
      signals: { encryptedMedia: true, visibility: 'visible', webdriver: false },
    });
    expect(t.fetchMock.mock.calls[0]?.[0]).toBe(URL_);
    expect(t.fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', credentials: 'omit' });

    await t.play(10);
    await flush();
    expect(t.bodies().map((b) => b.event)).toEqual(['start', 'heartbeat']);

    // The server asks for a slower beat.
    t.fetchMock.mockImplementation(async () => json({ interval: 20, stop: null }));
    await t.play(10);
    await flush();
    expect(t.bodies()).toHaveLength(3);
    await t.play(10);
    await flush();
    expect(t.bodies()).toHaveLength(3);
    await t.play(10);
    await flush();
    expect(t.bodies()).toHaveLength(4);
    t.heartbeat.destroy();
  });

  it('counts only time actually played: not paused time, not seeks', async () => {
    const t = setup();
    t.heartbeat.playingNow();
    await flush();
    await t.play(4);
    t.heartbeat.paused();
    await flush();
    expect(t.bodies()[1]).toMatchObject({ event: 'pause' });
    expect(t.bodies()[1]?.watchedSeconds).toBeCloseTo(4, 0);

    // Paused for a minute: no heartbeats and nothing counted.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.bodies()).toHaveLength(2);

    t.heartbeat.playingNow();
    await t.play(2);
    t.heartbeat.seeking();
    t.setPosition(500);
    t.heartbeat.seeked();
    await flush();
    const seek = t.bodies()[2];
    expect(seek).toMatchObject({ event: 'seek', position: 500 });
    expect(seek?.watchedSeconds).toBeCloseTo(2, 0);

    // A jump seen only through timeupdate (no seeking event) is not counted either.
    await t.play(1);
    t.setPosition(900);
    t.heartbeat.sample(900);
    await t.play(1);
    // Double speed plays two seconds of video per second, but only one second was spent.
    await t.play(2, 2);
    t.heartbeat.ended();
    await flush();
    const ended = t.bodies()[3];
    expect(ended).toMatchObject({ event: 'ended' });
    expect(ended?.watchedSeconds).toBeGreaterThan(3.4);
    expect(ended?.watchedSeconds).toBeLessThanOrEqual(4);
    t.heartbeat.destroy();
  });

  it('marks live sessions with isLive and leaves VOD bodies as they were', async () => {
    const vod = setup();
    vod.heartbeat.playingNow();
    await flush();
    expect(vod.bodies()[0]).not.toHaveProperty('isLive');
    vod.heartbeat.destroy();

    const live = setup({ isLive: true });
    live.heartbeat.playingNow();
    await flush();
    expect(live.bodies()[0]).toMatchObject({ event: 'start', isLive: true });
  });

  it('reports errors with their code and message', async () => {
    const t = setup();
    t.heartbeat.error('network', 'The video stopped loading.');
    await flush();
    expect(t.bodies()[0]).toMatchObject({
      event: 'error',
      error: { code: 'network', message: 'The video stopped loading.' },
    });
    t.heartbeat.destroy();
  });

  it('sends a text/plain beacon when the page is hidden or closed', async () => {
    const t = setup();
    t.heartbeat.playingNow();
    await flush();
    await t.play(3);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(t.sendBeacon).toHaveBeenCalledTimes(1);
    const [url, blob] = t.sendBeacon.mock.calls[0] as [string, Blob];
    expect(url).toBe(URL_);
    expect(blob.type).toBe('text/plain');
    vi.useRealTimers(); // FileReader runs on real timers
    const body = JSON.parse(await readBlob(blob)) as Sent;
    expect(body).toMatchObject({ sessionToken: 'tok', event: 'heartbeat' });
    expect(body.watchedSeconds).toBeCloseTo(3, 0);
    expect(body.signals.visibility).toBe('hidden');
    visibility.mockRestore();

    window.dispatchEvent(new Event('pagehide'));
    expect(t.sendBeacon).toHaveBeenCalledTimes(2);
    t.heartbeat.destroy();
    window.dispatchEvent(new Event('pagehide'));
    expect(t.sendBeacon).toHaveBeenCalledTimes(2);
  });

  it('stops for good when the server stops playback', async () => {
    const t = setup();
    t.fetchMock.mockImplementation(async () =>
      json({ interval: 10, stop: { code: 'blocked', message: 'You were blocked.' } }),
    );
    t.heartbeat.playingNow();
    await flush();
    expect(t.onStop).toHaveBeenCalledWith({ code: 'blocked', message: 'You were blocked.' });
    expect(t.heartbeat.stopped).toBe(true);
    await t.play(30);
    t.heartbeat.paused();
    t.heartbeat.beacon();
    await flush();
    expect(t.fetchMock).toHaveBeenCalledTimes(1);
    expect(t.sendBeacon).not.toHaveBeenCalled();
  });

  it('stops sending after a 401', async () => {
    const t = setup();
    t.fetchMock.mockImplementation(async () =>
      json({ code: 'session_invalid', message: 'Gone' }, { status: 401 }),
    );
    t.heartbeat.playingNow();
    await flush();
    await t.play(60);
    t.heartbeat.paused();
    await flush();
    expect(t.fetchMock).toHaveBeenCalledTimes(1);
    expect(t.onStop).not.toHaveBeenCalled();
  });

  it('waits for Retry-After after a 429 and keeps the watch time', async () => {
    const t = setup();
    t.heartbeat.playingNow();
    await flush();
    t.fetchMock.mockImplementationOnce(async () =>
      json(
        { code: 'rate_limited', message: 'Slow down' },
        { status: 429, headers: { 'Retry-After': '25' } },
      ),
    );
    await t.play(10);
    await flush();
    expect(t.bodies()).toHaveLength(2);

    // Nothing for 25 seconds, events included.
    t.heartbeat.seeked();
    await t.play(20);
    await flush();
    expect(t.bodies()).toHaveLength(2);
    await t.play(5);
    await flush();
    expect(t.bodies()).toHaveLength(3);
    const next = t.bodies()[2];
    expect(next?.event).toBe('heartbeat');
    // The ~10 s the refused heartbeat carried plus the 25 s since (less the samples a seek drops).
    expect(next?.watchedSeconds).toBeGreaterThan(33.5);
    expect(next?.watchedSeconds).toBeLessThanOrEqual(35);
    t.heartbeat.destroy();
  });

  it('ignores odd answers and network errors and keeps its beat', async () => {
    const t = setup();
    t.fetchMock.mockImplementation(async () => new Response('not json'));
    t.heartbeat.playingNow();
    await flush();
    t.fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await t.play(10);
    await flush();
    await t.play(10);
    await flush();
    expect(t.fetchMock).toHaveBeenCalledTimes(3);
    t.heartbeat.destroy();
  });
});

describe('clientSignals', () => {
  it('reads automation, headless and visibility without side effects', () => {
    const win = {
      navigator: { webdriver: true, userAgent: 'Mozilla/5.0 HeadlessChrome/120' },
      outerWidth: 1600,
      innerWidth: 1000,
      outerHeight: 900,
      innerHeight: 800,
      self: null as unknown,
      top: null as unknown,
    };
    win.self = win;
    win.top = win;
    const doc = { visibilityState: 'visible' } as Document;
    expect(clientSignals(false, win as unknown as Window, doc)).toEqual({
      webdriver: true,
      headless: true,
      devtools: true,
      encryptedMedia: false,
      visibility: 'visible',
    });
    // In an iframe the outer window belongs to the embedding page: no devtools guess.
    win.top = {};
    expect(clientSignals(null, win as unknown as Window, doc).devtools).toBe(false);
  });
});
