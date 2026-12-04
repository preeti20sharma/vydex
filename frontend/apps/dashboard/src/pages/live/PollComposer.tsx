/**
 * Polls and quizzes: write a draft, open it to viewers, close it, reveal a quiz's answer, delete.
 * Results come in live over the moderator socket (merged into the cached list) and by polling
 * while a poll is open.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Radio from '@mui/material/Radio';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  SegmentedControl,
  Skeleton,
  useToast,
} from '@vaultstream/ui';
import { useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import {
  liveErrorMessage,
  useCreatePoll,
  useDeletePoll,
  usePollAction,
  usePolls,
  type LiveAccess,
  type Poll,
  type PollAction,
  type PollKind,
} from '../../lib/live';
import { FeatureHint } from './parts';

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const QUESTION_MAX = 200;
const OPTION_MAX = 100;

interface Draft {
  kind: PollKind;
  question: string;
  options: string[];
  correct: number | null;
}

const EMPTY_DRAFT: Draft = { kind: 'poll', question: '', options: ['', ''], correct: null };

function validate(draft: Draft): string | null {
  if (!draft.question.trim()) return 'Write the question.';
  const filled = draft.options.filter((o) => o.trim());
  if (filled.length < MIN_OPTIONS) return 'Give at least two answers.';
  if (filled.length !== draft.options.length)
    return 'Fill in every answer or remove the empty ones.';
  if (draft.kind === 'quiz' && draft.correct === null) return 'Mark the right answer.';
  return null;
}

function Composer({ streamId, disabled }: { streamId: string; disabled: boolean }) {
  const toast = useToast();
  const create = useCreatePoll(streamId);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  };

  const submit = () => {
    const problem = validate(draft);
    setError(problem);
    if (problem) return;
    create.mutate(
      {
        kind: draft.kind,
        question: draft.question.trim(),
        options: draft.options.map((o) => o.trim()),
        ...(draft.kind === 'quiz' ? { correct_option: draft.correct } : {}),
      },
      {
        onSuccess: () => {
          toast.success(
            draft.kind === 'quiz' ? 'Quiz saved as a draft.' : 'Poll saved as a draft.',
          );
          setDraft({ ...EMPTY_DRAFT, kind: draft.kind });
        },
        onError: (e) =>
          setError(
            e instanceof ApiError
              ? (Object.values(e.fieldErrors())[0] ?? liveErrorMessage(e))
              : liveErrorMessage(e),
          ),
      },
    );
  };

  return (
    <Card className="self-start">
      <CardHeader
        title="New poll or quiz"
        description="Saved as a draft. Open it when you want viewers to answer."
        action={
          <SegmentedControl
            aria-label="Kind"
            size="sm"
            value={draft.kind}
            onChange={(kind) => set({ kind, correct: kind === 'quiz' ? draft.correct : null })}
            options={[
              { value: 'poll', label: 'Poll' },
              { value: 'quiz', label: 'Quiz' },
            ]}
          />
        }
      />
      <form
        className="grid gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={disabled} className="m-0 grid gap-3 border-0 p-0">
          <TextField
            label="Question"
            value={draft.question}
            onChange={(e) => set({ question: e.target.value.slice(0, QUESTION_MAX) })}
            placeholder="Which topic should we cover next?"
          />
          <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className="mb-1 text-sm font-medium text-text">
              Answers{draft.kind === 'quiz' ? ' (mark the right one)' : ''}
            </legend>
            {draft.options.map((option, i) => (
              <div key={i} className="flex items-center gap-1">
                {draft.kind === 'quiz' ? (
                  <Radio
                    size="small"
                    checked={draft.correct === i}
                    onChange={() => set({ correct: i })}
                    slotProps={{ input: { 'aria-label': `Answer ${i + 1} is right` } }}
                  />
                ) : null}
                <TextField
                  size="small"
                  fullWidth
                  label={`Answer ${i + 1}`}
                  value={option}
                  onChange={(e) =>
                    set({
                      options: draft.options.map((o, j) =>
                        j === i ? e.target.value.slice(0, OPTION_MAX) : o,
                      ),
                    })
                  }
                />
                {draft.options.length > MIN_OPTIONS ? (
                  <IconButton
                    size="small"
                    aria-label={`Remove answer ${i + 1}`}
                    onClick={() =>
                      set({
                        options: draft.options.filter((_, j) => j !== i),
                        correct:
                          draft.correct === null || draft.correct === i
                            ? null
                            : draft.correct > i
                              ? draft.correct - 1
                              : draft.correct,
                      })
                    }
                  >
                    <CloseRounded fontSize="small" />
                  </IconButton>
                ) : null}
              </div>
            ))}
            {draft.options.length < MAX_OPTIONS ? (
              <Button
                variant="ghost"
                size="sm"
                startIcon={<AddRounded />}
                onClick={() => set({ options: [...draft.options, ''] })}
                className="justify-self-start"
              >
                Add answer
              </Button>
            ) : null}
          </fieldset>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Button type="submit" loading={create.isPending} className="justify-self-end">
            Save draft
          </Button>
        </fieldset>
      </form>
    </Card>
  );
}

const STATUS_TONE = { draft: 'neutral', open: 'success', closed: 'neutral' } as const;
const STATUS_TEXT = { draft: 'Draft', open: 'Open', closed: 'Closed' } as const;

export function PollResults({ poll }: { poll: Poll }) {
  const counts = poll.results?.counts ?? [];
  const total = poll.results?.total ?? 0;
  return (
    <ol className="m-0 grid list-none gap-2 p-0" aria-label={`Results for ${poll.question}`}>
      {poll.options.map((option, i) => {
        const count = counts[i] ?? 0;
        const pct = total ? Math.round((count / total) * 100) : 0;
        const correct = poll.kind === 'quiz' && poll.correct_option === i;
        return (
          <li key={i} className="grid gap-1">
            <span className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-1.5 text-text">
                {correct ? (
                  <CheckCircleRounded
                    fontSize="small"
                    className="text-success-strong"
                    titleAccess="Right answer"
                  />
                ) : null}
                <span className="truncate">{option}</span>
              </span>
              <span className="shrink-0 tabular-nums text-text-muted">
                {formatNumber(count)} · {pct}%
              </span>
            </span>
            <span
              className="block h-2 overflow-hidden rounded-full bg-border"
              role="meter"
              aria-label={option}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <span
                className={`block h-full rounded-full ${correct ? 'bg-success' : 'bg-primary'}`}
                style={{ width: `${pct}%` }}
              />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PollCard({
  poll,
  canManage,
  busy,
  onAction,
  onDelete,
}: {
  poll: Poll;
  canManage: boolean;
  busy: boolean;
  onAction: (action: PollAction) => void;
  onDelete: () => void;
}) {
  const quiz = poll.kind === 'quiz';
  return (
    <Card padding="md">
      <section aria-label={poll.question} className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="grid gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={quiz ? 'accent' : 'primary'} label={quiz ? 'Quiz' : 'Poll'} />
              <Badge
                tone={STATUS_TONE[poll.status ?? 'draft']}
                label={STATUS_TEXT[poll.status ?? 'draft']}
              />
              {quiz && poll.revealed ? <Badge tone="success" label="Answer revealed" /> : null}
            </span>
            <h3 className="m-0 font-heading text-base font-semibold text-text">{poll.question}</h3>
          </div>
          <span className="text-sm tabular-nums text-text-muted">
            {formatNumber(poll.results?.total ?? 0)} votes
          </span>
        </div>
        <PollResults poll={poll} />
        {canManage ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onDelete} disabled={busy}>
              Delete
            </Button>
            {poll.status === 'draft' ? (
              <Button size="sm" onClick={() => onAction('open')} disabled={busy}>
                Open to viewers
              </Button>
            ) : null}
            {poll.status === 'open' ? (
              <Button size="sm" variant="outline" onClick={() => onAction('close')} disabled={busy}>
                Close
              </Button>
            ) : null}
            {quiz && poll.status === 'closed' && !poll.revealed ? (
              <Button size="sm" onClick={() => onAction('reveal')} disabled={busy}>
                Reveal answer
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>
    </Card>
  );
}

export function PollComposer({
  streamId,
  access,
  canManage,
}: {
  streamId: string;
  access: LiveAccess;
  canManage: boolean;
}) {
  const toast = useToast();
  const allowed = access.features.polls !== false;
  const polls = usePolls(streamId, allowed);
  const action = usePollAction(streamId);
  const remove = useDeletePoll(streamId);
  const [deleting, setDeleting] = useState<Poll | null>(null);

  if (!allowed) {
    return (
      <Card>
        <EmptyState
          compact
          title="Polls and quizzes aren’t in your live plan"
          description={<FeatureHint feature="polls" access={access} />}
        />
      </Card>
    );
  }

  const list = polls.data ?? [];
  const ordered = [...list].sort((a, b) => {
    const rank = { open: 0, draft: 1, closed: 2 } as const;
    return rank[a.status ?? 'draft'] - rank[b.status ?? 'draft'] || b.id - a.id;
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      {canManage ? <Composer streamId={streamId} disabled={false} /> : null}
      <div className="grid content-start gap-4">
        {action.error ? <Alert severity="error">{liveErrorMessage(action.error)}</Alert> : null}
        {polls.isPending ? (
          <Skeleton variant="rounded" height={200} />
        ) : polls.isError ? (
          <ErrorState description={polls.error.message} onRetry={() => void polls.refetch()} />
        ) : ordered.length ? (
          ordered.map((poll) => (
            <PollCard
              key={poll.id}
              poll={poll}
              canManage={canManage}
              busy={action.isPending || remove.isPending}
              onAction={(kind) =>
                action.mutate(
                  { id: poll.id, action: kind },
                  {
                    onSuccess: () =>
                      toast.success(
                        kind === 'open'
                          ? 'Viewers can answer now.'
                          : kind === 'close'
                            ? 'Closed. No more answers.'
                            : 'Answer revealed to viewers.',
                      ),
                  },
                )
              }
              onDelete={() => setDeleting(poll)}
            />
          ))
        ) : (
          <Card>
            <EmptyState
              compact
              title="No polls or quizzes yet"
              description="Ask viewers a question during the stream; results come in live."
            />
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        title="Delete this poll?"
        description="It disappears for viewers too, with its votes."
        confirmLabel="Delete"
        variant="destructive"
        loading={remove.isPending}
        error={remove.error ? liveErrorMessage(remove.error) : null}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success('Poll deleted.');
              setDeleting(null);
            },
          })
        }
      />
    </div>
  );
}
