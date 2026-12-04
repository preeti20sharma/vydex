/**
 * Stream settings (explicit Save, PATCH with only the changed fields) and deleting the stream.
 * Latency, DVR and recording are locked while live; the API answers 409 `stream_live` if they
 * change anyway (the stream went live meanwhile).
 */
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Button, Card, CardHeader, useToast } from '@vaultstream/ui';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ApiError } from '../../lib/api';
import {
  liveErrorMessage,
  useDeleteStream,
  useUpdateStream,
  type LiveAccess,
  type LiveStream,
} from '../../lib/live';
import { usePlayerProfiles, useWatermarkTemplates } from '../../lib/playback';
import { StreamFields } from './StreamFields';
import {
  changesBody,
  formFromStream,
  mapFieldErrors,
  validateStream,
  type StreamForm,
  type StreamFormErrors,
} from './streamForm';

export function SettingsTab({
  stream,
  access,
  canManage,
}: {
  stream: LiveStream;
  access: LiveAccess;
  canManage: boolean;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const update = useUpdateStream(stream.id);
  const remove = useDeleteStream();
  const profiles = usePlayerProfiles();
  const templates = useWatermarkTemplates();
  const [form, setForm] = useState<StreamForm>(() => formFromStream(stream));
  const [errors, setErrors] = useState<StreamFormErrors>({});
  const [deleting, setDeleting] = useState(false);
  const live = stream.status === 'live';

  // A saved stream or a status change resets the form; viewer-count updates don't.
  useEffect(() => {
    setForm(formFromStream(stream));
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream.updated_at, stream.status]);

  const changes = useMemo(() => changesBody(form, stream), [form, stream]);
  const dirty = Object.keys(changes).length > 0;

  const set = (patch: Partial<StreamForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) delete next[k as keyof StreamForm];
      return next;
    });
    update.reset();
  };

  const save = () => {
    const found = validateStream(form);
    // An unchanged past schedule is not the user's doing; only check a schedule they touched.
    if (found.scheduledAt && !('scheduled_at' in changes)) delete found.scheduledAt;
    setErrors(found);
    if (Object.keys(found).length || !dirty) return;
    update.mutate(changes, {
      onSuccess: () => toast.success('Stream settings saved.'),
      onError: (error) => {
        if (error instanceof ApiError) setErrors(mapFieldErrors(error.fieldErrors()));
      },
    });
  };

  const general =
    update.error &&
    !(update.error instanceof ApiError && Object.keys(update.error.fieldErrors()).length)
      ? liveErrorMessage(update.error)
      : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader
          title="Stream settings"
          description="Changes apply to new viewers at once. Latency, DVR and recording apply from the next broadcast."
        />
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {live ? (
            <Alert severity="info">
              The stream is live, so latency, DVR and recording are locked until it ends.
            </Alert>
          ) : null}
          {general ? (
            <Alert severity="error" role="alert">
              {general}
            </Alert>
          ) : null}
          <fieldset disabled={!canManage} className="m-0 grid gap-5 border-0 p-0">
            <StreamFields
              form={form}
              errors={errors}
              set={set}
              access={access}
              locked={live}
              advanced
            >
              <TextField
                label="Allowed domains"
                value={form.domains}
                onChange={(e) => set({ domains: e.target.value })}
                error={!!errors.domains}
                helperText={
                  errors.domains ??
                  'Sites that may embed the stream, such as example.com, *.example.org. Empty: your account whitelist or the OTP decides.'
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  select
                  label="Player"
                  slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                  value={form.player == null ? '' : String(form.player)}
                  onChange={(e) => set({ player: e.target.value ? Number(e.target.value) : null })}
                  error={!!errors.player}
                  helperText={errors.player}
                >
                  <MenuItem value="">Default player</MenuItem>
                  {(profiles.data ?? []).map((p) => (
                    <MenuItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  label="Watermark template"
                  slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                  value={form.watermarkTemplate == null ? '' : String(form.watermarkTemplate)}
                  onChange={(e) =>
                    set({ watermarkTemplate: e.target.value ? Number(e.target.value) : null })
                  }
                  error={!!errors.watermarkTemplate}
                  helperText={
                    errors.watermarkTemplate ?? 'Or pass a watermark in each OTP request.'
                  }
                >
                  <MenuItem value="">None</MenuItem>
                  {(templates.data ?? []).map((t) => (
                    <MenuItem key={t.id} value={String(t.id)}>
                      {t.name}
                    </MenuItem>
                  ))}
                </TextField>
              </div>
            </StreamFields>
          </fieldset>
          {canManage ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                disabled={!dirty || update.isPending}
                onClick={() => {
                  setForm(formFromStream(stream));
                  setErrors({});
                  update.reset();
                }}
              >
                Discard
              </Button>
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save changes
              </Button>
            </div>
          ) : null}
        </form>
      </Card>
      {canManage ? (
        <Card className="self-start">
          <CardHeader
            title="Delete stream"
            description="Removes the stream, its key and its live segments. Recordings stay in your library."
          />
          <Button variant="destructive" onClick={() => setDeleting(true)} disabled={live}>
            Delete stream
          </Button>
          {live ? (
            <p className="mt-2 text-xs text-text-muted">Stop the stream before deleting it.</p>
          ) : null}
          <ConfirmDialog
            open={deleting}
            onClose={() => {
              setDeleting(false);
              remove.reset();
            }}
            title={`Delete “${stream.title}”?`}
            description="Embeds stop working and the key can’t be used again. This can’t be undone."
            confirmLabel="Delete stream"
            variant="destructive"
            loading={remove.isPending}
            error={remove.error ? liveErrorMessage(remove.error) : null}
            onConfirm={() =>
              remove.mutate(stream.id, {
                onSuccess: () => {
                  toast.success('Stream deleted.');
                  navigate('/live?tab=past');
                },
              })
            }
          />
        </Card>
      ) : null}
    </div>
  );
}
