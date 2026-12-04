/**
 * The moderator chat socket (`/ws/live/{streamId}/moderate/`), authenticated by the dashboard
 * session cookie. It sees every chat event with the moderator view (author userIds, quiz results
 * before the reveal) and can send, delete, mute, set slow mode and clear.
 *
 * Framework-free so it can be tested with a fake WebSocket; `useModeration` wraps it for React.
 * Reconnects with backoff (1 s, 2 s, 4 s … 30 s) unless the server refused the connection.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { ChatMode, LiveStatus, SocketPoll } from '../../lib/live';

export interface ModAuthor {
  id: string;
  name: string;
  role: 'viewer' | 'moderator';
  userId?: string | null;
}

export interface ModMessage {
  id: number;
  author: ModAuthor;
  text: string;
  createdAt: string;
}

export interface ModMute {
  authorId: string;
  name: string;
  until: string | null;
  createdAt: string;
}

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'unavailable';

export interface ModState {
  status: ConnectionStatus;
  /** Why the server closed the socket for good (bad login, no permission, unknown stream). */
  closeReason: string | null;
  messages: ModMessage[];
  mutes: ModMute[];
  mode: ChatMode | null;
  slowMode: number;
  viewers: number;
  streamStatus: LiveStatus | null;
  error: { code: string; message: string } | null;
}

export interface ModerationOptions {
  url: string;
  onPoll?: (poll: SocketPoll) => void;
  onPollRemoved?: (id: number) => void;
  /** Defaults to the global WebSocket, read when connecting. */
  socket?: typeof WebSocket;
}

/** Keep the panel light: the newest messages only. */
export const MAX_MESSAGES = 200;
const PING_MS = 25_000;

const CLOSE_REASONS: Record<number, string> = {
  4401: 'Your session ended. Sign in again to moderate the chat.',
  4403: 'You need the Manage live permission to moderate this chat.',
  4404: 'This stream no longer exists.',
};

export function backoff(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));
}

export function moderationUrl(streamId: string, location: Location = window.location): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}/ws/live/${encodeURIComponent(streamId)}/moderate/`;
}

const INITIAL: ModState = {
  status: 'connecting',
  closeReason: null,
  messages: [],
  mutes: [],
  mode: null,
  slowMode: 0,
  viewers: 0,
  streamStatus: null,
  error: null,
};

type Incoming = { type: string } & Record<string, unknown>;

export class ModerationClient {
  private state: ModState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private stopped = false;

  constructor(private readonly opts: ModerationOptions) {}

  getState = (): ModState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ModState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  connect(): void {
    const Socket = this.opts.socket ?? (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!Socket) {
      this.set({ status: 'unavailable' });
      return;
    }
    this.stopped = false;
    const socket = new Socket(this.opts.url);
    this.socket = socket;
    socket.onopen = () => {
      this.attempt = 0;
      this.set({ status: 'open', closeReason: null });
      clearInterval(this.ping);
      this.ping = setInterval(() => this.write({ type: 'ping' }), PING_MS);
    };
    socket.onmessage = (event: MessageEvent) => this.receive(String(event.data));
    socket.onclose = (event: CloseEvent) => {
      clearInterval(this.ping);
      if (this.socket === socket) this.socket = null;
      if (this.stopped) return;
      const reason = CLOSE_REASONS[event.code];
      if (reason) {
        this.set({ status: 'closed', closeReason: reason });
        return;
      }
      this.attempt += 1;
      this.set({ status: 'reconnecting' });
      this.retry = setTimeout(() => this.connect(), backoff(this.attempt));
    };
  }

  destroy(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.listeners.clear();
  }

  /** Handle one frame from the server. Public for tests. */
  receive(raw: string): void {
    let event: Incoming;
    try {
      event = JSON.parse(raw) as Incoming;
    } catch {
      return;
    }
    switch (event.type) {
      case 'hello': {
        const chat = (event.chat ?? {}) as { mode?: ChatMode; slowMode?: number };
        const stream = (event.stream ?? {}) as { status?: LiveStatus };
        this.set({
          messages: ((event.history as ModMessage[] | undefined) ?? []).slice(-MAX_MESSAGES),
          mutes: (event.mutes as ModMute[] | undefined) ?? [],
          viewers: Number(event.viewers ?? 0),
          mode: chat.mode ?? null,
          slowMode: Number(chat.slowMode ?? 0),
          streamStatus: stream.status ?? null,
          error: null,
        });
        ((event.polls as SocketPoll[] | undefined) ?? []).forEach((p) => this.opts.onPoll?.(p));
        return;
      }
      case 'message': {
        const message = event.message as ModMessage;
        if (this.state.messages.some((m) => m.id === message.id)) return;
        this.set({ messages: [...this.state.messages, message].slice(-MAX_MESSAGES) });
        return;
      }
      case 'message_deleted':
        this.set({ messages: this.state.messages.filter((m) => m.id !== event.id) });
        return;
      case 'chat_cleared':
        this.set({ messages: [] });
        return;
      case 'chat_settings':
        this.set({
          mode: (event.mode as ChatMode | undefined) ?? this.state.mode,
          slowMode: Number(event.slowMode ?? 0),
        });
        return;
      case 'stream_status':
        this.set({ streamStatus: event.status as LiveStatus });
        return;
      case 'muted': {
        const mute = event.mute as ModMute | undefined;
        if (!mute) return;
        this.set({
          mutes: [...this.state.mutes.filter((m) => m.authorId !== mute.authorId), mute],
        });
        return;
      }
      case 'unmuted':
        this.set({ mutes: this.state.mutes.filter((m) => m.authorId !== event.authorId) });
        return;
      case 'poll':
        this.opts.onPoll?.(event.poll as SocketPoll);
        return;
      case 'poll_removed':
        this.opts.onPollRemoved?.(Number(event.id));
        return;
      case 'error':
        this.set({
          error: { code: String(event.code ?? 'error'), message: String(event.message ?? '') },
        });
        return;
      default:
        return; // pong, viewer-only events
    }
  }

  private write(payload: Record<string, unknown>): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    socket.send(JSON.stringify(payload));
    return true;
  }

  dismissError(): void {
    this.set({ error: null });
  }

  send(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    this.set({ error: null });
    return this.write({ type: 'send', text: trimmed });
  }

  remove(messageId: number): boolean {
    return this.write({ type: 'delete', messageId });
  }

  mute(authorId: string, minutes: number | null): boolean {
    return this.write(minutes ? { type: 'mute', authorId, minutes } : { type: 'mute', authorId });
  }

  unmute(authorId: string): boolean {
    return this.write({ type: 'unmute', authorId });
  }

  setSlowMode(seconds: number): boolean {
    return this.write({ type: 'slow_mode', seconds });
  }

  clear(): boolean {
    return this.write({ type: 'clear' });
  }
}

const IDLE: ModState = { ...INITIAL, status: 'closed' };
const noop = () => () => undefined;

/** One moderator socket for a stream detail page; null client while disabled. */
export function useModeration(
  streamId: string,
  enabled: boolean,
  handlers: Pick<ModerationOptions, 'onPoll' | 'onPollRemoved'>,
): { client: ModerationClient | null; state: ModState } {
  const [client, setClient] = useState<ModerationClient | null>(null);
  const { onPoll, onPollRemoved } = handlers;
  useEffect(() => {
    if (!enabled) return;
    const created = new ModerationClient({
      url: moderationUrl(streamId),
      onPoll,
      onPollRemoved,
    });
    setClient(created);
    created.connect();
    return () => {
      created.destroy();
      setClient(null);
    };
  }, [streamId, enabled, onPoll, onPollRemoved]);
  const state = useSyncExternalStore(
    client?.subscribe ?? noop,
    client?.getState ?? (() => IDLE),
    client?.getState ?? (() => IDLE),
  );
  return { client, state };
}
