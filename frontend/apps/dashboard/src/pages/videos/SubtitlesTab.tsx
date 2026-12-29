/**
 * Caption tracks: upload SRT/WebVTT or write by hand, pick the default track, turn tracks on and
 * off, and edit cues.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import EditRounded from '@mui/icons-material/EditRounded';
import UploadFileRounded from '@mui/icons-material/UploadFileRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Radio from '@mui/material/Radio';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { Badge, Button, Dialog, ErrorState, SkeletonText, useToast } from '@vaultstream/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { VideoDetail } from '../../lib/api';
import {
  formatTimecode,
  parseTimecode,
  useCreateSubtitle,
  useDeleteSubtitle,
  useSubtitle,
  useSubtitles,
  useUpdateSubtitle,
  useUploadSubtitle,
  type Subtitle,
} from '../../lib/playback';

const SOURCE_LABEL: Record<Subtitle['source'], string> = {
  upload: 'Uploaded',
  manual: 'Written here',
  ai: 'Generated',
};

const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {children}
    </section>
  );
}

// ----------------------------------------------------------------------------- cue editor

interface CueRow {
  key: number;
  start: string;
  end: string;
  text: string;
}

let nextKey = 1;

/** Rows on screen at once: a long lesson has over a thousand captions. */
export const CUES_PER_PAGE = 50;
const pageOf = (index: number) => Math.floor(index / CUES_PER_PAGE);

function CueEditor({
  videoId,
  trackId,
  onClose,
}: {
  videoId: string;
  trackId: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const { data, isPending, isError } = useSubtitle(videoId, trackId);
  const update = useUpdateSubtitle(videoId);
  const [rows, setRows] = useState<CueRow[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / CUES_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const first = current * CUES_PER_PAGE;

  useEffect(() => {
    if (data)
      setRows(
        data.cues.map((c) => ({
          key: nextKey++,
          start: formatTimecode(c.start),
          end: formatTimecode(c.end),
          text: c.text,
        })),
      );
  }, [data]);

  const set = (key: number, changes: Partial<CueRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...changes } : r)));

  const save = () => {
    const cues = [];
    const stop = (index: number, message: string) => {
      setPage(pageOf(index));
      setProblem(message);
    };
    for (const [i, r] of rows.entries()) {
      const start = parseTimecode(r.start);
      const end = parseTimecode(r.end);
      if (start === null || end === null) {
        stop(i, `Caption ${i + 1}: write times as 1:05 or 1:05.250.`);
        return;
      }
      if (end <= start) {
        stop(i, `Caption ${i + 1} must end after it starts.`);
        return;
      }
      if (!r.text.trim()) {
        stop(i, `Caption ${i + 1} has no text.`);
        return;
      }
      cues.push({ start, end, text: r.text.trim() });
    }
    setProblem(null);
    update.mutate(
      { id: trackId, cues },
      {
        onSuccess: () => {
          toast.saved();
          onClose();
        },
        onError: (e) => setProblem(e.message),
      },
    );
  };

  const addRow = () => {
    const last = rows.at(-1);
    const from = last ? (parseTimecode(last.end) ?? 0) : 0;
    setPage(pageOf(rows.length));
    setRows((rs) => [
      ...rs,
      { key: nextKey++, start: formatTimecode(from), end: formatTimecode(from + 3), text: '' },
    ]);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="md"
      title={data ? `Edit “${data.label}”` : 'Edit captions'}
      description="Times are minutes:seconds, with optional milliseconds (1:05.250)."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={update.isPending} disabled={!data} onClick={save}>
            Save captions
          </Button>
        </>
      }
    >
      {isPending ? (
        <SkeletonText lines={6} />
      ) : isError ? (
        <ErrorState />
      ) : (
        <div className="grid gap-2">
          {rows.slice(first, first + CUES_PER_PAGE).map((r, offset) => {
            const i = first + offset;
            return (
              <div
                key={r.key}
                className="grid grid-cols-[6.5rem_6.5rem_1fr_auto] items-start gap-2"
              >
                <TextField
                  size="small"
                  value={r.start}
                  onChange={(e) => set(r.key, { start: e.target.value })}
                  slotProps={{ htmlInput: { 'aria-label': `Caption ${i + 1} start` } }}
                />
                <TextField
                  size="small"
                  value={r.end}
                  onChange={(e) => set(r.key, { end: e.target.value })}
                  slotProps={{ htmlInput: { 'aria-label': `Caption ${i + 1} end` } }}
                />
                <TextField
                  size="small"
                  multiline
                  value={r.text}
                  onChange={(e) => set(r.key, { text: e.target.value.slice(0, 500) })}
                  slotProps={{ htmlInput: { 'aria-label': `Caption ${i + 1} text` } }}
                />
                <IconButton
                  aria-label={`Remove caption ${i + 1}`}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  <DeleteOutlineRounded fontSize="small" />
                </IconButton>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" startIcon={<AddRounded />} onClick={addRow}>
              Add caption
            </Button>
            {pages > 1 ? (
              <>
                <span className="flex-1" />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  Previous
                </Button>
                <span className="text-sm text-text-muted">
                  Page {current + 1} of {pages}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={current === pages - 1}
                  onClick={() => setPage(current + 1)}
                >
                  Next
                </Button>
              </>
            ) : null}
          </div>
          {problem ? <Alert severity="error">{problem}</Alert> : null}
        </div>
      )}
    </Dialog>
  );
}

// ----------------------------------------------------------------------------- adding tracks

function AddTrack({ videoId, onWritten }: { videoId: string; onWritten: (id: number) => void }) {
  const toast = useToast();
  const [language, setLanguage] = useState('');
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const upload = useUploadSubtitle(videoId);
  const create = useCreateSubtitle(videoId);
  const [problem, setProblem] = useState<string | null>(null);

  const langOk = LANGUAGE.test(language.trim());
  const reset = () => {
    setLanguage('');
    setLabel('');
    setFile(null);
    if (fileInput.current) fileInput.current.value = '';
  };
  const onError = (e: Error) => setProblem(e.message);

  return (
    <Section title="Add captions">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          size="small"
          label="Language code"
          placeholder="en, hi, pt-BR"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          error={!!language && !langOk}
          helperText={language && !langOk ? 'Use a code like en or pt-BR.' : ' '}
        />
        <TextField
          size="small"
          label="Name shown to viewers"
          placeholder="English"
          value={label}
          onChange={(e) => setLabel(e.target.value.slice(0, 60))}
          helperText=" "
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept=".srt,.vtt,text/vtt,application/x-subrip"
          aria-label="Caption file"
          className="max-w-full text-sm"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button
          size="sm"
          startIcon={<UploadFileRounded />}
          disabled={!langOk || !file}
          loading={upload.isPending}
          onClick={() => {
            setProblem(null);
            upload.mutate(
              { language: language.trim(), label: label.trim(), file: file! },
              {
                onSuccess: (track) => {
                  toast.success(`${track.cue_count} captions added.`);
                  reset();
                },
                onError,
              },
            );
          }}
        >
          Upload
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          startIcon={<EditRounded />}
          disabled={!langOk}
          loading={create.isPending}
          onClick={() => {
            setProblem(null);
            create.mutate(
              { language: language.trim(), label: label.trim(), cues: [] },
              {
                onSuccess: (track) => {
                  reset();
                  onWritten(track.id);
                },
                onError,
              },
            );
          }}
        >
          Write by hand
        </Button>
      </div>
      <p className="text-xs text-text-muted">SRT or WebVTT, up to 2 MB.</p>
      {problem ? <Alert severity="error">{problem}</Alert> : null}
    </Section>
  );
}

// ----------------------------------------------------------------------------- tab

export function SubtitlesTab({ video, canEdit }: { video: VideoDetail; canEdit: boolean }) {
  const toast = useToast();
  const { data, isPending, isError, refetch } = useSubtitles(video.id);
  const update = useUpdateSubtitle(video.id);
  const remove = useDeleteSubtitle(video.id);
  const [editing, setEditing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Subtitle | null>(null);

  if (isPending) return <SkeletonText lines={5} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  const change = (track: Subtitle, changes: { enabled?: boolean; is_default?: boolean }) =>
    update.mutate(
      { id: track.id, ...changes },
      { onSuccess: () => toast.saved(), onError: (e) => toast.error(e.message) },
    );

  return (
    <div className="grid gap-6">
      <Section title="Tracks">
        {data.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-text-muted">
            No captions yet.
          </p>
        ) : (
          <ul className="grid gap-2" aria-label="Caption tracks">
            {data.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3"
              >
                <Radio
                  checked={t.is_default}
                  disabled={!canEdit || t.status !== 'ready'}
                  onChange={() => change(t, { is_default: true })}
                  slotProps={{ input: { 'aria-label': `Make ${t.label} the default` } }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-text">
                    {t.label}{' '}
                    <span className="font-mono text-xs text-text-muted">{t.language}</span>
                  </p>
                  <p className="text-xs text-text-muted">
                    {SOURCE_LABEL[t.source]} · {t.cue_count} caption{t.cue_count === 1 ? '' : 's'}
                    {t.is_default ? ' · Default' : ''}
                  </p>
                  {t.status === 'failed' ? (
                    <p className="text-xs text-danger-strong">{t.error_message}</p>
                  ) : null}
                </div>
                {t.status === 'processing' ? (
                  <Badge tone="warning" label="Generating" />
                ) : t.status === 'failed' ? (
                  <Badge tone="danger" label="Failed" />
                ) : null}
                <Switch
                  checked={t.enabled}
                  disabled={!canEdit || t.status !== 'ready'}
                  onChange={(e) => change(t, { enabled: e.target.checked })}
                  slotProps={{ input: { 'aria-label': `Show ${t.label} to viewers` } }}
                />
                {canEdit ? (
                  <>
                    <IconButton
                      aria-label={`Edit ${t.label}`}
                      disabled={t.status !== 'ready'}
                      onClick={() => setEditing(t.id)}
                    >
                      <EditRounded fontSize="small" />
                    </IconButton>
                    <IconButton aria-label={`Delete ${t.label}`} onClick={() => setDeleting(t)}>
                      <DeleteOutlineRounded fontSize="small" />
                    </IconButton>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {canEdit ? <AddTrack videoId={video.id} onWritten={setEditing} /> : null}
      {editing !== null ? (
        <CueEditor videoId={video.id} trackId={editing} onClose={() => setEditing(null)} />
      ) : null}
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        maxWidth="xs"
        title="Delete these captions?"
        description={deleting ? `“${deleting.label}” is removed from the player.` : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                deleting &&
                remove.mutate(deleting.id, {
                  onSuccess: () => toast.success('Captions deleted.'),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setDeleting(null),
                })
              }
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}
