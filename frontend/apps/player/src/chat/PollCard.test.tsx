import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ChatPoll } from './client';
import { PollCard } from './PollCard';
import { currentPoll, dismissKey } from './polls';

function poll(overrides: Partial<ChatPoll> = {}): ChatPoll {
  return {
    id: 1,
    kind: 'poll',
    question: 'Which topic next?',
    options: ['Indexes', 'Joins', 'Views'],
    status: 'open',
    revealed: false,
    results: { counts: [1, 3, 0], total: 4 },
    totalVotes: 4,
    correctOption: null,
    openedAt: '2026-12-04T10:00:00Z',
    closedAt: null,
    myVote: null,
    ...overrides,
  };
}

describe('PollCard', () => {
  it('lets the viewer vote, once', () => {
    const onVote = vi.fn();
    render(<PollCard poll={poll()} onVote={onVote} onDismiss={vi.fn()} />);
    expect(screen.getByRole('region', { name: /Poll: Which topic next\?/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Joins' }));
    expect(onVote).toHaveBeenCalledWith(1);
  });

  it('shows results as bars after voting', () => {
    render(<PollCard poll={poll({ myVote: 1 })} onVote={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Joins' })).not.toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText(/Your answer/)).toBeInTheDocument();
    expect(screen.getByText(/Thanks for voting\. 4 votes\./)).toBeInTheDocument();
  });

  it('keeps a quiz’s answer hidden until it is revealed, then marks it', () => {
    const quiz = poll({ kind: 'quiz', myVote: 0, results: null, correctOption: null });
    const { rerender } = render(<PollCard poll={quiz} onVote={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.getByText(/The host will reveal the right one/)).toBeInTheDocument();
    expect(screen.queryByText(/Correct/)).not.toBeInTheDocument();

    rerender(
      <PollCard
        poll={{
          ...quiz,
          status: 'closed',
          revealed: true,
          correctOption: 1,
          results: { counts: [2, 6, 0], total: 8 },
        }}
        onVote={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    const right = screen.getByText(/Joins/).closest('li');
    expect(right).toHaveAttribute('data-correct', 'true');
    expect(screen.getByText(/Not quite this time/)).toBeInTheDocument();
  });

  it('renders text, never markup', () => {
    const { container } = render(
      <PollCard
        poll={poll({ question: '<img src=x onerror=alert(1)>' })}
        onVote={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  });

  it('can be hidden', () => {
    const onDismiss = vi.fn();
    render(<PollCard poll={poll()} onVote={vi.fn()} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide poll' }));
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe('currentPoll', () => {
  it('picks the newest open poll, then a closed one the viewer took part in', () => {
    const old = poll({ id: 1, status: 'closed' });
    const open = poll({ id: 2 });
    expect(currentPoll([old, open], new Set(), new Set())?.id).toBe(2);
    // An old closed poll from before the viewer arrived stays hidden.
    expect(currentPoll([old], new Set(), new Set())).toBeNull();
    expect(currentPoll([old], new Set([1]), new Set())?.id).toBe(1);
    // Hidden until it changes: a reveal brings it back.
    const quiz = poll({ id: 3, kind: 'quiz', status: 'closed', myVote: 0 });
    const hidden = new Set([dismissKey(quiz)]);
    expect(currentPoll([quiz], new Set(), hidden)).toBeNull();
    expect(currentPoll([{ ...quiz, revealed: true }], new Set(), hidden)?.id).toBe(3);
  });
});
