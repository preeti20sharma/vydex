/**
 * Polls and quizzes over the video: a card appears when the host opens one. Viewers vote once,
 * then see the results when they are shared (quizzes only after the host reveals the answer).
 */
import { useRef, useState } from 'react';

import { CloseIcon } from '../ui/icons';
import type { ChatClient, ChatPoll } from './client';
import { currentPoll, dismissKey, POLL_ERRORS } from './polls';
import { useChatState } from './useChat';

function percent(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 100) : 0;
}

export function PollCard({
  poll,
  voting = false,
  error,
  onVote,
  onDismiss,
}: {
  poll: ChatPoll;
  voting?: boolean;
  error?: string | null;
  onVote: (option: number) => void;
  onDismiss: () => void;
}) {
  const quiz = poll.kind === 'quiz';
  const voted = poll.myVote !== null;
  const canVote = poll.status === 'open' && !voted;
  const showCorrect = quiz && poll.revealed && poll.correctOption !== null;
  const results = poll.results;
  const label = quiz ? 'Quiz' : 'Poll';

  let note: string | null = null;
  if (showCorrect && voted)
    note = poll.myVote === poll.correctOption ? 'You got it right.' : 'Not quite this time.';
  else if (voted && !results)
    note = quiz ? 'Answer saved. The host will reveal the right one.' : 'Thanks for voting.';
  else if (voted) note = 'Thanks for voting.';
  else if (poll.status === 'closed')
    note = results ? 'Voting has closed.' : 'Voting has closed. The answer comes next.';

  return (
    <section
      aria-label={`${label}: ${poll.question}`}
      className="w-full rounded-xl bg-black/85 p-3 text-sm text-white shadow-xl ring-1 ring-white/15 backdrop-blur"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-start gap-2">
        <span className="rounded bg-[var(--vs-primary)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
          {label}
        </span>
        <p className="min-w-0 flex-1 font-semibold leading-snug">{poll.question}</p>
        <button
          type="button"
          aria-label={`Hide ${label.toLowerCase()}`}
          onClick={onDismiss}
          className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-md text-white/70 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
        >
          <CloseIcon />
        </button>
      </div>
      <ul className="grid gap-1.5">
        {poll.options.map((option, i) => {
          const count = results?.counts[i] ?? 0;
          const pct = results ? percent(count, results.total) : 0;
          const mine = poll.myVote === i;
          const correct = showCorrect && poll.correctOption === i;
          if (canVote) {
            return (
              <li key={i}>
                <button
                  type="button"
                  disabled={voting}
                  onClick={() => onVote(i)}
                  className="w-full rounded-lg bg-white/10 px-3 py-2 text-left hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)] disabled:opacity-60"
                >
                  {option}
                </button>
              </li>
            );
          }
          return (
            <li
              key={i}
              className={`relative overflow-hidden rounded-lg px-3 py-2 ${correct ? 'ring-2 ring-emerald-400' : mine ? 'ring-1 ring-white/60' : 'ring-1 ring-white/10'}`}
              data-correct={correct || undefined}
            >
              {results && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 ${correct ? 'bg-emerald-500/40' : 'bg-[var(--vs-primary)]/40'}`}
                  style={{ width: `${pct}%` }}
                />
              )}
              <span className="relative flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  {option}
                  {correct && (
                    <span className="ml-1 font-semibold text-emerald-300">· Correct</span>
                  )}
                  {mine && <span className="ml-1 text-white/70">· Your answer</span>}
                </span>
                {results && (
                  <span className="shrink-0 tabular-nums text-white/85">
                    {pct}%<span className="sr-only"> ({count} votes)</span>
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-white/60" aria-live="polite">
        {note}
        {results
          ? `${note ? ' ' : ''}${results.total} ${results.total === 1 ? 'vote' : 'votes'}.`
          : ''}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-300">
          {error}
        </p>
      )}
    </section>
  );
}

export function PollOverlay({ client }: { client: ChatClient }) {
  const state = useChatState(client);
  const seenOpen = useRef(new Set<number>());
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  state.polls.forEach((p) => p.status === 'open' && seenOpen.current.add(p.id));
  const poll = currentPoll(state.polls, seenOpen.current, dismissed);
  if (!poll) return null;
  const error = state.error && POLL_ERRORS.includes(state.error.code) ? state.error.message : null;
  return (
    <div className="absolute left-3 top-3 z-30 w-[min(20rem,calc(100%-1.5rem))]">
      <PollCard
        poll={poll}
        voting={state.voting.includes(poll.id)}
        error={error}
        onVote={(option) => client.vote(poll.id, option)}
        onDismiss={() => setDismissed((d) => new Set(d).add(dismissKey(poll)))}
      />
    </div>
  );
}
