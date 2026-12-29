import { useCallback, useEffect, useState } from 'react';

import { createBridge, parentOrigin, type Bridge } from './bridge';
import { parsePlayerParams, type PlayerParams } from './params';
import { Player } from './Player';
import { startSession, type PlaybackError, type Session } from './session';

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-2 bg-ink p-6 text-center text-white"
    >
      <p className="font-heading text-lg font-bold">{title}</p>
      <p className="max-w-sm text-sm text-white/70">{text}</p>
    </div>
  );
}

function Playback({ params, bridge }: { params: PlayerParams; bridge: Bridge }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<PlaybackError | null>(null);
  const fail = useCallback(
    (e: PlaybackError) => {
      setError(e);
      bridge.fail(e.code, e.message);
    },
    [bridge],
  );

  useEffect(() => {
    let stale = false;
    startSession(params).then(
      (started) => !stale && setSession(started),
      (e: PlaybackError) => !stale && fail(e),
    );
    return () => {
      stale = true;
    };
  }, [params, fail]);

  if (error) return <Message title="Video unavailable" text={error.message} />;
  if (!session)
    return (
      <div role="status" className="flex h-full items-center justify-center bg-black text-white">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs">Player loading…</span>
      </div>
    );
  return <Player session={session} params={params} bridge={bridge} onError={fail} />;
}

export function App({ search = window.location.search }: { search?: string }) {
  const [parsed] = useState(() => parsePlayerParams(search));
  const [bridge] = useState(() =>
    createBridge(window.parent === window ? null : window.parent, parentOrigin()),
  );
  useEffect(() => bridge.connect(), [bridge]);
  useEffect(() => {
    if (!parsed.ok) bridge.fail('invalid_link', parsed.error);
  }, [parsed, bridge]);
  if (!parsed.ok) return <Message title="Video unavailable" text={parsed.error} />;
  return <Playback params={parsed.params} bridge={bridge} />;
}
