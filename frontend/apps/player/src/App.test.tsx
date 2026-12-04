import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { wrap } from '@vaultstream/player-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';

const live = vi.hoisted(() => ({ range: { start: 0, end: 0 } }));

vi.mock('./engine', () => ({
  createEngine: vi.fn(async () => ({
    qualities: () => [1080, 720],
    current: () => 720,
    isAuto: () => true,
    setQuality: vi.fn(),
    stats: () => ({ height: 720, bitrate: 2_000_000, droppedFrames: 0 }),
    seekRange: () => live.range,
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

// ----------------------------------------------------------------------------- live streams

const liveSession = {
  ...session,
  video: { id: 'stream1', title: 'Office hours', duration: null, width: null, height: null },
  sources: {
    ...session.sources,
    dash: null,
    hls: 'http://api/v1/playback/media/tok/hls/master.m3u8',
  },
  captions: [],
  chapters: [],
  isLive: true,
  dvrWindow: 1800,
  live: {
    streamId: 'stream1',
    status: 'live',
    startedAt: '2026-12-04T10:00:00Z',
    latencyMode: 'normal',
    segmentSeconds: 4,
    dvr: { enabled: true, window: 1800 },
  },
  chat: null as Record<string, unknown> | null,
};

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close() {
    this.readyState = 3;
  }
  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

async function renderLive(body: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );
  const utils = render(<App search={`?otp=${otp}&playbackInfo=${info}`} />);
  await waitFor(() => expect(utils.container.querySelector('video')).not.toBeNull());
  await act(() => new Promise((r) => setTimeout(r, 10)));
  return utils;
}

describe('live streams', () => {
  beforeEach(() => {
    live.range = { start: 0, end: 0 };
    FakeSocket.all = [];
  });

  it('shows LIVE, a DVR scrubber and Go to live instead of a duration', async () => {
    await renderLive(liveSession);
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByText(/\/ 0:00/)).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Seek in the live stream' })).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Seek' })).not.toBeInTheDocument();

    // The edge moves on: the viewer at 0 is now a minute behind.
    live.range = { start: 0, end: 60 };
    const goLive = await screen.findByRole('button', { name: /Go to live/ });
    expect(screen.getByRole('slider', { name: 'Seek in the live stream' })).toHaveAttribute(
      'aria-valuetext',
      '1 minute behind live',
    );
    fireEvent.click(goLive);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it('hides the scrubber when DVR is off', async () => {
    await renderLive({ ...liveSession, dvrWindow: 0 });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: /Seek/ })).not.toBeInTheDocument();
  });

  it('chats, and says when the stream has ended', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    await renderLive({
      ...liveSession,
      chat: {
        mode: 'anonymous',
        url: 'ws://api/ws/live/stream1/chat?token=abc',
        token: 'abc',
        canSend: true,
        needsName: true,
        name: null,
        slowMode: 0,
        maxLength: 300,
      },
    });
    const toggle = await screen.findByRole('button', { name: 'Show chat' });
    const socket = FakeSocket.all[0]!;
    expect(socket.url).toBe('ws://api/ws/live/stream1/chat?token=abc');
    socket.readyState = 1;
    act(() => {
      socket.onopen?.(new Event('open'));
      socket.receive({
        type: 'hello',
        role: 'viewer',
        stream: { id: 'stream1', title: 'Office hours', status: 'live' },
        chat: { mode: 'anonymous', slowMode: 0, maxLength: 300 },
        me: { id: 'me', name: null, canSend: true, needsName: true, muted: false },
        history: [
          {
            id: 1,
            author: { id: 'h', name: 'Ada', role: 'moderator' },
            text: '<script>x</script> hi',
            createdAt: '2026-12-04T10:00:00Z',
          },
        ],
        polls: [],
      });
    });
    fireEvent.click(toggle);
    const panel = await screen.findByRole('complementary', { name: 'Live chat' });
    expect(panel).toHaveTextContent('<script>x</script> hi');
    expect(panel.querySelector('script')).toBeNull();
    expect(panel).toHaveTextContent('Host');

    fireEvent.change(screen.getByLabelText(/Pick a display name/), { target: { value: 'Grace' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(socket.sent).toContainEqual({ type: 'set_name', name: 'Grace' });
    act(() => socket.receive({ type: 'me', name: 'Grace' }));
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(socket.sent).toContainEqual({ type: 'send', text: 'Hello all' });

    act(() => socket.receive({ type: 'stream_status', status: 'ended' }));
    expect(await screen.findByText('This stream has ended')).toBeInTheDocument();
  });

  it('explains a stream that has not started', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ code: 'stream_scheduled', message: 'This stream starts at 6 PM.' }),
            { status: 409 },
          ),
        ),
    );
    render(<App search={`?otp=${otp}&playbackInfo=${info}`} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This stream hasn’t started yet');
    expect(alert).toHaveTextContent('This stream starts at 6 PM.');
  });
});
