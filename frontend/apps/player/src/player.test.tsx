import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';
import type * as EngineModule from './engine';
import { prefersNativeHls } from './engine';
import { formatTime } from './format';
import { isTampered, placeLayer } from './placement';
import { signUrl, type Session, type WatermarkLayer } from './session';

const attach = vi.hoisted(() => vi.fn());
vi.mock('./engine', async (original) => ({
  ...(await original<typeof EngineModule>()),
  attach,
}));

const SEARCH = `?otp=${'a'.repeat(32)}&playbackInfo=abc.sig`;
const LAYER: WatermarkLayer = {
  type: 'moving',
  text: 'ada@example.com',
  color: '#FFFFFF',
  opacity: 0.6,
  size: 16,
  interval: 5000,
  skip: 1000,
};

const session = (changes: Partial<Session> = {}): Session => ({
  sessionToken: 't'.repeat(43),
  expiresAt: '2030-01-01T00:00:00Z',
  video: { id: 'v1', title: 'Lesson one', duration: 65 },
  sources: { mode: 'proxy', dash: 'https://api/d.mpd', hls: null, cdnBase: null, cdnQuery: null },
  license: { clearkey: 'https://license/v1/clearkey' },
  poster: null,
  captions: [],
  chapters: [],
  watermark: [],
  theme: {
    primaryColor: '#14B8A6',
    skipSeconds: 10,
    speedControl: true,
    speeds: [1, 2],
    captionsControl: true,
    volumeControl: true,
    qualityControl: true,
    chapters: true,
    fullscreen: true,
    keyboardShortcuts: true,
  },
  ...changes,
});

const respond = (body: unknown, status = 201) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

beforeEach(() => {
  attach.mockReset();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('player', () => {
  it('starts a session and shows the controls', async () => {
    const setQuality = vi.fn();
    attach.mockResolvedValue({
      qualities: [{ height: 720 }, { height: 360 }],
      setQuality,
      destroy: vi.fn(),
    });
    respond(session());
    render(<App search={SEARCH} />);
    expect(await screen.findByRole('button', { name: 'Play video' })).toBeInTheDocument();
    expect(screen.getByText('0:00 / 1:05')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quality'), { target: { value: '360' } });
    expect(setQuality).toHaveBeenCalledWith(360);
  });

  it('marks chapters and jumps to the chosen one', async () => {
    attach.mockResolvedValue({ qualities: [], setQuality: vi.fn(), destroy: vi.fn() });
    respond(
      session({
        chapters: [
          { start: 0, title: 'Intro' },
          { start: 13, title: 'Demo' },
        ],
      }),
    );
    const { container } = render(<App search={SEARCH} />);
    const list = await screen.findByLabelText('Chapters');
    expect(list).toHaveDisplayValue('0:00 Intro');
    // The first chapter starts at the edge, so only the second gets a mark (13 of 65 seconds).
    expect(screen.getByTestId('chapter-mark')).toHaveStyle({ left: '20%' });
    fireEvent.change(list, { target: { value: '13' } });
    expect(container.querySelector('video')?.currentTime).toBe(13);
  });

  it('shows why the API refused to play', async () => {
    respond({ code: 'otp_reused', message: 'This video link was opened somewhere else.' }, 403);
    render(<App search={SEARCH} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('opened somewhere else');
    expect(attach).not.toHaveBeenCalled();
  });

  it('never uses native controls over a watermark', async () => {
    attach.mockResolvedValue({ qualities: [], setQuality: vi.fn(), destroy: vi.fn() });
    respond(session({ watermark: [LAYER] }));
    const { container } = render(<App search={`${SEARCH}&controls=native`} />);
    await screen.findByRole('button', { name: 'Play video' });
    expect(container.querySelector('video')).not.toHaveAttribute('controls');
  });

  it('stops when the watermark is hidden', async () => {
    attach.mockResolvedValue({ qualities: [], setQuality: vi.fn(), destroy: vi.fn() });
    respond(session({ watermark: [LAYER] }));
    render(<App search={SEARCH} />);
    (await screen.findByTestId('watermark')).style.display = 'none';
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Playback stopped'));
  });
});

describe('helpers', () => {
  it('formats time', () => {
    expect([formatTime(5), formatTime(65), formatTime(3661), formatTime(NaN)]).toEqual([
      '0:05',
      '1:05',
      '1:01:01',
      '0:00',
    ]);
  });

  it('signs CDN URLs only', () => {
    const cdn = { ...session().sources, cdnBase: 'https://cdn/p/', cdnQuery: 'Signature=s' };
    expect(signUrl('https://cdn/p/a.m4s', cdn)).toBe('https://cdn/p/a.m4s?Signature=s');
    expect(signUrl('https://license/v1/clearkey', cdn)).toBe('https://license/v1/clearkey');
  });

  it('uses native HLS on Apple browsers only', () => {
    const video = { canPlayType: () => 'maybe' } as unknown as HTMLVideoElement;
    expect(prefersNativeHls(video, 'Apple Computer, Inc.')).toBe(true);
    expect(prefersNativeHls(video, 'Google Inc.')).toBe(false);
  });

  it('moves the watermark each interval and hides it during the skip', () => {
    const first = placeLayer(LAYER, 0, 100);
    expect(placeLayer(LAYER, 0, 4000)).toEqual(first);
    expect(placeLayer(LAYER, 0, 5500)).toBeNull();
    expect(placeLayer(LAYER, 0, 6100)).not.toEqual(first);
    expect(isTampered(document.createElement('canvas'))).toBe(true);
  });
});
