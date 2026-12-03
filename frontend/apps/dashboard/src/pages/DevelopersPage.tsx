/** API keys for the public API: create (secret shown once), list and revoke. */
import KeyRounded from '@mui/icons-material/KeyRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CodeBlock,
  DataTable,
  Dialog,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';

import { PageHeader } from '../components/PageHeader';
import { API_URL, PLAYER_URL } from '../lib/links';
import { can } from '../lib/permissions';
import {
  useApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  type ApiKey,
  type ApiKeyLevel,
  type CreatedApiKey,
} from '../lib/playback';
import { useMe } from '../lib/queries';
import { formatDate } from '../lib/videos';

const LEVELS: { value: ApiKeyLevel; label: string; text: string }[] = [
  { value: 'viewer', label: 'Viewer', text: 'Read video details. Cannot start playback.' },
  {
    value: 'otpCreator',
    label: 'OTP creator',
    text: 'Read videos and request playback OTPs. Right for most websites.',
  },
  { value: 'uploader', label: 'Uploader', text: 'Everything above, plus uploading videos.' },
  {
    value: 'editor',
    label: 'Editor',
    text: 'Everything above, plus changing and deleting videos.',
  },
];
const LEVEL_LABEL = Object.fromEntries(LEVELS.map((l) => [l.value, l.label])) as Record<
  ApiKeyLevel,
  string
>;

function CreateKeyDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (created: CreatedApiKey) => void;
}) {
  const [name, setName] = useState('');
  const [level, setLevel] = useState<ApiKeyLevel>('otpCreator');
  const create = useCreateApiKey();
  const close = () => {
    create.reset();
    setName('');
    setLevel('otpCreator');
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      maxWidth="xs"
      title="Create an API key"
      description="Use it from your server only. Anyone with the key can act for your account at its level."
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          create.mutate(
            { name: name.trim(), level },
            {
              onSuccess: (created) => {
                close();
                onCreated(created);
              },
            },
          );
        }}
      >
        {create.error ? <Alert severity="error">{create.error.message}</Alert> : null}
        <TextField
          label="Name"
          placeholder="Production website"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 100))}
        />
        <TextField
          select
          label="Permission level"
          value={level}
          onChange={(e) => setLevel(e.target.value as ApiKeyLevel)}
          helperText={LEVELS.find((l) => l.value === level)?.text}
        >
          {LEVELS.map((l) => (
            <MenuItem key={l.value} value={l.value}>
              {l.label}
            </MenuItem>
          ))}
        </TextField>
        <Button
          type="submit"
          startIcon={<KeyRounded />}
          disabled={!name.trim()}
          loading={create.isPending}
        >
          Create key
        </Button>
      </form>
    </Dialog>
  );
}

function SecretDialog({
  created,
  onClose,
}: {
  created: CreatedApiKey | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!created}
      onClose={onClose}
      maxWidth="sm"
      title={`Key “${created?.key.name ?? ''}” created`}
      actions={<Button onClick={onClose}>I’ve stored it</Button>}
    >
      <div className="grid gap-3">
        <Alert severity="warning" icon={<WarningAmberRounded />}>
          Copy the secret now and keep it in your server’s secret store. It is not shown again; if
          you lose it, revoke the key and create a new one.
        </Alert>
        <CodeBlock
          title="API secret"
          samples={[{ label: 'Secret', language: 'text', code: created?.secret ?? '' }]}
        />
      </div>
    </Dialog>
  );
}

export function DevelopersPage() {
  const toast = useToast();
  const { data: me } = useMe();
  const allowed = can(me, 'manage_developers');
  const keys = useApiKeys(allowed);
  const revoke = useRevokeApiKey();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const columns: Column<ApiKey>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (k) => (
        <span className="grid">
          <span className="font-medium text-text">{k.name}</span>
          <span className="font-mono text-xs text-text-muted">vsk_{k.prefix}_…</span>
        </span>
      ),
    },
    { key: 'level', header: 'Level', render: (k) => LEVEL_LABEL[k.level] ?? k.level },
    { key: 'by', header: 'Created by', render: (k) => k.created_by ?? '—' },
    { key: 'created', header: 'Created', render: (k) => formatDate(k.created_at) },
    {
      key: 'used',
      header: 'Last used',
      render: (k) => (k.last_used_at ? formatDate(k.last_used_at) : 'Never'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (k) =>
        k.is_active ? (
          <Badge tone="success" label="Active" />
        ) : (
          <Badge tone="neutral" label={`Revoked ${formatDate(k.revoked_at)}`} />
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (k) =>
        k.is_active ? (
          <Button size="sm" variant="ghost" onClick={() => setRevoking(k)}>
            Revoke
          </Button>
        ) : null,
    },
  ];

  const curl = `curl -X POST '${API_URL}/v1/videos/<VIDEO_ID>/otp' \\
  -H 'Authorization: Apisecret <API_SECRET>' \\
  -H 'Content-Type: application/json' \\
  -d '{"ttl": 300, "userId": "user-1042", "email": "sam@example.com"}'

# => {"otp": "...", "playbackInfo": "..."}  Put both in the player address:
# <iframe src="${PLAYER_URL}/v1/?otp=...&playbackInfo=...">`;

  return (
    <div>
      <PageHeader
        title="Developers"
        lede="API keys let your servers request playback OTPs and manage videos."
        action={
          allowed ? (
            <Button startIcon={<KeyRounded />} onClick={() => setCreating(true)}>
              Create API key
            </Button>
          ) : null
        }
      />
      {!allowed ? (
        <Alert severity="info">Ask an owner or admin to manage API keys.</Alert>
      ) : (
        <div className="grid gap-6">
          <Card padding="none">
            <DataTable
              caption="API keys"
              columns={columns}
              rows={keys.data}
              getRowId={(k) => String(k.id)}
              loading={keys.isPending}
              error={keys.isError}
              onRetry={() => void keys.refetch()}
              empty={{
                title: 'No API keys yet',
                description: 'Create one to start requesting OTPs from your server.',
              }}
            />
          </Card>
          <Card padding="md">
            <CardHeader
              title="Make your first OTP"
              description="Pick any video id from the library, then run this from a terminal."
            />
            <div className="pt-3">
              <CodeBlock samples={[{ label: 'cURL', language: 'bash', code: curl }]} />
            </div>
          </Card>
        </div>
      )}
      <CreateKeyDialog open={creating} onClose={() => setCreating(false)} onCreated={setCreated} />
      <SecretDialog created={created} onClose={() => setCreated(null)} />
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        maxWidth="xs"
        title="Revoke this key?"
        description={
          revoking
            ? `Requests signed with “${revoking.name}” fail from now on. Players already running keep playing until their session ends.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={revoke.isPending}
              onClick={() =>
                revoking &&
                revoke.mutate(revoking.id, {
                  onSuccess: () => toast.success('Key revoked.'),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setRevoking(null),
                })
              }
            >
              Revoke key
            </Button>
          </>
        }
      />
    </div>
  );
}
