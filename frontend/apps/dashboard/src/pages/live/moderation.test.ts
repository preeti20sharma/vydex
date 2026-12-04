import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '../../lib/queries';
import {
  applyLiveEvent,
  applySocketPoll,
  liveKeys,
  type Poll,
  type StreamHealth,
} from '../../lib/live';
import { backoff, MAX_MESSAGES, ModerationClient } from './moderation';
import { health, liveStream, poll, STREAM_ID } from './testing';

class FakeSocket {
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function client(onPoll = vi.fn(), onPollRemoved = vi.fn()) {
  FakeSocket.instances = [];
  const c = new ModerationClient({
    url: 'ws://test/ws/live/x/moderate/',
    socket: FakeSocket as unknown as typeof WebSocket,
    onPoll,
    onPollRemoved,
  });
  c.connect();
  return c;
}

const message = (id: number) => ({
  type: 'message',
  message: {
    id,
    author: { id: 'a'.repeat(16), name: 'Sam', role: 'viewer' },
    text: `m${id}`,
    createdAt: '2026-12-04T10:00:00Z',
  },
});

afterEach(() => {
  vi.useRealTimers();
  queryClient.clear();
});

describe('ModerationClient', () => {
  it('reconnects with backoff, but not after the server refused', () => {
    vi.useFakeTimers();
    const c = client();
    const first = FakeSocket.instances[0]!;
    first.open();
    expect(c.getState().status).toBe('open');

    first.drop(1006);
    expect(c.getState().status).toBe('reconnecting');
    vi.advanceTimersByTime(999);
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(2);

    // A second failure in a row waits longer.
    FakeSocket.instances[1]!.drop(1006);
    vi.advanceTimersByTime(1999);
    expect(FakeSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(3);

    FakeSocket.instances[2]!.drop(4403);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(3);
    expect(c.getState()).toMatchObject({ status: 'closed' });
    expect(c.getState().closeReason).toMatch(/Manage live/);
    expect(backoff(10)).toBe(30_000);
  });

  it('keeps the newest messages, applies deletes and settings, and relays polls', () => {
    const onPoll = vi.fn();
    const onPollRemoved = vi.fn();
    const c = client(onPoll, onPollRemoved);
    FakeSocket.instances[0]!.open();
    c.receive(
      JSON.stringify({
        type: 'hello',
        chat: { mode: 'anonymous', slowMode: 10 },
        stream: { status: 'live' },
        history: [],
        mutes: [],
        polls: [{ id: 4 }],
        viewers: 3,
      }),
    );
    expect(onPoll).toHaveBeenCalledWith({ id: 4 });
    expect(c.getState()).toMatchObject({ slowMode: 10, viewers: 3, streamStatus: 'live' });

    for (let i = 1; i <= MAX_MESSAGES + 5; i++) c.receive(JSON.stringify(message(i)));
    c.receive(JSON.stringify(message(MAX_MESSAGES + 5))); // duplicates are ignored
    expect(c.getState().messages).toHaveLength(MAX_MESSAGES);
    expect(c.getState().messages[0]!.id).toBe(6);

    c.receive(JSON.stringify({ type: 'message_deleted', id: 6 }));
    expect(c.getState().messages[0]!.id).toBe(7);
    c.receive(JSON.stringify({ type: 'chat_settings', mode: 'off', slowMode: 0 }));
    expect(c.getState()).toMatchObject({ mode: 'off', slowMode: 0 });
    c.receive(JSON.stringify({ type: 'poll_removed', id: 4 }));
    expect(onPollRemoved).toHaveBeenCalledWith(4);
    c.receive('not json');

    expect(c.mute('a'.repeat(16), null)).toBe(true);
    expect(FakeSocket.instances[0]!.sent.at(-1)).toEqual({
      type: 'mute',
      authorId: 'a'.repeat(16),
    });
    c.destroy();
    expect(c.send('late')).toBe(false);
  });
});

describe('live cache updates', () => {
  it('appends live.health samples and patches live.status', () => {
    queryClient.setQueryData(liveKeys.health(STREAM_ID), health());
    queryClient.setQueryData(liveKeys.detail(STREAM_ID), liveStream({ status: 'idle' }));
    const sample = { ...health().samples[0]!, at: '2026-12-04T10:05:00Z', bitrate_kbps: 9000 };
    applyLiveEvent(queryClient, {
      type: 'live.health',
      streamId: STREAM_ID,
      sample,
      viewers: 40,
      peakViewers: 41,
    });
    const after = queryClient.getQueryData<StreamHealth>(liveKeys.health(STREAM_ID))!;
    expect(after.samples.at(-1)!.bitrate_kbps).toBe(9000);
    expect(after).toMatchObject({ viewers: 40, peak_viewers: 41 });

    applyLiveEvent(queryClient, { type: 'live.status', streamId: STREAM_ID, status: 'live' });
    expect(queryClient.getQueryData<{ status: string }>(liveKeys.detail(STREAM_ID))!.status).toBe(
      'live',
    );
  });

  it('merges socket poll results into the cached polls', () => {
    queryClient.setQueryData<Poll[]>(liveKeys.polls(STREAM_ID), [poll(1, { status: 'open' })]);
    applySocketPoll(queryClient, STREAM_ID, {
      id: 1,
      kind: 'poll',
      question: 'Which topic next?',
      options: ['Encoders', 'Chat'],
      status: 'open',
      revealed: false,
      results: { counts: [2, 5], total: 7 },
      totalVotes: 7,
      correctOption: null,
      openedAt: '2026-12-04T10:00:00Z',
      closedAt: null,
    });
    expect(queryClient.getQueryData<Poll[]>(liveKeys.polls(STREAM_ID))![0]!.results).toEqual({
      counts: [2, 5],
      total: 7,
    });
  });
});
