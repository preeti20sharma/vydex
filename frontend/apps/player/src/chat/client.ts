/**
 * The viewer's live chat socket (`ws/live/{streamId}/chat?token=`), without any UI: it keeps the
 * chat's state (messages, polls, who I am, slow-mode countdown), pings every 25 s and reconnects
 * with backoff (1 s, 2 s, 4 s… up to 30 s). Close codes 4401, 4403 and 4404 are final.
 *
 * Subscribe with `subscribe()` and read immutable snapshots with `getState()` (fits
 * `useSyncExternalStore`). Text from the server is kept as plain strings; the UI renders it as
 * text nodes only.
 */
import { chatSocketUrl, type SessionChat, type StreamStatus } from '../api';

export type ChatRole = 'viewer' | 'moderator';

export interface ChatMessage {
  id: number;
  author: { id: string; name: string; role: ChatRole };
  text: string;
  createdAt: string;
}

export interface PollResults {
  counts: number[];
  total: number;
}

export interface ChatPoll {
  id: number;
  kind: 'poll' | 'quiz';
  question: string;
  options: string[];
  status: 'draft' | 'open' | 'closed';
  revealed: boolean;
  /** Null while a quiz is unrevealed. */
  results: PollResults | null;
  totalVotes: number;
  correctOption: number | null;
  openedAt: string | null;
  closedAt: string | null;
  myVote: number | null;
}

export interface ChatMe {
  id: string;
  name: string | null;
  canSend: boolean;
  reason: string | null;
  needsName: boolean;
  muted: boolean;
  mutedUntil: string | null;
}

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface ChatErrorInfo {
  code: string;
  message: string;
}

export interface ChatState {
  status: ConnectionStatus;
  /** Why the chat closed for good (4401/4403/4404). */
  closedReason: string | null;
  mode: SessionChat['mode'];
  slowMode: number;
  maxLength: number;
  me: ChatMe | null;
  messages: ChatMessage[];
  polls: ChatPoll[];
  streamStatus: StreamStatus | null;
  error: ChatErrorInfo | null;
  /** Seconds until the next message may be sent (slow mode or rate limit). */
  cooldown: number;
  /** Polls with a vote on its way. */
  voting: number[];
}

/** The part of the browser WebSocket this client uses, so tests can pass a fake. */
export interface SocketLike {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string) => SocketLike;

export interface ChatClientOptions {
  chat: SessionChat;
  createSocket?: SocketFactory;
  now?: () => number;
}

export const PING_MS = 25_000;
export const MAX_MESSAGES = 200;
const OPEN = 1;

export const CLOSE_REASONS: Record<number, string> = {
  4401: 'Your viewing session has expired. Reload the page to chat.',
  4403: 'Chat is turned off for this stream.',
  4404: 'This stream’s chat is no longer available.',
};

/** Backoff before reconnect attempt `n` (1-based): 1 s, 2 s, 4 s… capped at 30 s. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));
}

const ERROR_TEXT: Record<string, string> = {
  name_required: 'Pick a display name before you chat.',
  invalid_name: 'Pick a display name of 2 to 30 characters.',
  name_fixed: 'In this chat your name comes from your sign-in.',
  read_only: 'Only signed-in viewers can chat here.',
  chat_off: 'Chat is turned off for this stream.',
  muted: 'A moderator muted you in this chat.',
  rate_limited: 'You’re sending messages too fast. Wait a moment.',
  empty: 'Type a message first.',
  poll_not_found: 'This poll is no longer available.',
  poll_closed: 'This poll has closed.',
  invalid_option: 'Pick one of the answers.',
  already_voted: 'You already answered this poll.',
  invalid_vote: 'That vote could not be counted. Try again.',
  offline: 'Chat is reconnecting. Try again in a moment.',
};

/** What to show for an error code; slow mode and length limits carry their numbers. */
export function errorText(
  code: string,
  serverMessage = '',
  context: { slowMode?: number; maxLength?: number } = {},
): string {
  if (code === 'slow_mode')
    return context.slowMode
      ? `Slow mode is on: one message every ${context.slowMode} seconds.`
      : serverMessage || 'Slow mode is on. Wait a moment before you send again.';
  if (code === 'too_long') return `Messages can be up to ${context.maxLength ?? 300} characters.`;
  return ERROR_TEXT[code] ?? (serverMessage || 'Something went wrong in the chat.');
}

/** Why a viewer may only read (`me.reason`). */
export function readOnlyText(reason: string | null | undefined): string {
  if (reason === 'sign_in_required')
    return 'Sign in on this site to chat. You can still read along.';
  return 'You can read the chat, but not send messages.';
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const author = (m.author ?? {}) as Record<string, unknown>;
  if (typeof m.id !== 'number') return null;
  return {
    id: m.id,
    author: {
      id: str(author.id),
      name: str(author.name, 'Viewer'),
      role: author.role === 'moderator' ? 'moderator' : 'viewer',
    },
    text: str(m.text),
    createdAt: str(m.createdAt),
  };
}

function toPoll(raw: unknown, previous?: ChatPoll): ChatPoll | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'number') return null;
  const results = p.results as Record<string, unknown> | null | undefined;
  const myVote = typeof p.myVote === 'number' ? p.myVote : (previous?.myVote ?? null);
  return {
    id: p.id,
    kind: p.kind === 'quiz' ? 'quiz' : 'poll',
    question: str(p.question),
    options: Array.isArray(p.options) ? p.options.map((o) => str(o)) : [],
    status: p.status === 'closed' ? 'closed' : p.status === 'draft' ? 'draft' : 'open',
    revealed: p.revealed === true,
    results:
      results && Array.isArray(results.counts)
        ? { counts: results.counts.map((c) => num(c)), total: num(results.total) }
        : null,
    totalVotes: num(p.totalVotes),
    correctOption: typeof p.correctOption === 'number' ? p.correctOption : null,
    openedAt: typeof p.openedAt === 'string' ? p.openedAt : null,
    closedAt: typeof p.closedAt === 'string' ? p.closedAt : null,
    myVote,
  };
}

function toMe(raw: unknown): ChatMe | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  return {
    id: str(m.id),
    name: typeof m.name === 'string' && m.name ? m.name : null,
    canSend: m.canSend === true,
    reason: typeof m.reason === 'string' ? m.reason : null,
    needsName: m.needsName === true,
    muted: m.muted === true,
    mutedUntil: typeof m.mutedUntil === 'string' ? m.mutedUntil : null,
  };
}

export class ChatClient {
  private state: ChatState;
  private readonly listeners = new Set<() => void>();
  private readonly url: string;
  private readonly createSocket: SocketFactory;
  private readonly now: () => number;
  private socket: SocketLike | null = null;
  private attempt = 0;
  private destroyed = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private cooldownUntil = 0;

  constructor(opts: ChatClientOptions) {
    this.url = chatSocketUrl(opts.chat);
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url) as SocketLike);
    this.now = opts.now ?? (() => Date.now());
    this.state = {
      status: 'connecting',
      closedReason: null,
      mode: opts.chat.mode,
      slowMode: opts.chat.slowMode,
      maxLength: opts.chat.maxLength || 300,
      me: null,
      messages: [],
      polls: [],
      streamStatus: null,
      error: null,
      cooldown: 0,
      voting: [],
    };
  }

  // ---------------------------------------------------------------- store

  getState = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ChatState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  // ---------------------------------------------------------------- connection

  connect(): void {
    if (this.destroyed) return;
    let socket: SocketLike;
    try {
      socket = this.createSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      this.clearPing();
      this.pingTimer = setInterval(() => this.raw({ type: 'ping' }), PING_MS);
    };
    socket.onmessage = (event) => this.handle(String(event.data));
    socket.onerror = () => undefined; // a close follows
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearPing();
      if (this.destroyed) return;
      const final = CLOSE_REASONS[event.code];
      if (final) {
        this.set({ status: 'closed', closedReason: final });
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed) return;
    this.attempt += 1;
    this.set({ status: 'reconnecting' });
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, backoffMs(this.attempt));
  }

  destroy(): void {
    this.destroyed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.clearPing();
    this.stopTicker();
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000);
    this.listeners.clear();
  }

  private clearPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private raw(payload: Record<string, unknown>): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== OPEN) return false;
    socket.send(JSON.stringify(payload));
    return true;
  }

  // ---------------------------------------------------------------- actions

  /** Send a chat message. False (with an inline error) when it can't go out now. */
  send(text: string): boolean {
    const body = text.trim();
    const { me, maxLength } = this.state;
    if (!body) return this.fail('empty');
    if (body.length > maxLength) return this.fail('too_long');
    if (me && !me.canSend) return this.fail('read_only');
    if (me?.needsName) return this.fail('name_required');
    if (me?.muted) return this.fail('muted');
    if (this.state.cooldown > 0) return this.fail('slow_mode');
    if (!this.raw({ type: 'send', text: body })) return this.fail('offline');
    this.set({ error: null });
    return true;
  }

  setName(name: string): boolean {
    const value = name.trim();
    if (value.length < 2 || value.length > 30) return this.fail('invalid_name');
    if (!this.raw({ type: 'set_name', name: value })) return this.fail('offline');
    this.set({ error: null });
    return true;
  }

  vote(pollId: number, option: number): boolean {
    const poll = this.state.polls.find((p) => p.id === pollId);
    if (!poll || poll.myVote !== null || this.state.voting.includes(pollId)) return false;
    if (!this.raw({ type: 'vote', pollId, option })) return this.fail('offline');
    this.set({ voting: [...this.state.voting, pollId], error: null });
    return true;
  }

  clearError(): void {
    if (this.state.error) this.set({ error: null });
  }

  private fail(code: string, serverMessage = ''): false {
    this.set({ error: { code, message: this.describe(code, serverMessage) } });
    return false;
  }

  private describe(code: string, serverMessage = ''): string {
    return errorText(code, serverMessage, {
      slowMode: this.state.slowMode,
      maxLength: this.state.maxLength,
    });
  }

  // ---------------------------------------------------------------- slow-mode countdown

  private startCooldown(seconds: number): void {
    if (!(seconds > 0)) return;
    this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + seconds * 1000);
    this.tick();
    if (!this.tickTimer) this.tickTimer = setInterval(() => this.tick(), 250);
  }

  private tick(): void {
    const left = Math.max(0, Math.ceil((this.cooldownUntil - this.now()) / 1000));
    const me = this.state.me;
    // A timed mute ends on its own; the server sends nothing when it does.
    const muteOver =
      me?.muted && me.mutedUntil && Date.parse(me.mutedUntil) <= this.now()
        ? { ...me, muted: false, mutedUntil: null }
        : null;
    if (left !== this.state.cooldown || muteOver)
      this.set({ cooldown: left, ...(muteOver ? { me: muteOver } : {}) });
    const timedMute = this.state.me?.muted && this.state.me.mutedUntil;
    if (left === 0 && !timedMute) this.stopTicker();
  }

  private stopTicker(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  // ---------------------------------------------------------------- server events

  handle(raw: string): void {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!event || typeof event !== 'object') return;
    const s = this.state;
    switch (event.type) {
      case 'hello': {
        this.attempt = 0;
        const chat = (event.chat ?? {}) as Record<string, unknown>;
        const stream = (event.stream ?? {}) as Record<string, unknown>;
        const me = toMe(event.me);
        this.set({
          status: 'open',
          closedReason: null,
          mode: (chat.mode as ChatState['mode']) ?? s.mode,
          slowMode: num(chat.slowMode, s.slowMode),
          maxLength: num(chat.maxLength, s.maxLength) || 300,
          me,
          messages: (Array.isArray(event.history) ? event.history : [])
            .map(toMessage)
            .filter((m): m is ChatMessage => !!m)
            .slice(-MAX_MESSAGES),
          polls: (Array.isArray(event.polls) ? event.polls : [])
            .map((p) =>
              toPoll(
                p,
                s.polls.find((old) => old.id === (p as { id?: unknown })?.id),
              ),
            )
            .filter((p): p is ChatPoll => !!p),
          streamStatus: (stream.status as StreamStatus) ?? s.streamStatus,
          voting: [],
        });
        if (me?.muted && me.mutedUntil) this.startCooldown(0.001);
        return;
      }
      case 'me': {
        if (s.me)
          this.set({ me: { ...s.me, name: str(event.name, s.me.name ?? ''), needsName: false } });
        return;
      }
      case 'message': {
        const message = toMessage(event.message);
        if (!message || s.messages.some((m) => m.id === message.id)) return;
        this.set({ messages: [...s.messages, message].slice(-MAX_MESSAGES) });
        // My own message came back: slow mode starts now.
        if (s.me && message.author.id === s.me.id && message.author.role === 'viewer')
          this.startCooldown(s.slowMode);
        return;
      }
      case 'message_deleted':
        this.set({ messages: s.messages.filter((m) => m.id !== event.id) });
        return;
      case 'chat_cleared':
        this.set({ messages: [] });
        return;
      case 'chat_settings':
        this.set({
          mode: (event.mode as ChatState['mode']) ?? s.mode,
          slowMode: num(event.slowMode, s.slowMode),
        });
        return;
      case 'stream_status':
        if (typeof event.status === 'string')
          this.set({ streamStatus: event.status as StreamStatus });
        return;
      case 'poll': {
        const incoming = event.poll as { id?: unknown } | undefined;
        const previous = s.polls.find((p) => p.id === incoming?.id);
        const poll = toPoll(event.poll, previous);
        if (!poll) return;
        const polls = previous
          ? s.polls.map((p) => (p.id === poll.id ? poll : p))
          : [...s.polls, poll];
        this.set({ polls });
        return;
      }
      case 'poll_removed':
        this.set({
          polls: s.polls.filter((p) => p.id !== event.id),
          voting: s.voting.filter((id) => id !== event.id),
        });
        return;
      case 'vote_ok': {
        const pollId = num(event.pollId, -1);
        const option = num(event.option, -1);
        this.set({
          polls: s.polls.map((p) => (p.id === pollId ? { ...p, myVote: option } : p)),
          voting: s.voting.filter((id) => id !== pollId),
        });
        return;
      }
      case 'muted':
        if (s.me) {
          const until = typeof event.until === 'string' ? event.until : null;
          this.set({ me: { ...s.me, muted: true, mutedUntil: until } });
          if (until) this.startCooldown(0.001);
        }
        return;
      case 'unmuted':
        if (s.me) this.set({ me: { ...s.me, muted: false, mutedUntil: null } });
        return;
      case 'error': {
        const code = str(event.code, 'error');
        const retryAfter = num(event.retryAfter);
        if ((code === 'slow_mode' || code === 'rate_limited') && retryAfter > 0)
          this.startCooldown(retryAfter);
        const patch: Partial<ChatState> = {
          error: { code, message: this.describe(code, str(event.message)) },
        };
        // A vote that failed is no longer on its way.
        if (
          [
            'poll_not_found',
            'poll_closed',
            'invalid_option',
            'already_voted',
            'invalid_vote',
          ].includes(code)
        )
          patch.voting = [];
        if (code === 'muted' && s.me) patch.me = { ...s.me, muted: true };
        if (code === 'name_required' && s.me) patch.me = { ...s.me, needsName: true };
        this.set(patch);
        return;
      }
      default:
        return; // pong and anything newer
    }
  }
}
