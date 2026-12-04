/** Which poll card to show, kept apart from the components. */
import type { ChatPoll } from './client';

/** Error codes that belong to a vote, shown on the poll card. */
export const POLL_ERRORS = [
  'poll_not_found',
  'poll_closed',
  'invalid_option',
  'already_voted',
  'invalid_vote',
];

/** The poll card the viewer should see now, if any: the newest open one, else one just closed. */
export function currentPoll(
  polls: ChatPoll[],
  seenOpen: Set<number>,
  dismissed: Set<string>,
): ChatPoll | null {
  const visible = polls.filter(
    (p) =>
      !dismissed.has(dismissKey(p)) &&
      (p.status === 'open' || (p.status === 'closed' && (seenOpen.has(p.id) || p.myVote !== null))),
  );
  const open = visible.filter((p) => p.status === 'open');
  const pick = (list: ChatPoll[]) => list[list.length - 1] ?? null;
  return pick(open) ?? pick(visible);
}

/** A reveal or a close brings a hidden card back. */
export function dismissKey(poll: ChatPoll): string {
  return `${poll.id}:${poll.status}:${poll.revealed ? 1 : 0}`;
}
