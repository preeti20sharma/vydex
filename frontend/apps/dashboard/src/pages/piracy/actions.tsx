/** Block, warn and unblock dialogs (Manage security only). */
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Button, Dialog, useToast } from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  useCreateBlock,
  useUnblock,
  useWarn,
  type BlockedEntity,
  type BlockInput,
} from '../../lib/analytics';
import { ApiError } from '../../lib/api';
import { DURATIONS, viewerLabel } from './helpers';

export interface BlockTarget {
  type: BlockInput['type'];
  value: string;
  /** Let the user pick user ID or IP (the Blocks tab's "Block" button). */
  editable?: boolean;
}

export function BlockDialog({
  target,
  onClose,
}: {
  target: BlockTarget | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const create = useCreateBlock();
  const [type, setType] = useState<BlockInput['type']>('user_id');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('24');
  const [valueError, setValueError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setType(target.type);
    setValue(target.value);
    setReason('');
    setDuration(target.type === 'ip' ? '24' : 'forever');
    setValueError(null);
    create.reset();
    // Reset when another target opens the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const noun = type === 'ip' ? 'IP address' : 'user ID';
  const submit = () => {
    const v = value.trim();
    if (!v) {
      setValueError(`Enter the ${noun} to block.`);
      return;
    }
    const hours = DURATIONS.find((d) => d.value === duration)?.hours ?? null;
    create.mutate(
      { type, value: v, reason: reason.trim(), hours },
      {
        onSuccess: () => {
          toast.success(`${type === 'ip' ? 'IP address' : 'User ID'} ${v} blocked.`);
          onClose();
        },
        onError: (error) => {
          if (error instanceof ApiError && (error.code === 'invalid_ip' || error.details.value))
            setValueError(error.details.value?.[0] ?? error.message);
        },
      },
    );
  };
  const general =
    create.error && !valueError ? (create.error as Error).message || 'Blocking failed.' : null;

  return (
    <Dialog
      open={!!target}
      onClose={onClose}
      maxWidth="xs"
      title={`Block this ${noun}?`}
      description="Their sessions stop at the next heartbeat (within about 10 seconds), and new sessions are refused until the block ends."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" loading={create.isPending} onClick={submit}>
            Block {noun}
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
        {target?.editable ? (
          <TextField
            select
            label="Block by"
            value={type}
            onChange={(e) => {
              setType(e.target.value as BlockInput['type']);
              setValueError(null);
            }}
          >
            <MenuItem value="user_id">User ID</MenuItem>
            <MenuItem value="ip">IP address</MenuItem>
          </TextField>
        ) : null}
        <TextField
          label={type === 'ip' ? 'IP address' : 'User ID'}
          value={value}
          autoFocus={!!target?.editable}
          onChange={(e) => {
            setValue(e.target.value.slice(0, 128));
            setValueError(null);
          }}
          error={!!valueError}
          helperText={valueError ?? (type === 'ip' ? 'IPv4 or IPv6.' : 'The userId in the OTP.')}
          slotProps={{ htmlInput: { className: 'font-mono' } }}
        />
        <TextField
          select
          label="Duration"
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
        >
          {DURATIONS.map((d) => (
            <MenuItem key={d.value} value={d.value}>
              {d.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="Reason (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value.slice(0, 300))}
          helperText="Shown to your team in the audit log and the Blocks list."
        />
      </form>
    </Dialog>
  );
}

export function WarnDialog({ viewer, onClose }: { viewer: string | null; onClose: () => void }) {
  const toast = useToast();
  const warn = useWarn();
  const [note, setNote] = useState('');
  useEffect(() => {
    setNote('');
    warn.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer]);
  return (
    <ConfirmDialog
      open={!!viewer}
      onClose={onClose}
      title={`Warn ${viewer ? viewerLabel(viewer) : ''}?`}
      description="This records a warning on the viewer’s timeline for your team. Nothing is sent to the viewer and playback is not affected; contact them through your own channels."
      confirmLabel="Record warning"
      loading={warn.isPending}
      error={warn.error?.message}
      onConfirm={() =>
        viewer &&
        warn.mutate(
          { viewer, note: note.trim() },
          {
            onSuccess: () => {
              toast.success('Warning recorded.');
              onClose();
            },
          },
        )
      }
    >
      <TextField
        label="Note (optional)"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, 300))}
        placeholder="Emailed about sharing their login on 4 Dec."
      />
    </ConfirmDialog>
  );
}

export function UnblockDialog({
  block,
  onClose,
}: {
  block: BlockedEntity | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const unblock = useUnblock();
  useEffect(() => {
    unblock.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block]);
  const noun = block?.type === 'ip' ? 'IP address' : 'user ID';
  return (
    <ConfirmDialog
      open={!!block}
      onClose={onClose}
      title={`Unblock ${block?.value ?? ''}?`}
      description={`This ${noun} can start playback again straight away. The block stays in the history.`}
      confirmLabel="Unblock"
      loading={unblock.isPending}
      error={unblock.error?.message}
      onConfirm={() =>
        block &&
        unblock.mutate(block.id, {
          onSuccess: () => {
            toast.success(`${block.value} unblocked.`);
            onClose();
          },
        })
      }
    />
  );
}
