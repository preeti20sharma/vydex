/**
 * The live chat panel: a column beside the video on wide players, an overlay on small ones.
 * Every message is rendered as a text node (never as HTML).
 */
import { type FormEvent, useEffect, useRef, useState } from 'react';

import { CloseIcon } from '../ui/icons';
import { type ChatClient, type ChatState, readOnlyText } from './client';
import { useChatState } from './useChat';

function clock(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function statusLine(state: ChatState): string | null {
  if (state.status === 'connecting') return 'Connecting…';
  if (state.status === 'reconnecting') return 'Reconnecting…';
  if (state.slowMode > 0 && state.status === 'open') return `Slow mode: ${state.slowMode}s`;
  return null;
}

function NameForm({ client, error }: { client: ChatClient; error: string | null }) {
  const [name, setName] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    client.setName(name);
  };
  return (
    <form onSubmit={submit} className="grid gap-2">
      <label htmlFor="vs-chat-name" className="text-xs text-white/70">
        Pick a display name to join the chat
      </label>
      <div className="flex gap-2">
        <input
          id="vs-chat-name"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          autoComplete="nickname"
          className="min-w-0 flex-1 rounded-md bg-white/10 px-2 py-1.5 text-white placeholder:text-white/40 focus:outline focus:outline-2 focus:outline-[var(--vs-primary)]"
        />
        <button
          type="submit"
          className="rounded-md bg-[var(--vs-primary)] px-3 py-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          Join
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}

function Composer({ client, state }: { client: ChatClient; state: ChatState }) {
  const [text, setText] = useState('');
  const waiting = state.cooldown > 0;
  const over = text.trim().length > state.maxLength;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (client.send(text)) setText('');
  };
  return (
    <form onSubmit={submit} className="grid gap-1">
      <div className="flex gap-2">
        <label htmlFor="vs-chat-input" className="sr-only">
          Message
        </label>
        <input
          id="vs-chat-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (state.error) client.clearError();
          }}
          maxLength={state.maxLength}
          placeholder={waiting ? `Slow mode: wait ${state.cooldown}s` : 'Say something'}
          autoComplete="off"
          aria-describedby="vs-chat-count"
          className="min-w-0 flex-1 rounded-md bg-white/10 px-2 py-1.5 text-white placeholder:text-white/40 focus:outline focus:outline-2 focus:outline-[var(--vs-primary)]"
        />
        <button
          type="submit"
          disabled={waiting || over || !text.trim() || state.status !== 'open'}
          className="min-w-16 rounded-md bg-[var(--vs-primary)] px-3 py-1.5 font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50"
        >
          {waiting ? `Wait ${state.cooldown}s` : 'Send'}
        </button>
      </div>
      <div className="flex items-start justify-between gap-2 text-xs">
        <span role={state.error ? 'alert' : undefined} className="text-red-300">
          {state.error?.message}
        </span>
        <span
          id="vs-chat-count"
          className={`shrink-0 tabular-nums ${over ? 'text-red-300' : 'text-white/40'}`}
        >
          {text.length}/{state.maxLength}
        </span>
      </div>
    </form>
  );
}

function Footer({ client, state }: { client: ChatClient; state: ChatState }) {
  const note = (text: string) => <p className="text-xs text-white/60">{text}</p>;
  if (state.status === 'closed') return note(state.closedReason ?? 'Chat is closed.');
  if (state.mode === 'off') return note('Chat is turned off for this stream.');
  if (!state.me) return note('Connecting to the chat…');
  if (!state.me.canSend) return note(readOnlyText(state.me.reason));
  if (state.me.needsName) return <NameForm client={client} error={state.error?.message ?? null} />;
  if (state.me.muted)
    return note(
      state.me.mutedUntil
        ? `You’re muted until ${clock(state.me.mutedUntil)}.`
        : 'You’re muted by a moderator.',
    );
  return <Composer client={client} state={state} />;
}

export function ChatPanel({
  client,
  compact,
  onClose,
}: {
  client: ChatClient;
  compact: boolean;
  onClose: () => void;
}) {
  const state = useChatState(client);
  const list = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);

  // Follow new messages unless the viewer scrolled up to read.
  useEffect(() => {
    const el = list.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [state.messages]);

  const status = statusLine(state);
  return (
    <aside
      aria-label="Live chat"
      className={
        compact
          ? 'absolute inset-x-2 bottom-16 top-2 z-40 flex flex-col rounded-lg bg-black/85 text-sm text-white shadow-xl ring-1 ring-white/10 backdrop-blur'
          : 'absolute inset-y-0 right-0 z-40 flex w-[min(20rem,40%)] flex-col border-l border-white/10 bg-neutral-950 text-sm text-white'
      }
      onClick={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
    >
      <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
        <h2 className="font-semibold">Live chat</h2>
        {status && <span className="text-xs text-white/50">{status}</span>}
        <div className="flex-1" />
        <button
          type="button"
          aria-label="Close chat"
          onClick={onClose}
          className="grid size-8 place-items-center rounded-md text-white/80 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
        >
          <CloseIcon />
        </button>
      </header>
      <ol
        ref={list}
        aria-live="polite"
        aria-relevant="additions"
        className="flex-1 overflow-y-auto px-3 py-2"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {state.messages.length === 0 && (
          <li className="py-6 text-center text-xs text-white/50">
            {state.status === 'open' ? 'No messages yet. Say hello!' : ''}
          </li>
        )}
        {state.messages.map((m) => (
          <li key={m.id} className="break-words py-1 leading-snug">
            <span className="font-semibold text-white/90">{m.author.name}</span>
            {m.author.role === 'moderator' && (
              <span className="ml-1 rounded bg-[var(--vs-primary)] px-1 py-px align-middle text-[10px] font-bold uppercase">
                Host
              </span>
            )}
            <span className="text-white/40"> · </span>
            <span className="whitespace-pre-line text-white/85">{m.text}</span>
          </li>
        ))}
      </ol>
      <div className="border-t border-white/10 p-2">
        <Footer client={client} state={state} />
      </div>
    </aside>
  );
}
