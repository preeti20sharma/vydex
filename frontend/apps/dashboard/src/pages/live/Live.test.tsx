import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';
import {
  broadcast,
  created,
  health,
  liveAccess,
  liveStream,
  poll,
  STREAM_ID,
  STREAM_KEY,
} from './testing';
// The routes load these pages lazily; load them up front so tests aren't racing the import.
import './LivePage';
import './StreamDetailPage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const STREAM = `/api/app/live/streams/${STREAM_ID}/`;

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
  'GET /api/app/live/access/': { body: liveAccess() },
  'GET /api/app/player-profiles/': { body: [] },
  'GET /api/app/watermark-templates/': { body: [] },
};

function detail(overrides: Parameters<typeof liveStream>[0] = {}) {
  return {
    ...BASE,
    [`GET ${STREAM}`]: { body: liveStream(overrides) },
    [`GET ${STREAM}health/`]: { body: health({ status: overrides.status ?? 'idle' }) },
    [`GET ${STREAM}sessions/`]: { body: [broadcast(1)] },
  };
}

describe('Live: gating', () => {
  it('shows an upgrade card when the plan has no live streaming (402)', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/live/access/': {
        status: 402,
        body: { code: 'live_unavailable', message: 'Live streaming is not in your plan.' },
      },
    });
    renderApp('/live');
    const card = await screen.findByRole('region', { name: 'Upgrade to go live' });
    expect(within(card).getByRole('link', { name: 'See live plans' })).toHaveAttribute(
      'href',
      '/billing',
    );
    expect(screen.queryByRole('tab', { name: 'Active' })).not.toBeInTheDocument();
  });

  it('names the plan to upgrade to when access is not allowed', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/live/access/': {
        body: liveAccess({
          allowed: false,
          plan_id: null,
          plan_name: null,
          required_plan: { id: 'live-starter', name: 'Live Starter' },
        }),
      },
    });
    renderApp('/live');
    expect(await screen.findByRole('link', { name: 'Upgrade to Live Starter' })).toBeVisible();
  });

  it('disables features the plan lacks, with an upgrade hint', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'GET /api/app/live/access/': {
        body: liveAccess({
          features: { latency: false, dvr: true, recording: true, chat: true, polls: false },
        }),
      },
      'GET /api/app/live/streams/': { body: [] },
    });
    renderApp('/live');
    await user.click((await screen.findAllByRole('button', { name: 'Create stream' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Create a live stream' });
    expect(within(dialog).getByRole('radio', { name: 'Low (3–6 s)' })).toBeDisabled();
    expect(within(dialog).getByText(/Low latency needs a higher live plan/)).toBeVisible();
  });
});

describe('Live: streams', () => {
  it('lists streams per tab and labels the sample stream', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/live/streams/': (call) => ({
        body:
          call.query.tab === 'active'
            ? [liveStream({ title: 'Office hours (sample)', is_sample: true, status: 'live' })]
            : [],
      }),
    });
    renderApp('/live');
    const table = await screen.findByRole('table', { name: 'Active streams' });
    const row = (await within(table).findByText('Office hours (sample)')).closest('tr')!;
    expect(within(row).getByText('Sample')).toBeInTheDocument();
    expect(within(row).getByText('Live')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Scheduled' }));
    expect(await screen.findByText('Nothing scheduled')).toBeVisible();
    expect(
      calls.filter((c) => c.path === '/api/app/live/streams/').map((c) => c.query.tab),
    ).toEqual(['active', 'scheduled']);
  });

  it('shows an error with a retry when the list fails', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/live/streams/': { status: 500, body: { code: 'error', message: 'Boom' } },
    });
    renderApp('/live');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('creates a stream and shows the key only once', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/live/streams/': { body: [] },
      'POST /api/app/live/streams/': { status: 201, body: created() },
    });
    renderApp('/live');
    await user.click((await screen.findAllByRole('button', { name: 'Create stream' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Create a live stream' });

    // Titles need 4 characters.
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Ab');
    await user.click(within(dialog).getByRole('button', { name: 'Create stream' }));
    expect(await within(dialog).findByText('Use at least 4 characters.')).toBeVisible();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.clear(within(dialog).getByRole('textbox', { name: 'Title' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Town hall');
    await user.click(within(dialog).getByRole('radio', { name: 'Authenticated' }));
    await user.click(within(dialog).getByRole('switch', { name: 'Record to VOD' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create stream' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        title: 'Town hall',
        chat_mode: 'authenticated',
        dvr_enabled: true,
        dvr_window: 1800,
        record: false,
        latency_mode: 'normal',
      }),
    );
    const done = await screen.findByRole('dialog', { name: 'Stream created' });
    expect(within(done).getByText(STREAM_KEY)).toBeVisible();
    expect(within(done).getByText('rtmp://localhost:1935/live')).toBeVisible();
    expect(within(done).getByText(/^srt:\/\//)).toBeVisible();
    expect(within(done).getByText(/not shown again/)).toBeVisible();

    await user.click(within(done).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText(STREAM_KEY)).not.toBeInTheDocument();
  });

  it('schedules a stream for a future time', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/live/streams/': { body: [] },
      'POST /api/app/live/streams/': {
        status: 201,
        body: created(liveStream({ status: 'scheduled' })),
      },
    });
    renderApp('/live');
    await user.click((await screen.findAllByRole('button', { name: 'Create stream' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Create a live stream' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Launch day');
    await user.click(within(dialog).getByRole('switch', { name: 'Schedule stream' }));
    await user.click(within(dialog).getByRole('button', { name: 'Schedule stream' }));
    await waitFor(() => {
      const body = calls.find((c) => c.method === 'POST')?.body as { scheduled_at?: string };
      expect(new Date(body.scheduled_at!).getTime()).toBeGreaterThan(Date.now());
    });
  });
});

describe('Live: stream detail', () => {
  it('rotates the key after confirming and shows the new key once', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...detail(),
      [`POST ${STREAM}rotate-key/`]: {
        body: { stream_key: STREAM_KEY, ingest: created().ingest },
      },
    });
    renderApp(`/live/${STREAM_ID}`);
    expect(await screen.findByText(`${STREAM_ID}?key=lsk_****abcd`)).toBeVisible();
    expect(screen.queryByText(STREAM_KEY)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rotate key' }));
    const confirm = await screen.findByRole('dialog', { name: 'Rotate the stream key?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Rotate key' }));

    const shown = await screen.findByRole('dialog', { name: 'New stream key' });
    expect(within(shown).getByText(STREAM_KEY)).toBeVisible();
    expect(calls.filter((c) => c.path === `${STREAM}rotate-key/`)).toHaveLength(1);
    await user.click(within(shown).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(STREAM_KEY)).not.toBeInTheDocument());
  });

  it('previews a sample stream in demo mode and says why, without asking for an OTP', async () => {
    const { calls } = mockServer(
      detail({ status: 'live', is_sample: true, title: 'Office hours (sample)' }),
    );
    renderApp(`/live/${STREAM_ID}`);
    const frame = await screen.findByTitle('Demo preview of Office hours (sample)');
    expect(frame.getAttribute('src')).toContain('demo=1');
    expect(screen.getByText(/no encoder is sending video/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Start preview' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.path === `${STREAM}preview-otp/`)).toBe(false);
  });

  it('explains a sample_stream refusal from the preview', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...detail({ status: 'live' }),
      [`POST ${STREAM}preview-otp/`]: {
        status: 409,
        body: { code: 'sample_stream', message: 'This is a sample stream.' },
      },
    });
    renderApp(`/live/${STREAM_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Start preview' }));
    expect(await screen.findByText(/nothing to play/)).toBeVisible();
  });

  it('asks before stopping a live stream', async () => {
    const user = userEvent.setup({ delay: null });
    let stream = liveStream({ status: 'live', viewers: 12 });
    const { calls } = mockServer({
      ...detail(),
      [`GET ${STREAM}`]: () => ({ body: stream }),
      [`POST ${STREAM}stop/`]: () => {
        stream = liveStream({ status: 'ended' });
        return { body: stream };
      },
    });
    renderApp(`/live/${STREAM_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Stop stream' }));
    let dialog = await screen.findByRole('dialog', { name: 'Stop the stream?' });
    expect(dialog).toHaveTextContent('viewers see “This stream has ended”');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.path === `${STREAM}stop/`)).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Stop stream' }));
    dialog = await screen.findByRole('dialog', { name: 'Stop the stream?' });
    await user.click(within(dialog).getByRole('button', { name: 'Stop stream' }));
    await waitFor(() => expect(calls.some((c) => c.path === `${STREAM}stop/`)).toBe(true));
    // Ended streams offer Start again instead.
    expect(await screen.findByRole('button', { name: 'Start again' })).toBeVisible();
  });

  it('shows health, protection notes and the sample label', async () => {
    mockServer({
      ...detail({ status: 'live', is_sample: true, domains: ['school.example'] }),
      [`GET ${STREAM}health/`]: { body: health() },
    });
    renderApp(`/live/${STREAM_ID}`);
    expect(await screen.findByText(/sample stream with made-up health data/)).toBeVisible();
    expect(await screen.findByText('4,700')).toBeVisible();
    expect(screen.getByText('Plays only on school.example.')).toBeVisible();
    expect(screen.getByText(/becomes an encrypted video with your watermark/)).toBeVisible();
  });

  it('maps 409 stream_live on save to a clear message', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...detail(),
      [`PATCH ${STREAM}`]: {
        status: 409,
        body: { code: 'stream_live', message: 'The stream is live.' },
      },
    });
    renderApp(`/live/${STREAM_ID}?tab=settings`);
    const title = await screen.findByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Town hall 2');
    await user.click(screen.getByRole('switch', { name: 'DVR (viewers can rewind)' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        title: 'Town hall 2',
        dvr_enabled: false,
      }),
    );
    expect(
      await screen.findByText(
        /You can’t change latency, DVR or recording while the stream is live/,
      ),
    ).toBeVisible();
  });

  it('lists broadcasts with their recordings', async () => {
    mockServer({
      ...detail(),
      [`GET ${STREAM}sessions/`]: {
        body: [broadcast(1), broadcast(2, { recording_status: 'processing', video: null })],
      },
    });
    renderApp(`/live/${STREAM_ID}?tab=broadcasts`);
    const table = await screen.findByRole('table', { name: 'Broadcasts' });
    expect(
      await within(table).findByRole('link', { name: 'Town hall (recording)' }),
    ).toHaveAttribute('href', `/videos?video=${'v'.repeat(32)}`);
    expect(within(table).getByText('Processing')).toBeInTheDocument();
  });
});

describe('Live: polls and quizzes', () => {
  it('drafts, opens, closes, reveals and deletes', async () => {
    const user = userEvent.setup({ delay: null });
    let polls = [
      poll(1, {
        kind: 'quiz',
        question: 'Right codec?',
        options: ['H.264', 'GIF'],
        correct_option: 0,
        status: 'closed',
        results: { counts: [3, 1], total: 4 },
      }),
    ];
    const answer = (id: number, changes: Record<string, unknown>) => {
      polls = polls.map((p) => (p.id === id ? { ...p, ...changes } : p));
      return { body: polls.find((p) => p.id === id) };
    };
    const { calls } = mockServer({
      ...detail(),
      [`GET ${STREAM}polls/`]: () => ({ body: polls }),
      [`POST ${STREAM}polls/`]: (call) => {
        const body = call.body as { question: string; options: string[] };
        polls = [...polls, poll(2, { question: body.question, options: body.options })];
        return { status: 201, body: polls[1] };
      },
      [`POST ${STREAM}polls/2/open/`]: () => answer(2, { status: 'open' }),
      [`POST ${STREAM}polls/2/close/`]: () => answer(2, { status: 'closed' }),
      [`POST ${STREAM}polls/1/reveal/`]: () => answer(1, { revealed: true }),
      [`DELETE ${STREAM}polls/2/`]: () => {
        polls = polls.filter((p) => p.id !== 2);
        return { status: 204 };
      },
    });
    renderApp(`/live/${STREAM_ID}?tab=polls`);

    // Results show as bars, the quiz's right answer marked.
    const quiz = await screen.findByRole('region', { name: 'Right codec?' });
    expect(within(quiz).getByRole('meter', { name: 'H.264' })).toHaveAttribute(
      'aria-valuenow',
      '75',
    );
    expect(within(quiz).getByTitle('Right answer')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Write the question.')).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: 'Question' }), 'Next topic?');
    await user.type(screen.getByRole('textbox', { name: 'Answer 1' }), 'Encoders');
    await user.type(screen.getByRole('textbox', { name: 'Answer 2' }), 'Chat');
    await user.click(screen.getByRole('button', { name: 'Add answer' }));
    await user.type(screen.getByRole('textbox', { name: 'Answer 3' }), 'Polls');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === `${STREAM}polls/`)?.body).toEqual({
        kind: 'poll',
        question: 'Next topic?',
        options: ['Encoders', 'Chat', 'Polls'],
      }),
    );

    const draft = await screen.findByRole('region', { name: 'Next topic?' });
    await user.click(within(draft).getByRole('button', { name: 'Open to viewers' }));
    await user.click(await within(draft).findByRole('button', { name: 'Close' }));
    expect(await within(draft).findByText('Closed')).toBeVisible();

    await user.click(within(quiz).getByRole('button', { name: 'Reveal answer' }));
    expect(await within(quiz).findByText('Answer revealed')).toBeVisible();

    await user.click(within(draft).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this poll?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Next topic?' })).not.toBeInTheDocument(),
    );
    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual([
      `POST ${STREAM}polls/`,
      `POST ${STREAM}polls/2/open/`,
      `POST ${STREAM}polls/2/close/`,
      `POST ${STREAM}polls/1/reveal/`,
      `DELETE ${STREAM}polls/2/`,
    ]);
  });
});

// ----------------------------------------------------------------------------- chat moderation

class FakeSocket {
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close() {
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const AUTHOR = 'abcdef0123456789';

describe('Live: chat moderation', () => {
  it('moderates the chat over the moderator socket', async () => {
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    const user = userEvent.setup({ delay: null });
    mockServer(detail({ status: 'live' }));
    renderApp(`/live/${STREAM_ID}?tab=chat`);

    const moderator = () => FakeSocket.instances.find((s) => s.url.includes('/moderate/'));
    await waitFor(() => expect(moderator()).toBeDefined());
    const socket = moderator()!;
    expect(socket.url).toBe(`ws://${window.location.host}/ws/live/${STREAM_ID}/moderate/`);
    act(() => {
      socket.open();
      socket.emit({
        type: 'hello',
        role: 'moderator',
        stream: { id: STREAM_ID, title: 'Town hall', status: 'live' },
        chat: { mode: 'anonymous', slowMode: 0, maxLength: 300 },
        me: { id: 'mod', name: 'Ada' },
        history: [
          {
            id: 1,
            author: { id: AUTHOR, name: 'Sam', role: 'viewer', userId: 'learner-7' },
            text: '<b>hi</b>',
            createdAt: '2026-12-04T10:00:00Z',
          },
          {
            id: 2,
            author: { id: 'f'.repeat(16), name: 'Kim', role: 'viewer', userId: null },
            text: 'Hello all',
            createdAt: '2026-12-04T10:01:00Z',
          },
        ],
        polls: [],
        mutes: [],
        viewers: 12,
      });
    });

    const list = await screen.findByRole('list', { name: 'Chat messages' });
    // Chat is text, never markup.
    expect(within(list).getByText('<b>hi</b>')).toBeInTheDocument();
    expect(list.querySelector('b')).toBeNull();
    expect(within(list).getByText('userId learner-7')).toBeInTheDocument();
    expect(screen.getByText('12 watching')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: 'Delete message from Kim' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'delete', messageId: 2 });
    act(() => socket.emit({ type: 'message_deleted', id: 2 }));
    await waitFor(() => expect(within(list).queryByText('Hello all')).not.toBeInTheDocument());

    await user.click(within(list).getByRole('button', { name: 'Mute Sam' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mute for 15 minutes' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'mute', authorId: AUTHOR, minutes: 15 });
    act(() =>
      socket.emit({
        type: 'muted',
        mute: {
          authorId: AUTHOR,
          name: 'Sam',
          until: '2026-12-04T10:15:00Z',
          createdAt: '2026-12-04T10:00:00Z',
        },
      }),
    );
    const mutes = await screen.findByRole('list', { name: 'Muted viewers' });
    expect(within(mutes).getByText('Sam')).toBeInTheDocument();
    await user.click(within(mutes).getByRole('button', { name: 'Unmute Sam' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'unmute', authorId: AUTHOR });
    act(() => socket.emit({ type: 'unmuted', authorId: AUTHOR }));
    expect(await screen.findByText('Nobody is muted.')).toBeVisible();

    await user.type(screen.getByRole('textbox', { name: 'Message as moderator' }), 'Welcome!');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'send', text: 'Welcome!' });
    act(() =>
      socket.emit({
        type: 'message',
        message: {
          id: 3,
          author: { id: 'mod', name: 'Ada', role: 'moderator', userId: null },
          text: 'Welcome!',
          createdAt: '2026-12-04T10:02:00Z',
        },
      }),
    );
    expect(await within(list).findByText('Welcome!')).toBeInTheDocument();
    expect(within(list).getByText('Moderator')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Slow mode' }));
    await user.click(await screen.findByRole('option', { name: '30 seconds' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'slow_mode', seconds: 30 });

    await user.click(screen.getByRole('button', { name: 'Clear chat' }));
    const confirm = await screen.findByRole('dialog', { name: 'Clear the chat?' });
    await user.click(within(confirm).getByRole('button', { name: 'Clear chat' }));
    expect(socket.sent.at(-1)).toEqual({ type: 'clear' });
    act(() => socket.emit({ type: 'chat_cleared' }));
    expect(await screen.findByText('No messages yet')).toBeVisible();

    act(() =>
      socket.emit({
        type: 'error',
        code: 'invalid_author',
        message: 'Mute a viewer by the author id of their message.',
      }),
    );
    expect(
      await screen.findByText('Mute a viewer by the author id of their message.'),
    ).toBeVisible();

    act(() => socket.drop(1006));
    expect(await screen.findByText('Reconnecting…')).toBeVisible();
  });
});
