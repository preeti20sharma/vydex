/** Chapter list editor: times as m:ss or h:mm:ss, saved in time order with one PUT. */
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import { Button, ErrorState, SkeletonText, useToast } from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import type { VideoDetail } from '../../lib/api';
import { formatTimecode, parseTimecode, useChapters, useSaveChapters } from '../../lib/playback';

interface Row {
  key: number;
  start: string;
  title: string;
}

let nextKey = 1;
const row = (start: string, title: string): Row => ({ key: nextKey++, start, title });

export function ChaptersTab({ video, canEdit }: { video: VideoDetail; canEdit: boolean }) {
  const toast = useToast();
  const { data, isPending, isError, refetch } = useChapters(video.id);
  const save = useSaveChapters(video.id);
  const [rows, setRows] = useState<Row[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (data && !dirty) setRows(data.map((c) => row(formatTimecode(c.start), c.title)));
  }, [data, dirty]);

  if (isPending) return <SkeletonText lines={4} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  const update = (key: number, changes: Partial<Row>) => {
    setDirty(true);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  };

  const submit = () => {
    const chapters: { start: number; title: string }[] = [];
    for (const [i, r] of rows.entries()) {
      const start = parseTimecode(r.start);
      if (start === null) {
        setProblem(`Chapter ${i + 1}: write the time as 1:30 or 1:02:30.`);
        return;
      }
      if (!r.title.trim()) {
        setProblem(`Chapter ${i + 1} needs a title.`);
        return;
      }
      if (video.duration && start >= video.duration) {
        setProblem(`“${r.title.trim()}” starts after the video ends.`);
        return;
      }
      chapters.push({ start, title: r.title.trim() });
    }
    chapters.sort((a, b) => a.start - b.start);
    setProblem(null);
    save.mutate(chapters, {
      onSuccess: (saved) => {
        setDirty(false);
        setRows(saved.map((c) => row(formatTimecode(c.start), c.title)));
        toast.saved();
      },
      onError: (e) => setProblem(e.message),
    });
  };

  return (
    <div className="grid gap-4">
      <p className="text-sm text-text-muted">
        Chapters show on the progress bar and in the player’s chapter list. The first one usually
        starts at 0:00.
      </p>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-text-muted">
          No chapters yet.
        </p>
      ) : (
        <ol className="grid gap-2" aria-label="Chapters">
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-[7rem_1fr_auto] items-start gap-2">
              <TextField
                size="small"
                label="Starts at"
                value={r.start}
                disabled={!canEdit}
                onChange={(e) => update(r.key, { start: e.target.value })}
                slotProps={{ htmlInput: { 'aria-label': `Chapter ${i + 1} start` } }}
              />
              <TextField
                size="small"
                label="Title"
                value={r.title}
                disabled={!canEdit}
                onChange={(e) => update(r.key, { title: e.target.value.slice(0, 100) })}
                slotProps={{ htmlInput: { 'aria-label': `Chapter ${i + 1} title` } }}
              />
              {canEdit ? (
                <IconButton
                  aria-label={`Remove chapter ${i + 1}`}
                  onClick={() => {
                    setDirty(true);
                    setRows((rs) => rs.filter((x) => x.key !== r.key));
                  }}
                >
                  <DeleteOutlineRounded fontSize="small" />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {problem ? <Alert severity="error">{problem}</Alert> : null}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            startIcon={<AddRounded />}
            disabled={rows.length >= 200}
            onClick={() => {
              setDirty(true);
              setRows((rs) => [...rs, row(rs.length ? '' : '0:00', '')]);
            }}
          >
            Add chapter
          </Button>
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={submit}>
            Save chapters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
