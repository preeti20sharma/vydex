import { useEffect, useState } from 'react';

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

function Playback({ params }: { params: PlayerParams }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<PlaybackError | null>(null);

  useEffect(() => {
    let stale = false;
    startSession(params).then(
      (started) => !stale && setSession(started),
      (e: PlaybackError) => !stale && setError(e),
    );
    return () => {
      stale = true;
    };
  }, [params]);

  if (error) return <Message title="Video unavailable" text={error.message} />;
  if (!session)
    return (
      <div role="status" className="flex h-full items-center justify-center bg-black text-white">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs">Player loading…</span>
      </div>
    );
  return <Player session={session} params={params} onError={setError} />;
}

export function App({ search = window.location.search }: { search?: string }) {
  const [parsed] = useState(() => parsePlayerParams(search));
  if (!parsed.ok) return <Message title="Video unavailable" text={parsed.error} />;
  return <Playback params={parsed.params} />;
}
