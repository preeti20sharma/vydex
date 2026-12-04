/** API keys for the public API: create (secret shown once), list, revoke, and how to rotate. */
import KeyRounded from '@mui/icons-material/KeyRounded';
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

import { API_URL, PLAYER_URL } from '../../lib/links';
import {
  useApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  type ApiKey,
  type ApiKeyLevel,
  type CreatedApiKey,
} from '../../lib/playback';
import { formatDate } from '../../lib/videos';
import { DocsLink, SecretBox } from './shared';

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
export const LEVEL_LABEL = Object.fromEntries(LEVELS.map((l) => [l.value, l.label])) as Record<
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
      <SecretBox title="API secret" secret={created?.secret ?? ''}>
        Copy the secret now and keep it in your server’s secret store. It is not shown again; if you
        lose it, revoke the key and create a new one.
      </SecretBox>
    </Dialog>
  );
}

const ROTATION_STEPS = [
  {
    title: 'Create a new key',
    text: 'Give it the same permission level and a name that says what it replaces, such as “Website (2027)”.',
  },
  {
    title: 'Deploy it',
    text: 'Put the new secret in your server’s secret store and deploy. Both keys work while you roll out.',
  },
  {
    title: 'Revoke the old key',
    text: 'When “Last used” for the old key stops changing, revoke it. Requests that still use it fail from then on.',
  },
];

function RotationGuide() {
  return (
    <Card padding="md">
      <CardHeader
        title="Rotate a key without downtime"
        description="Keys never expire. Rotate one on a schedule, when someone with access leaves, or if it may have leaked."
      />
      <ol className="m-0 grid list-none gap-4 p-0 pt-4">
        {ROTATION_STEPS.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary"
            >
              {i + 1}
            </span>
            <span className="grid gap-0.5">
              <span className="text-sm font-semibold text-text">{step.title}</span>
              <span className="text-sm text-text-muted">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function ApiKeysTab() {
  const toast = useToast();
  const keys = useApiKeys();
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
    <div className="grid gap-6">
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div>
            <h2 className="font-heading text-h4 text-text">API keys</h2>
            <p className="text-sm text-text-muted">
              Send one as <code>Authorization: Apisecret &lt;key&gt;</code> from your server.
            </p>
          </div>
          <Button startIcon={<KeyRounded />} onClick={() => setCreating(true)}>
            Create API key
          </Button>
        </div>
        <div className="pt-3">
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
        </div>
      </Card>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card padding="md">
          <CardHeader
            title="Make your first OTP"
            description="Pick any video id from the library, then run this from a terminal."
            action={<DocsLink page="quickstart">Quickstart</DocsLink>}
          />
          <div className="pt-3">
            <CodeBlock samples={[{ label: 'cURL', language: 'bash', code: curl }]} />
          </div>
        </Card>
        <RotationGuide />
      </div>
      <p className="flex flex-wrap gap-x-5 gap-y-2">
        <DocsLink page="authentication">Key levels</DocsLink>
        <DocsLink page="rateLimits">Rate limits and idempotency</DocsLink>
        <DocsLink page="errors">Error codes</DocsLink>
        <DocsLink page="apiReference">API reference</DocsLink>
      </p>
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
