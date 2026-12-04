/**
 * Webhook endpoints: health, create and edit with an event picker, signing secret shown once (and
 * again after rotation), pause and re-enable, test events, delete, and how to verify signatures.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import MoreVertRounded from '@mui/icons-material/MoreVertRounded';
import SendRounded from '@mui/icons-material/SendRounded';
import WebhookRounded from '@mui/icons-material/WebhookRounded';
import Alert from '@mui/material/Alert';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CodeBlock,
  DataTable,
  Dialog,
  DropdownMenu,
  Tooltip,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  useCreateWebhook,
  useDeleteWebhook,
  useRotateWebhookSecret,
  useTestWebhook,
  useUpdateWebhook,
  useWebhookEvents,
  useWebhooks,
  type Webhook,
  type WebhookDeliveryDetail,
  type WebhookEvent,
  type WebhookEventName,
} from '../../lib/developers';
import { DeliveryLog, DeliveryStatusPill } from './DeliveryLog';
import { formatDateTime, validateHookForm, type HookForm } from './helpers';
import { DocsLink, SecretBox } from './shared';
import { VERIFY_NODE, VERIFY_PYTHON } from './snippets';

// ----------------------------------------------------------------------------- health

export function WebhookHealth({ hook }: { hook: Webhook }) {
  if (!hook.active && hook.disabled_at)
    return (
      <span className="grid justify-items-start gap-0.5">
        <Badge tone="danger" dot label="Auto-disabled" />
        <span className="text-xs text-text-muted">
          {hook.disabled_reason || 'It failed for too long.'} ({formatDateTime(hook.disabled_at)})
        </span>
      </span>
    );
  if (!hook.active) return <Badge tone="neutral" label="Paused" />;
  if (hook.failing_since)
    return (
      <span className="grid justify-items-start gap-0.5">
        <Badge tone="warning" dot label="Failing" />
        <span className="text-xs text-text-muted">
          Since {formatDateTime(hook.failing_since)} · {hook.consecutive_failures} in a row
        </span>
      </span>
    );
  return (
    <span className="grid justify-items-start gap-0.5">
      <Badge tone="success" dot label="Healthy" />
      <span className="text-xs text-text-muted">
        {hook.last_success_at
          ? `Last delivered ${formatDateTime(hook.last_success_at)}`
          : 'No deliveries yet'}
      </span>
    </span>
  );
}

// ----------------------------------------------------------------------------- form

const URL_CODES = new Set([
  'invalid_url',
  'https_required',
  'unresolvable_host',
  'private_address',
]);

function EventPicker({
  events,
  value,
  onChange,
  error,
}: {
  events: WebhookEvent[] | undefined;
  value: WebhookEventName[];
  onChange: (value: WebhookEventName[]) => void;
  error?: string;
}) {
  const all = (events ?? []).map((e) => e.name as WebhookEventName);
  const allOn = all.length > 0 && all.every((e) => value.includes(e));
  return (
    <fieldset className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-text">Events</legend>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange(allOn ? [] : all)}
          disabled={!all.length}
        >
          {allOn ? 'Clear all' : 'Select all'}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs font-semibold text-danger-strong">
          {error}
        </p>
      ) : null}
      <div className="grid max-h-72 gap-0.5 overflow-y-auto rounded-xl border border-border p-2 sm:grid-cols-2">
        {(events ?? []).map((e) => {
          const name = e.name as WebhookEventName;
          return (
            <FormControlLabel
              key={e.name}
              sx={{ alignItems: 'flex-start', m: 0 }}
              control={
                <Checkbox
                  size="small"
                  checked={value.includes(name)}
                  onChange={(ev) =>
                    onChange(ev.target.checked ? [...value, name] : value.filter((v) => v !== name))
                  }
                />
              }
              label={
                <span className="grid py-1.5">
                  <span className="font-mono text-xs font-semibold text-text">{e.name}</span>
                  <span className="text-xs text-text-muted">{e.description}</span>
                </span>
              }
            />
          );
        })}
      </div>
    </fieldset>
  );
}

function HookDialog({
  open,
  hook,
  events,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** null creates a new endpoint. */
  hook: Webhook | null;
  events: WebhookEvent[] | undefined;
  onClose: () => void;
  onCreated: (secret: string, hook: Webhook) => void;
}) {
  const toast = useToast();
  const create = useCreateWebhook();
  const update = useUpdateWebhook();
  const [form, setForm] = useState<HookForm>(() => ({
    url: hook?.url ?? '',
    description: hook?.description ?? '',
    events: hook?.events ?? ['video:ready'],
  }));
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const errors = touched ? validateHookForm(form) : {};
  const urlError =
    errors.url ?? (serverError && URL_CODES.has(serverError.code) ? serverError.message : '');
  const eventsError =
    errors.events ?? (serverError?.code === 'invalid_events' ? serverError.message : '');
  const otherError =
    serverError && !URL_CODES.has(serverError.code) && serverError.code !== 'invalid_events'
      ? (Object.values(serverError.fieldErrors())[0] ?? serverError.message)
      : '';

  const set = (changes: Partial<HookForm>) => {
    setForm((f) => ({ ...f, ...changes }));
    setServerError(null);
  };

  const submit = () => {
    setTouched(true);
    if (Object.keys(validateHookForm(form)).length) return;
    const body = {
      url: form.url.trim(),
      description: form.description.trim(),
      events: form.events,
    };
    const onError = (e: Error) => setServerError(e instanceof ApiError ? e : null);
    if (hook) {
      update.mutate(
        { id: hook.id, ...body },
        {
          onSuccess: () => {
            toast.success('Endpoint saved.');
            onClose();
          },
          onError,
        },
      );
    } else {
      create.mutate(body, {
        onSuccess: (created) => {
          onClose();
          onCreated(created.secret, created.webhook);
        },
        onError,
      });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      title={hook ? 'Edit endpoint' : 'Add a webhook endpoint'}
      description="We POST a signed JSON message to this URL when a subscribed event happens."
    >
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {otherError ? <Alert severity="error">{otherError}</Alert> : null}
        <TextField
          label="Endpoint URL"
          placeholder="https://example.com/webhooks/video"
          autoFocus
          value={form.url}
          onChange={(e) => set({ url: e.target.value.slice(0, 500) })}
          error={!!urlError}
          helperText={urlError || 'https only. Private and internal addresses are refused.'}
        />
        <TextField
          label="Description (optional)"
          placeholder="Publishes lessons when they are ready"
          value={form.description}
          onChange={(e) => set({ description: e.target.value.slice(0, 200) })}
        />
        <EventPicker
          events={events}
          value={form.events}
          onChange={(value) => set({ events: value })}
          error={eventsError || undefined}
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {hook ? 'Save endpoint' : 'Add endpoint'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ----------------------------------------------------------------------------- secret

interface ShownSecret {
  url: string;
  secret: string;
  /** Set after a rotation: until then the old secret signs too. */
  previousExpires?: string;
}

function SecretDialog({ shown, onClose }: { shown: ShownSecret | null; onClose: () => void }) {
  return (
    <Dialog
      open={!!shown}
      onClose={onClose}
      maxWidth="sm"
      title={shown?.previousExpires ? 'New signing secret' : 'Endpoint added'}
      description={shown?.url}
      actions={<Button onClick={onClose}>I’ve stored it</Button>}
    >
      <SecretBox title="Signing secret" secret={shown?.secret ?? ''}>
        Copy the signing secret now and store it with your endpoint’s code. It is not shown again.
        {shown?.previousExpires
          ? ` Until ${formatDateTime(shown.previousExpires)} every message is signed with both the new and the old secret, so you have 24 hours to deploy the new one.`
          : ''}
      </SecretBox>
    </Dialog>
  );
}

// ----------------------------------------------------------------------------- test

function TestResult({ result }: { result: WebhookDeliveryDetail }) {
  const ok = result.status === 'succeeded';
  return (
    <div className="grid gap-2" aria-live="polite" data-testid="test-result">
      <Alert severity={ok ? 'success' : 'error'}>
        {ok
          ? `Delivered: your endpoint answered ${result.response_code}`
          : result.response_code
            ? `Your endpoint answered ${result.response_code}`
            : `Not delivered: ${result.error || 'no answer'}`}
        {result.duration_ms != null ? ` in ${result.duration_ms} ms.` : '.'}
      </Alert>
      <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
        <DeliveryStatusPill delivery={result} />
        <span className="font-mono">{result.message_id}</span>
      </div>
      {result.response_body ? (
        <CodeBlock
          title="Response body"
          samples={[{ label: 'Body', language: 'text', code: result.response_body }]}
        />
      ) : null}
    </div>
  );
}

function TestDialog({
  hook,
  events,
  onClose,
}: {
  hook: Webhook | null;
  events: WebhookEvent[] | undefined;
  onClose: () => void;
}) {
  const test = useTestWebhook();
  const [event, setEvent] = useState<WebhookEventName>(hook?.events[0] ?? 'video:ready');
  const close = () => {
    test.reset();
    onClose();
  };
  return (
    <Dialog
      open={!!hook}
      onClose={close}
      maxWidth="sm"
      title="Send a test event"
      description={`A sample message goes to ${hook?.url ?? ''} now. Test messages are not retried.`}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (hook) test.mutate({ id: hook.id, event });
        }}
      >
        <TextField
          select
          label="Event"
          value={event}
          onChange={(e) => setEvent(e.target.value as WebhookEventName)}
        >
          {(events ?? []).map((e) => (
            <MenuItem key={e.name} value={e.name}>
              {e.name}
            </MenuItem>
          ))}
        </TextField>
        <div className="flex justify-end">
          <Button type="submit" startIcon={<SendRounded />} loading={test.isPending}>
            Send test event
          </Button>
        </div>
        {test.error ? <Alert severity="error">{test.error.message}</Alert> : null}
        {test.data ? <TestResult result={test.data} /> : null}
      </form>
    </Dialog>
  );
}

// ----------------------------------------------------------------------------- verify

function VerifyCard() {
  return (
    <Card padding="md">
      <CardHeader
        title="Verify signatures"
        description="Every message carries the Standard Webhooks headers webhook-id, webhook-timestamp and webhook-signature. Check them against the raw body before you trust it."
        action={<DocsLink page="webhooks">Webhooks guide</DocsLink>}
      />
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-text-muted">
        <li>
          <code>webhook-signature</code> holds space-separated <code>v1,&lt;base64&gt;</code>{' '}
          HMAC-SHA256 signatures of <code>{'{webhook-id}.{webhook-timestamp}.{body}'}</code>. The
          key is the base64 part of your secret after <code>whsec_</code>.
        </li>
        <li>
          Reject timestamps more than 5 minutes old, and skip a webhook-id you already handled.
        </li>
        <li>
          Answer with any 2xx within 10 seconds. Failures are retried with backoff for 24 hours.
        </li>
      </ul>
      <div className="pt-4">
        <CodeBlock
          storageKey="vs-webhook-verify"
          samples={[
            { label: 'Python', language: 'python', code: VERIFY_PYTHON },
            { label: 'Node.js', language: 'javascript', code: VERIFY_NODE },
          ]}
        />
      </div>
    </Card>
  );
}

// ----------------------------------------------------------------------------- tab

export function WebhooksTab() {
  const toast = useToast();
  const hooks = useWebhooks();
  const events = useWebhookEvents();
  const update = useUpdateWebhook();
  const remove = useDeleteWebhook();
  const rotate = useRotateWebhookSecret();
  // `undefined` closed, `null` creating, a hook editing.
  const [editing, setEditing] = useState<Webhook | null | undefined>(undefined);
  const [shown, setShown] = useState<ShownSecret | null>(null);
  const [testing, setTesting] = useState<Webhook | null>(null);
  const [deleting, setDeleting] = useState<Webhook | null>(null);
  const [rotating, setRotating] = useState<Webhook | null>(null);

  const setActive = (hook: Webhook, active: boolean) =>
    update.mutate(
      { id: hook.id, active },
      {
        onSuccess: () =>
          toast.success(active ? 'Endpoint turned on.' : 'Endpoint paused. Events are not sent.'),
        onError: (e) => toast.error(e.message),
      },
    );

  const columns: Column<Webhook>[] = [
    {
      key: 'url',
      header: 'Endpoint',
      render: (h) => (
        <span className="grid min-w-0 max-w-[22rem]">
          <span className="truncate font-mono text-xs font-semibold text-text" title={h.url}>
            {h.url}
          </span>
          {h.description ? (
            <span className="truncate text-xs text-text-muted">{h.description}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'events',
      header: 'Events',
      render: (h) => (
        <Tooltip title={h.events.join(', ')}>
          <span className="text-sm">
            {h.events.length === 1 ? h.events[0] : `${h.events.length} events`}
          </span>
        </Tooltip>
      ),
    },
    { key: 'health', header: 'Health', render: (h) => <WebhookHealth hook={h} /> },
    {
      key: 'active',
      header: 'On',
      render: (h) =>
        !h.active && h.disabled_at ? (
          <Button size="sm" variant="outline" onClick={() => setActive(h, true)}>
            Re-enable
          </Button>
        ) : (
          <Switch
            checked={h.active}
            onChange={(e) => setActive(h, e.target.checked)}
            slotProps={{ input: { 'aria-label': `Send events to ${h.url}` } }}
          />
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (h) => (
        <span className="inline-flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setTesting(h)}>
            Test
          </Button>
          <DropdownMenu
            trigger={(props) => (
              <IconButton {...props} size="small" aria-label={`Actions for ${h.url}`}>
                <MoreVertRounded fontSize="small" />
              </IconButton>
            )}
            items={[
              { key: 'edit', label: 'Edit', onSelect: () => setEditing(h) },
              { key: 'rotate', label: 'Rotate signing secret', onSelect: () => setRotating(h) },
              {
                key: 'delete',
                label: 'Delete',
                danger: true,
                separated: true,
                onSelect: () => setDeleting(h),
              },
            ]}
          />
        </span>
      ),
    },
  ];

  return (
    <div className="grid gap-6">
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div>
            <h2 className="font-heading text-h4 text-text">Webhook endpoints</h2>
            <p className="text-sm text-text-muted">
              Get a signed message when videos finish processing, change or are deleted.
            </p>
          </div>
          <Button startIcon={<AddRounded />} onClick={() => setEditing(null)}>
            Add endpoint
          </Button>
        </div>
        <div className="pt-3">
          <DataTable
            caption="Webhook endpoints"
            columns={columns}
            rows={hooks.data}
            getRowId={(h) => String(h.id)}
            loading={hooks.isPending}
            error={hooks.isError}
            onRetry={() => void hooks.refetch()}
            empty={{
              icon: <WebhookRounded />,
              title: 'No webhook endpoints yet',
              description:
                'Add one to hear about new and changed videos instead of polling the API.',
            }}
          />
        </div>
      </Card>

      <DeliveryLog hooks={hooks.data} events={events.data} />
      <VerifyCard />

      {editing !== undefined ? (
        <HookDialog
          open
          key={editing?.id ?? 'new'}
          hook={editing}
          events={events.data}
          onClose={() => setEditing(undefined)}
          onCreated={(secret, hook) => setShown({ secret, url: hook.url })}
        />
      ) : null}
      <SecretDialog shown={shown} onClose={() => setShown(null)} />
      {testing ? (
        <TestDialog
          key={testing.id}
          hook={testing}
          events={events.data}
          onClose={() => setTesting(null)}
        />
      ) : null}
      <Dialog
        open={!!rotating}
        onClose={() => setRotating(null)}
        maxWidth="xs"
        title="Rotate the signing secret?"
        description="You get a new secret now. For the next 24 hours each message is signed with both secrets, so your endpoint keeps verifying while you deploy the new one."
        actions={
          <>
            <Button variant="ghost" onClick={() => setRotating(null)}>
              Cancel
            </Button>
            <Button
              loading={rotate.isPending}
              onClick={() =>
                rotating &&
                rotate.mutate(rotating.id, {
                  onSuccess: (r) =>
                    setShown({
                      url: rotating.url,
                      secret: r.secret,
                      previousExpires: r.previous_secret_expires_at,
                    }),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setRotating(null),
                })
              }
            >
              Rotate secret
            </Button>
          </>
        }
      />
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        maxWidth="xs"
        title="Delete this endpoint?"
        description={
          deleting
            ? `${deleting.url} stops receiving events at once, and its delivery log is deleted with it.`
            : undefined
        }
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
                  onSuccess: () => toast.success('Endpoint deleted.'),
                  onError: (e) => toast.error(e.message),
                  onSettled: () => setDeleting(null),
                })
              }
            >
              Delete endpoint
            </Button>
          </>
        }
      />
    </div>
  );
}
