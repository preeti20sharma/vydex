/** Developers: API keys. A key's secret is shown once, on the page, right after it is created. */
import AddRounded from '@mui/icons-material/AddRounded';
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
  EmptyState,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';

import { FormAlert } from '../components/FormAlert';
import { PageHeader } from '../components/PageHeader';
import type { ApiKey, ApiKeyLevel } from '../lib/api';
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from '../lib/developers';
import { can } from '../lib/permissions';
import { useMe } from '../lib/queries';
import { formatDate } from '../lib/videos';

/**
 * The public API only creates viewer links so far, so only that level can be chosen. A key made
 * with a higher level now would gain powers later without anyone noticing.
 */
const LEVELS: { value: ApiKeyLevel; label: string; ready: boolean }[] = [
  { value: 'otpCreator', label: 'OTP creator', ready: true },
  { value: 'viewer', label: 'Viewer', ready: false },
  { value: 'uploader', label: 'Uploader', ready: false },
  { value: 'editor', label: 'Editor', ready: false },
];
const levelLabel = (level: ApiKeyLevel) => LEVELS.find((l) => l.value === level)?.label ?? level;

function CreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const create = useCreateApiKey();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<ApiKeyLevel>('otpCreator');
  return (
    <Dialog
      open
      onClose={onClose}
      title="Create an API key"
      description="Your server uses it to ask for video links."
      maxWidth="xs"
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { name: name.trim(), level },
            {
              onSuccess: (made) => {
                onCreated(made.secret);
                onClose();
              },
            },
          );
        }}
      >
        <FormAlert messages={create.error ? [create.error.message] : []} />
        <TextField
          label="Name"
          placeholder="Website server"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          helperText="So you can tell your keys apart."
          slotProps={{ htmlInput: { maxLength: 100 } }}
        />
        <TextField
          select
          label="Permission"
          value={level}
          onChange={(e) => setLevel(e.target.value as ApiKeyLevel)}
          helperText="OTP creator can make viewer links for your videos, and nothing else."
        >
          {LEVELS.map((l) => (
            <MenuItem key={l.value} value={l.value} disabled={!l.ready}>
              {l.ready ? l.label : `${l.label} (coming soon)`}
            </MenuItem>
          ))}
        </TextField>
        <Button type="submit" disabled={!name.trim()} loading={create.isPending}>
          Create key
        </Button>
      </form>
    </Dialog>
  );
}

function RevokeDialog({ apiKey, onClose }: { apiKey: ApiKey; onClose: () => void }) {
  const toast = useToast();
  const revoke = useRevokeApiKey();
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Revoke ${apiKey.name}?`}
      description="Any server using this key stops getting video links straight away. This can’t be undone."
      maxWidth="xs"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            loading={revoke.isPending}
            onClick={() =>
              revoke.mutate(apiKey.id, {
                onSuccess: () => {
                  toast.success('API key revoked.');
                  onClose();
                },
              })
            }
          >
            Revoke key
          </Button>
        </>
      }
    >
      <FormAlert messages={revoke.error ? [revoke.error.message] : []} />
    </Dialog>
  );
}

function ApiKeys() {
  const apiKeys = useApiKeys();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const createButton = (
    <Button startIcon={<AddRounded />} onClick={() => setCreating(true)} disabled={!!secret}>
      Create API key
    </Button>
  );

  const columns: Column<ApiKey>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (k) => (
        <div>
          <span className="flex items-center gap-2 font-medium text-text">
            {k.name}
            {k.is_active ? null : <Badge tone="neutral" label="Revoked" />}
          </span>
          <span className="font-mono text-xs text-text-muted">vsk_{k.prefix}_…</span>
        </div>
      ),
    },
    { key: 'level', header: 'Permission', width: 140, render: (k) => levelLabel(k.level) },
    {
      key: 'created',
      header: 'Created',
      width: 190,
      render: (k) => (
        <div>
          {formatDate(k.created_at)}
          {k.created_by ? <p className="text-sm text-text-muted">by {k.created_by}</p> : null}
        </div>
      ),
    },
    {
      key: 'used',
      header: 'Last used',
      width: 140,
      render: (k) => (k.last_used_at ? formatDate(k.last_used_at) : 'Never'),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      width: 110,
      render: (k) =>
        k.is_active ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Revoke ${k.name}`}
            onClick={() => setRevoking(k)}
          >
            Revoke
          </Button>
        ) : null,
    },
  ];
  const rows = apiKeys.data && [...apiKeys.data].sort((a, b) => +b.is_active - +a.is_active);

  return (
    <>
      <PageHeader
        title="Developers"
        lede="API keys let your server create video links for your viewers."
        action={createButton}
      />
      {secret ? (
        <Card className="mb-6">
          <CardHeader
            title="Your new API key"
            description="Copy it now and store it with your server’s other secrets. It can’t be shown again."
          />
          <div className="grid gap-4">
            <CodeBlock
              title="API key"
              samples={[{ label: 'API key', language: 'text', code: secret }]}
            />
            <div>
              <Button variant="outline" onClick={() => setSecret(null)}>
                I’ve saved it
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
      <Card padding="none" className="overflow-hidden">
        <div className="px-6 pt-5">
          <CardHeader
            title="API keys"
            description="Keep keys on your server. Never put one in a web page or a mobile app. For ready-made code, open a video and choose Embed."
          />
        </div>
        <DataTable
          caption="API keys"
          columns={columns}
          rows={rows}
          loading={apiKeys.isPending}
          error={apiKeys.isError}
          onRetry={() => void apiKeys.refetch()}
          getRowId={(k) => String(k.id)}
          empty={{
            title: 'No API keys yet',
            description: 'Create one to give each viewer their own video link.',
            compact: true,
          }}
        />
      </Card>
      {creating ? <CreateDialog onClose={() => setCreating(false)} onCreated={setSecret} /> : null}
      {revoking ? <RevokeDialog apiKey={revoking} onClose={() => setRevoking(null)} /> : null}
    </>
  );
}

export function DevelopersPage() {
  const { data: me } = useMe();
  if (can(me, 'manage_developers')) return <ApiKeys />;
  return (
    <>
      <PageHeader title="Developers" />
      <Card>
        <EmptyState
          title="You don’t have access to API keys"
          description="Ask an owner or admin of this organization to create one for you."
        />
      </Card>
    </>
  );
}
