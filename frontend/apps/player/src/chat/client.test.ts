import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionChat } from '../api';
import { backoffMs, ChatClient, PING_MS, type SocketLike } from './client';

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closedWith: number | null = null;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(code = 1000) {
    this.closedWith = code;
  }

  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code } as CloseEvent);
  }
}

const CHAT: SessionChat = {
  mode: 'anonymous',
  url: 'wss://api.example/ws/live/abc/chat?token=t0k',
  token: 't0k',
  canSend: true,
  needsName: true,
  name: null,
  slowMode: 0,
  maxLength: 300,
};

function hello(overrides: Record<string, unknown> = {}, me: Record<string, unknown> = {}) {
  return {
    type: 'hello',
    role: 'viewer',
    stream: { id: 'abc', title: 'Office hours', status: 'live' },
    chat: { mode: 'anonymous', slowMode: 0, maxLength: 300 },
    me: {
      id: 'a1b2c3d4e5f60718',
      name: 'Ada',
      canSend: true,
      reason: null,
      needsName: false,
      muted: false,
      mutedUntil: null,
      ...me,
    },
    history: [
      {
        id: 1,
        author: { id: 'host', name: 'Host', role: 'moderator' },
        text: 'Welcome!',
        createdAt: '2026-12-04T10:00:00Z',
      },
    ],
    polls: [],
    ...overrides,
  };
}

function message(id: number, authorId: string, text = 'hi') {
  return {
    type: 'message',
    message: {
      id,
      author: { id: authorId, name: 'Someone', role: 'viewer' },
      text,
      createdAt: '2026-12-04T10:01:00Z',
    },
  };
}

function setup(chat: Partial<SessionChat> = {}) {
  const client = new ChatClient({
    chat: { ...CHAT, ...chat },
    createSocket: (url) => new FakeSocket(url),
  });
  client.connect();
  const socket = () => FakeSocket.all[FakeSocket.all.length - 1]!;
  socket().open();
  return { client, socket };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ChatClient', () => {
  it('connects with the token and loads history, me and settings from hello', () => {
    const { client, socket } = setup();
    expect(socket().url).toBe(CHAT.url);
    expect(client.getState().status).toBe('connecting');
    socket().receive(hello());
    const state = client.getState();
    expect(state.status).toBe('open');
    expect(state.me).toMatchObject({ name: 'Ada', canSend: true, needsName: false });
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]!.author.role).toBe('moderator');
    expect(state.streamStatus).toBe('live');
  });

  it('adds the token when the URL lacks it', () => {
    new ChatClient({
      chat: { ...CHAT, url: 'wss://api.example/ws/live/abc/chat' },
      createSocket: (url) => new FakeSocket(url),
    }).connect();
    expect(FakeSocket.all[0]!.url).toBe('wss://api.example/ws/live/abc/chat?token=t0k');
  });

  it('handles messages, deletions, clears, settings, status and mutes', () => {
    const { client, socket } = setup();
    socket().receive(hello());
    socket().receive(message(2, 'x'));
    socket().receive(message(2, 'x')); // duplicate
    socket().receive(message(3, 'y', '<b>not html</b>'));
    expect(client.getState().messages.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(client.getState().messages[2]!.text).toBe('<b>not html</b>');

    socket().receive({ type: 'message_deleted', id: 2 });
    expect(client.getState().messages.map((m) => m.id)).toEqual([1, 3]);
    socket().receive({ type: 'chat_cleared' });
    expect(client.getState().messages).toEqual([]);

    socket().receive({ type: 'chat_settings', mode: 'anonymous', slowMode: 15 });
    expect(client.getState().slowMode).toBe(15);
    socket().receive({ type: 'stream_status', status: 'ended' });
    expect(client.getState().streamStatus).toBe('ended');

    socket().receive({ type: 'muted', until: null });
    expect(client.getState().me?.muted).toBe(true);
    expect(client.send('hello?')).toBe(false);
    expect(client.getState().error?.code).toBe('muted');
    socket().receive({ type: 'unmuted' });
    expect(client.getState().me?.muted).toBe(false);
  });

  it('sets a name first when the chat asks for one', () => {
    const { client, socket } = setup();
    socket().receive(hello({}, { name: null, needsName: true }));
    expect(client.send('hi')).toBe(false);
    expect(client.getState().error?.code).toBe('name_required');
    expect(client.setName('A')).toBe(false);
    expect(client.getState().error?.message).toMatch(/2 to 30/);
    expect(client.setName(' Grace ')).toBe(true);
    expect(socket().sent).toContainEqual({ type: 'set_name', name: 'Grace' });
    socket().receive({ type: 'me', name: 'Grace' });
    expect(client.getState().me).toMatchObject({ name: 'Grace', needsName: false });
  });

  it('counts down slow mode after my own message is sent', () => {
    const { client, socket } = setup();
    socket().receive(hello({ chat: { mode: 'anonymous', slowMode: 10, maxLength: 300 } }));
    expect(client.send('first')).toBe(true);
    expect(socket().sent).toContainEqual({ type: 'send', text: 'first' });
    socket().receive(message(5, 'a1b2c3d4e5f60718', 'first'));
    expect(client.getState().cooldown).toBe(10);
    expect(client.send('second')).toBe(false);
    expect(client.getState().error?.code).toBe('slow_mode');

    vi.advanceTimersByTime(4000);
    expect(client.getState().cooldown).toBe(6);
    vi.advanceTimersByTime(6000);
    expect(client.getState().cooldown).toBe(0);
    expect(client.send('second')).toBe(true);
  });

  it('starts the countdown from the server’s retryAfter and shows errors inline', () => {
    const { client, socket } = setup();
    socket().receive(hello());
    socket().receive({
      type: 'error',
      code: 'slow_mode',
      message: 'Slow mode is on: one message every 30 seconds.',
      retryAfter: 30,
    });
    expect(client.getState().cooldown).toBe(30);
    expect(client.getState().error?.message).toBeTruthy();
    socket().receive({ type: 'error', code: 'too_long', message: '' });
    expect(client.getState().error?.message).toBe('Messages can be up to 300 characters.');
    expect(client.send('x'.repeat(301))).toBe(false);
  });

  it('votes once and marks the vote when the server confirms', () => {
    const { client, socket } = setup();
    const poll = {
      id: 7,
      kind: 'poll',
      question: 'Tabs or spaces?',
      options: ['Tabs', 'Spaces'],
      status: 'open',
      revealed: false,
      results: { counts: [1, 2], total: 3 },
      totalVotes: 3,
      correctOption: null,
      openedAt: '2026-12-04T10:00:00Z',
      closedAt: null,
      myVote: null,
    };
    socket().receive(hello({ polls: [poll] }));
    expect(client.vote(7, 1)).toBe(true);
    expect(client.vote(7, 0)).toBe(false); // already on its way
    expect(socket().sent).toContainEqual({ type: 'vote', pollId: 7, option: 1 });
    socket().receive({ type: 'vote_ok', pollId: 7, option: 1 });
    expect(client.getState().polls[0]!.myVote).toBe(1);
    // Updates keep my vote even though broadcasts don't carry it.
    socket().receive({ type: 'poll', poll: { ...poll, myVote: undefined, status: 'closed' } });
    expect(client.getState().polls[0]).toMatchObject({ status: 'closed', myVote: 1 });
    socket().receive({ type: 'poll_removed', id: 7 });
    expect(client.getState().polls).toEqual([]);
  });

  it('pings while open and reconnects with backoff', () => {
    const { client, socket } = setup();
    socket().receive(hello());
    vi.advanceTimersByTime(PING_MS);
    expect(socket().sent).toContainEqual({ type: 'ping' });

    socket().drop(1006);
    expect(client.getState().status).toBe('reconnecting');
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);

    socket().drop(1006); // second failure in a row: 2 s
    vi.advanceTimersByTime(1999);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(3);

    socket().open();
    socket().receive(hello()); // a good hello resets the backoff
    expect(client.getState().status).toBe('open');
    socket().drop(1011);
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(4);
    expect(backoffMs(1)).toBe(1000);
    expect(backoffMs(3)).toBe(4000);
    expect(backoffMs(10)).toBe(30_000);
  });

  it.each([
    [4401, /session has expired/],
    [4403, /turned off/],
    [4404, /no longer available/],
  ])('does not reconnect after close code %i', (code, reason) => {
    const { client, socket } = setup();
    socket().drop(code);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(client.getState().status).toBe('closed');
    expect(client.getState().closedReason).toMatch(reason);
  });

  it('stops everything on destroy', () => {
    const { client, socket } = setup();
    const listener = vi.fn();
    client.subscribe(listener);
    client.destroy();
    expect(socket().closedWith).toBe(1000);
    socket().drop(1006);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();
  });
});
