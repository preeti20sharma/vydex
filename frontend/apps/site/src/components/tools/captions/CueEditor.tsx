'use client';

import AddRounded from '@mui/icons-material/AddRounded';
import ClosedCaptionRounded from '@mui/icons-material/ClosedCaptionRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import IconButton from '@mui/material/IconButton';
import { Button, EmptyState, SkeletonText } from '@vaultstream/ui';
import { useEffect, useId, useState } from 'react';

import { cueId, formatTimestamp, parseTimestamp, type Cue } from '@/lib/tools/captions';

const inputClass =
  'w-full rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-text transition-colors focus:border-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[invalid=true]:border-danger';

/** A timestamp field that accepts free typing and commits a valid time on blur or Enter. */
function TimeField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (seconds: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(() => formatTimestamp(value, 'vtt'));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setDraft(formatTimestamp(value, 'vtt'));
    setInvalid(false);
  }, [value]);

  const commit = () => {
    const parsed = parseTimestamp(draft);
    if (parsed === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (parsed !== value) onCommit(parsed);
    else setDraft(formatTimestamp(value, 'vtt'));
  };

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-text-muted">
        {label}
      </label>
      <input
        id={id}
        value={draft}
        inputMode="decimal"
        spellCheck={false}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className={`${inputClass} font-mono tabular-nums`}
      />
      {invalid ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger-strong">
          Use hh:mm:ss.mmm
        </p>
      ) : null}
    </div>
  );
}

/**
 * Editable list of caption cues. Empty, loading (first results pending) and populated states;
 * errors are shown by the parent next to the action that failed.
 */
export function CueEditor({
  cues,
  onChange,
  loading,
}: {
  cues: Cue[];
  onChange: (cues: Cue[]) => void;
  loading: boolean;
}) {
  const update = (id: string, patch: Partial<Cue>) =>
    onChange(cues.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const add = () => {
    const last = cues[cues.length - 1];
    const start = last ? last.end : 0;
    onChange([...cues, { id: cueId(), start, end: start + 2, text: '' }]);
  };

  if (cues.length === 0) {
    if (loading)
      return (
        <div aria-busy="true" aria-label="Waiting for the first captions" className="py-4">
          <SkeletonText lines={4} />
        </div>
      );
    return (
      <EmptyState
        compact
        icon={<ClosedCaptionRounded />}
        title="No captions yet"
        description="Generate captions from a file, or add cues by hand."
        action={
          <Button variant="outline" size="sm" startIcon={<AddRounded />} onClick={add}>
            Add a cue
          </Button>
        }
      />
    );
  }

  return (
    <div>
      <ol className="flex flex-col gap-3" aria-label="Caption cues">
        {cues.map((cue, i) => (
          <li
            key={cue.id}
            className="grid gap-3 rounded-xl border border-border bg-bg p-3 sm:grid-cols-[2rem_9rem_9rem_minmax(0,1fr)_auto] sm:items-start"
          >
            <span className="pt-1 text-sm font-semibold tabular-nums text-text-muted sm:pt-7">
              {i + 1}
            </span>
            <TimeField
              label="Start"
              value={cue.start}
              onCommit={(start) => update(cue.id, { start })}
            />
            <TimeField label="End" value={cue.end} onCommit={(end) => update(cue.id, { end })} />
            <div className="min-w-0">
              <label
                htmlFor={`${cue.id}-text`}
                className="mb-1 block text-xs font-medium text-text-muted"
              >
                Text
              </label>
              <textarea
                id={`${cue.id}-text`}
                value={cue.text}
                rows={Math.min(3, Math.max(1, cue.text.split('\n').length))}
                onChange={(e) => update(cue.id, { text: e.target.value })}
                className={`${inputClass} resize-y`}
              />
            </div>
            <div className="sm:pt-6">
              <IconButton
                aria-label={`Delete cue ${i + 1}`}
                onClick={() => onChange(cues.filter((c) => c.id !== cue.id))}
              >
                <DeleteOutlineRounded fontSize="small" />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
      {loading ? (
        <p className="mt-3 text-sm text-text-muted" aria-live="polite">
          More captions are on the way…
        </p>
      ) : (
        <Button variant="ghost" size="sm" startIcon={<AddRounded />} onClick={add} sx={{ mt: 2 }}>
          Add a cue
        </Button>
      )}
    </div>
  );
}
