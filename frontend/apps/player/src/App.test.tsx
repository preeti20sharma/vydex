import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { wrap } from '@vaultstream/player-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';

vi.mock('./engine', () => ({
  createEngine: vi.fn(async () => ({
    qualities: () => [1080, 720],
    current: () => 720,
    isAuto: () => true,
    setQuality: vi.fn(),
    stats: () => ({ height: 720, bitrate: 2_000_000, droppedFrames: 0 }),
    destroy: vi.fn(async () => undefined),
  })),
  encryptedMediaAvailable: vi.fn(async () => true),
}));

const otp = 'o'.repeat(32);
const info = 'eyJ2aWRlb0lkIjoiYWJjIn0.sig';

const session = {
  sessionToken: 'tok',
  expiresAt: '2030-01-01T00:00:00Z',
  video: { id: 'abc', title: 'Lesson one', duration: 120, width: 1280, height: 720 },
  sources: {
    mode: 'proxy',
    dash: 'http://api/v1/playback/media/tok/dash/manifest.mpd',
    hls: null,
    cdnBase: null,
    cdnQuery: null,
    thumbnails: null,
  },
  license: { clearkey: 'http://api/license/v1/clearkey', keyBase: 'http://api/license/v1/keys/' },
  poster: null,
  captions: [{ id: 1, language: 'en', label: 'English', default: true, url: 'http://api/c/1.vtt' }],
  chapters: [{ start: 0, title: 'Intro' }],
  watermark: [
    {
      type: 'static',
      text: 'ana@example.com',
      color: '#FFFFFF',
      opacity: 0.5,
      size: 16,
      x: 0.1,
      y: 0.1,
    },
  ],
  theme: { primaryColor: '#FF0000', skipButtons: false },
  encryption: 'Encrypted',
};

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('player app', () => {
  it('explains a bad embed code', () => {
    render(<App search="?otp=bad" />);
    expect(screen.getByRole('alert')).toHaveTextContent('invalid OTP');
  });

  it('shows the server refusal from the session call', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'country_not_allowed',
            message: "This video isn't available in your country.",
          }),
          { status: 403 },
        ),
      ),
    );
    render(<App search={`?otp=${otp}&playbackInfo=${info}`} />);
    expect(await screen.findByRole('alert')).toHaveTextContent("isn't available in your country");
    expect(screen.getByRole('alert')).toHaveTextContent('country_not_allowed');
  });

  it('plays a session with its theme, captions and watermark', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('.vtt')
          ? new Response('WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nWelcome in\n')
          : new Response(JSON.stringify(session)),
      ),
    );
    const { container } = render(<App search={`?otp=${otp}&playbackInfo=${info}`} />);
    const video = await waitFor(() => {
      const el = container.querySelector('video');
      expect(el).not.toBeNull();
      return el as HTMLVideoElement;
    });
    expect(video).toHaveAttribute('aria-label', 'Lesson one');
    expect(await screen.findByText('Welcome in')).toBeInTheDocument();
    // skipButtons: false in the profile
    expect(screen.queryByLabelText(/Back 10 seconds/)).not.toBeInTheDocument();
    expect(
      (container.firstElementChild as HTMLElement).style.getPropertyValue('--vs-primary'),
    ).toBe('#FF0000');
    // The watermark overlay sits in the player, not in React's tree.
    expect(container.firstElementChild?.lastElementChild?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Turn captions off' }));
    expect(screen.queryByText('Welcome in')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('menu', { name: 'Settings' })).toHaveTextContent('Encrypted');
    fireEvent.click(screen.getByRole('menuitem', { name: /Quality/ }));
    expect(screen.getByRole('menuitemradio', { name: '1080p' })).toBeInTheDocument();
  });

  it('sends heartbeats and stops when the viewer is blocked', async () => {
    const heartbeats: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/v1/playback/heartbeat')) {
          heartbeats.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              interval: 10,
              stop: { code: 'blocked', message: 'Playback was blocked by the video owner.' },
            }),
          );
        }
        if (url.endsWith('.vtt')) return new Response('WEBVTT\n');
        return new Response(JSON.stringify(session));
      }),
    );
    const { container } = render(<App search={`?otp=${otp}&playbackInfo=${info}`} />);
    const video = await waitFor(() => {
      const el = container.querySelector('video');
      expect(el).not.toBeNull();
      return el as HTMLVideoElement;
    });
    // Let the engine finish loading (its effects run after the session answer).
    await act(() => new Promise((r) => setTimeout(r, 10)));
    act(() => {
      video.dispatchEvent(new Event('playing'));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Playback was blocked by the video owner.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('blocked');
    expect(heartbeats).toHaveLength(1);
    expect(heartbeats[0]).toMatchObject({
      sessionToken: 'tok',
      event: 'start',
      rendition: { height: 720, bitrate: 2_000_000 },
      signals: { encryptedMedia: true },
    });
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('sends no heartbeats in demo mode', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<App search="?demo=1" />);
    await screen.findByText('Preview');
    act(() => {
      container.querySelector('video')?.dispatchEvent(new Event('playing'));
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Play/ })[0] as HTMLElement);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('demo mode applies theme and watermark previews from the dashboard', async () => {
    const parent = { postMessage: vi.fn() } as unknown as Window;
    vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
    render(<App search="?demo=1" />);
    expect(screen.getByText('Preview')).toBeInTheDocument();
    expect(screen.getByLabelText('Back 10 seconds')).toBeInTheDocument();
    await waitFor(() =>
      expect(parent.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ payload: expect.objectContaining({ type: 'ready' }) }),
        '*',
      ),
    );
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'preview', theme: { skipButtons: false, skipSeconds: 15 } }),
          origin: 'http://localhost:5173',
          source: parent,
        }),
      );
    });
    expect(screen.queryByLabelText('Back 10 seconds')).not.toBeInTheDocument();
    // Ignored from anyone but the embedding page.
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'preview', theme: { skipButtons: true } }),
          origin: 'https://evil.example',
          source: window,
        }),
      );
    });
    expect(screen.queryByLabelText('Back 15 seconds')).not.toBeInTheDocument();
  });

  it('answers player.js commands from the embedding page', async () => {
    const parent = { postMessage: vi.fn() } as unknown as Window;
    vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
    render(<App search="?demo=1" />);
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'seek', time: 30 }),
          origin: 'http://localhost:5173',
          source: parent,
        }),
      );
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'getState', requestId: 'r1' }),
          origin: 'http://localhost:5173',
          source: parent,
        }),
      );
    });
    expect(parent.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          type: 'state',
          requestId: 'r1',
          currentTime: 30,
          duration: 150,
        }),
      }),
      '*',
    );
  });
});
