/**
 * Create a stream: title, chat, DVR, recording, latency and an optional schedule. On success the
 * dialog shows the stream key and ingest URLs once, then links to the stream.
 */
import Alert from '@mui/material/Alert';
import { Button, Dialog } from '@vaultstream/ui';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { ApiError } from '../../lib/api';
import { useCreateStream, type CreatedStream, type LiveAccess } from '../../lib/live';
import { IngestDetails } from './IngestDetails';
import { StreamFields } from './StreamFields';
import {
  createBody,
  defaultForm,
  mapFieldErrors,
  validateStream,
  type StreamForm,
  type StreamFormErrors,
} from './streamForm';

export function CreateStreamDialog({
  open,
  access,
  onClose,
}: {
  open: boolean;
  access: LiveAccess;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const create = useCreateStream();
  const [form, setForm] = useState<StreamForm>(() => defaultForm(access));
  const [errors, setErrors] = useState<StreamFormErrors>({});
  const [created, setCreated] = useState<CreatedStream | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm(defaultForm(access));
    setErrors({});
    setCreated(null);
    create.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (changes: Partial<StreamForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(changes)) delete next[k as keyof StreamForm];
      return next;
    });
  };

  const submit = () => {
    const found = validateStream(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    create.mutate(createBody(form), {
      onSuccess: setCreated,
      onError: (error) => {
        if (error instanceof ApiError) setErrors(mapFieldErrors(error.fieldErrors()));
      },
    });
  };

  const general =
    create.error instanceof ApiError && !Object.keys(create.error.fieldErrors()).length
      ? create.error.message
      : create.error && !(create.error instanceof ApiError)
        ? 'Something went wrong. Please try again.'
        : null;

  if (created) {
    const { stream } = created;
    return (
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="sm"
        title="Stream created"
        description={`Point your encoder at these settings to go live with “${stream.title}”.`}
        actions={
          <>
            <Button variant="ghost" onClick={onClose}>
              Done
            </Button>
            <Button
              onClick={() => {
                onClose();
                navigate(`/live/${stream.id}`);
              }}
            >
              Open stream
            </Button>
          </>
        }
      >
        <IngestDetails ingest={created.ingest} revealedKey={created.stream_key} />
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      title="Create a live stream"
      description="Viewers watch through the same OTP, domain and watermark protection as your videos."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} onClick={submit}>
            {form.schedule ? 'Schedule stream' : 'Create stream'}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 pt-1"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {general ? <Alert severity="error">{general}</Alert> : null}
        <StreamFields form={form} errors={errors} set={set} access={access} />
      </form>
    </Dialog>
  );
}
