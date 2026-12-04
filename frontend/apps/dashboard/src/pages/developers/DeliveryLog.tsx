/** Webhook delivery log: filter, page, open a delivery in a drawer, retry or replay it. */
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import ReplayRounded from '@mui/icons-material/ReplayRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  CodeBlock,
  DataTable,
  Drawer,
  SkeletonText,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState, type ReactNode } from 'react';

import {
  useDeliveries,
  useDelivery,
  useReplayDelivery,
  useRetryDelivery,
  type DeliveryStatus,
  type Webhook,
  type WebhookDelivery,
  type WebhookEvent,
  type WebhookEventName,
} from '../../lib/developers';
import { formatDateTime } from './helpers';

const PAGE_SIZE = 20;
// Show "All endpoints" and friends instead of an empty box.
const FILTER_SLOTS = { select: { displayEmpty: true }, inputLabel: { shrink: true } };

export function DeliveryStatusPill({
  delivery,
}: {
  delivery: Pick<WebhookDelivery, 'status' | 'attempts' | 'next_attempt_at'>;
}) {
  if (delivery.status === 'succeeded') return <Badge tone="success" label="Delivered" />;
  if (delivery.status === 'failed') return <Badge tone="danger" label="Failed" />;
  return (
    <Badge
      tone="warning"
      dot
      label={delivery.attempts > 0 && delivery.next_attempt_at ? 'Retrying' : 'Pending'}
    />
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="m-0 break-all text-sm text-text">{children}</dd>
    </div>
  );
}

function DeliveryDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const toast = useToast();
  const detail = useDelivery(id);
  const retry = useRetryDelivery();
  const replay = useReplayDelivery();
  const [replayed, setReplayed] = useState<number | null>(null);
  const d = detail.data;

  return (
    <Drawer
      open={id !== null}
      onClose={onClose}
      width={640}
      title={d ? `${d.event} delivery` : 'Delivery'}
      description={d?.webhook_url}
      actions={
        d ? (
          <>
            <Button
              variant="outline"
              startIcon={<ReplayRounded />}
              loading={replay.isPending}
              onClick={() =>
                replay.mutate(d.id, {
                  onSuccess: (created) => {
                    setReplayed(created.id);
                    toast.success('Replayed as a new message.');
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Replay
            </Button>
            <Button
              disabled={d.status === 'succeeded'}
              loading={retry.isPending}
              onClick={() =>
                retry.mutate(d.id, {
                  onSuccess: (r) =>
                    r.status === 'succeeded'
                      ? toast.success('Delivered.')
                      : toast.error('Still failing. It will be retried on schedule.'),
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Retry now
            </Button>
          </>
        ) : null
      }
    >
      {detail.isPending ? (
        <SkeletonText lines={8} />
      ) : detail.isError || !d ? (
        <Alert severity="error">We could not load this delivery.</Alert>
      ) : (
        <div className="grid gap-5">
          {replayed ? (
            <Alert severity="info">
              Sent again as delivery #{replayed}. It appears at the top of the log.
            </Alert>
          ) : null}
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <Field label="Status">
              <DeliveryStatusPill delivery={d} />
            </Field>
            <Field label="Response code">{d.response_code ?? 'No answer'}</Field>
            <Field label="Attempts">{d.attempts}</Field>
            <Field label="Time taken">{d.duration_ms != null ? `${d.duration_ms} ms` : '—'}</Field>
            <Field label="Created">{formatDateTime(d.created_at)}</Field>
            <Field label="Last attempt">{formatDateTime(d.last_attempt_at) || '—'}</Field>
            <Field label="Next attempt">
              {d.next_attempt_at ? formatDateTime(d.next_attempt_at) : 'None scheduled'}
            </Field>
            <Field label="webhook-id">
              <span className="font-mono text-xs">{d.message_id}</span>
            </Field>
            {d.is_test || d.replay_of ? (
              <Field label="Kind">
                {d.is_test ? 'Test event' : `Replay of #${d.replay_of ?? ''}`}
              </Field>
            ) : null}
          </dl>
          {d.error ? (
            <Alert severity="error">
              <span className="font-semibold">Error: </span>
              {d.error}
            </Alert>
          ) : null}
          <CodeBlock
            title="Payload"
            samples={[
              { label: 'JSON', language: 'json', code: JSON.stringify(d.payload, null, 2) },
            ]}
          />
          <CodeBlock
            title="Response body (first 2 KB)"
            samples={[{ label: 'Body', language: 'text', code: d.response_body || '(empty)' }]}
          />
        </div>
      )}
    </Drawer>
  );
}

export function DeliveryLog({
  hooks,
  events,
}: {
  hooks: Webhook[] | undefined;
  events: WebhookEvent[] | undefined;
}) {
  const [webhook, setWebhook] = useState('');
  const [status, setStatus] = useState<DeliveryStatus | ''>('');
  const [event, setEvent] = useState<WebhookEventName | ''>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const deliveries = useDeliveries({
    webhook: webhook ? Number(webhook) : undefined,
    status: status || undefined,
    event: event || undefined,
    page,
    limit: PAGE_SIZE,
  });
  const data = deliveries.data;
  const pages = data ? Math.max(1, Math.ceil(data.count / PAGE_SIZE)) : 1;
  const filtered = !!(webhook || status || event);

  const columns: Column<WebhookDelivery>[] = [
    { key: 'status', header: 'Status', render: (d) => <DeliveryStatusPill delivery={d} /> },
    {
      key: 'event',
      header: 'Event',
      render: (d) => (
        <span className="grid">
          <span className="font-mono text-xs font-semibold text-text">{d.event}</span>
          {d.is_test ? <span className="text-xs text-text-muted">Test</span> : null}
          {d.replay_of ? (
            <span className="text-xs text-text-muted">Replay of #{d.replay_of}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'endpoint',
      header: 'Endpoint',
      render: (d) => (
        <span className="block max-w-[16rem] truncate font-mono text-xs" title={d.webhook_url}>
          {d.webhook_url}
        </span>
      ),
    },
    { key: 'code', header: 'Response', render: (d) => d.response_code ?? '—' },
    { key: 'attempts', header: 'Attempts', align: 'right', render: (d) => d.attempts },
    { key: 'created', header: 'Created', render: (d) => formatDateTime(d.created_at) },
    {
      key: 'open',
      header: <span className="sr-only">Details</span>,
      align: 'right',
      render: (d) => (
        <Button
          size="sm"
          variant="ghost"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(d.id);
          }}
          aria-label={`Details for delivery ${d.id}`}
        >
          Details
        </Button>
      ),
    },
  ];

  return (
    <Card padding="none">
      <div className="grid gap-3 px-5 pt-4">
        <div>
          <h2 className="font-heading text-h4 text-text">Delivery log</h2>
          <p className="text-sm text-text-muted">
            Every message we sent, newest first. Open one to see the payload and your endpoint’s
            answer, retry it, or send it again.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField
            select
            size="small"
            slotProps={FILTER_SLOTS}
            label="Endpoint"
            value={webhook}
            onChange={(e) => {
              setWebhook(e.target.value);
              setPage(1);
            }}
          >
            <MenuItem value="">All endpoints</MenuItem>
            {(hooks ?? []).map((h) => (
              <MenuItem key={h.id} value={String(h.id)}>
                {h.url}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            slotProps={FILTER_SLOTS}
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as DeliveryStatus | '');
              setPage(1);
            }}
          >
            <MenuItem value="">Any status</MenuItem>
            <MenuItem value="succeeded">Delivered</MenuItem>
            <MenuItem value="pending">Pending or retrying</MenuItem>
            <MenuItem value="failed">Failed</MenuItem>
          </TextField>
          <TextField
            select
            size="small"
            slotProps={FILTER_SLOTS}
            label="Event"
            value={event}
            onChange={(e) => {
              setEvent(e.target.value as WebhookEventName | '');
              setPage(1);
            }}
          >
            <MenuItem value="">Any event</MenuItem>
            {(events ?? []).map((ev) => (
              <MenuItem key={ev.name} value={ev.name}>
                {ev.name}
              </MenuItem>
            ))}
          </TextField>
        </div>
      </div>
      <div className="pt-3">
        <DataTable
          caption="Webhook deliveries"
          columns={columns}
          rows={data?.results}
          getRowId={(d) => String(d.id)}
          loading={deliveries.isPending}
          error={deliveries.isError}
          onRetry={() => void deliveries.refetch()}
          onRowClick={(d) => setOpen(d.id)}
          empty={
            filtered
              ? {
                  title: 'No deliveries match',
                  description: 'Try another endpoint, status or event.',
                }
              : {
                  title: 'No deliveries yet',
                  description: 'Messages appear here once an endpoint gets its first event.',
                }
          }
        />
      </div>
      {data && data.count > 0 ? (
        <nav
          aria-label="Delivery log pages"
          className="flex items-center justify-end gap-2 px-5 py-3 text-sm text-text-muted"
        >
          <span>
            Page {page} of {pages} · {data.count} deliveries
          </span>
          <IconButton
            size="small"
            aria-label="Previous page"
            disabled={!data.previous || page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeftRounded fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Next page"
            disabled={!data.next}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRightRounded fontSize="small" />
          </IconButton>
        </nav>
      ) : null}
      <DeliveryDrawer key={open ?? 'closed'} id={open} onClose={() => setOpen(null)} />
    </Card>
  );
}
