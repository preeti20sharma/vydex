/** Every block, active first: manual, auto-block and watch-time rule blocks, with unblock. */
import BlockRounded from '@mui/icons-material/BlockRounded';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { Badge, Button, Card } from '@vaultstream/ui';
import { useState } from 'react';

import { SortableTable, type SortColumn } from '../../components/SortableTable';
import { useBlocks, type BlockedEntity } from '../../lib/analytics';
import { formatDateTime } from '../../lib/format';
import { BlockDialog, UnblockDialog, type BlockTarget } from './actions';
import { SOURCE_LABEL } from './helpers';

export function BlocksTab({ canManage }: { canManage: boolean }) {
  const [all, setAll] = useState(false);
  const blocks = useBlocks(all);
  const [blocking, setBlocking] = useState<BlockTarget | null>(null);
  const [unblocking, setUnblocking] = useState<BlockedEntity | null>(null);

  const columns: SortColumn<BlockedEntity>[] = [
    {
      key: 'value',
      header: 'Blocked',
      render: (b) => (
        <span className="grid">
          <span className="font-mono text-sm font-medium text-text">{b.value}</span>
          <span className="text-xs text-text-muted">
            {b.type === 'ip' ? 'IP address' : 'User ID'}
          </span>
        </span>
      ),
      sortValue: (b) => b.value,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (b) => (
        <span className="grid">
          <span className="text-sm text-text">{b.reason || '—'}</span>
          <span className="text-xs text-text-muted">
            {SOURCE_LABEL[b.source ?? 'manual']}
            {b.created_by ? ` · ${b.created_by}` : ''}
          </span>
        </span>
      ),
      sortValue: (b) => b.source ?? '',
    },
    {
      key: 'created',
      header: 'Since',
      render: (b) => formatDateTime(b.created_at),
      sortValue: (b) => b.created_at,
    },
    {
      key: 'until',
      header: 'Until',
      render: (b) =>
        b.unblocked_at
          ? `Unblocked ${formatDateTime(b.unblocked_at)}`
          : b.expires_at
            ? formatDateTime(b.expires_at)
            : 'Until unblocked',
      sortValue: (b) => b.unblocked_at ?? b.expires_at ?? '9999',
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) =>
        b.active ? <Badge tone="danger" label="Active" /> : <Badge tone="neutral" label="Ended" />,
      sortValue: (b) => (b.active ? 1 : 0),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (b) =>
        canManage && b.active ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setUnblocking(b)}
            aria-label={`Unblock ${b.value}`}
          >
            Unblock
          </Button>
        ) : null,
    },
  ];

  return (
    <Card padding="none">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <h2 className="font-heading text-h4 text-text">Blocks</h2>
          <p className="text-sm text-text-muted">
            Blocked user IDs and IP addresses are refused at session start, and running sessions
            stop at their next heartbeat.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <FormControlLabel
            control={<Switch checked={all} onChange={(e) => setAll(e.target.checked)} />}
            label="Show ended"
          />
          {canManage ? (
            <Button
              size="sm"
              startIcon={<BlockRounded />}
              onClick={() => setBlocking({ type: 'user_id', value: '', editable: true })}
            >
              Block
            </Button>
          ) : null}
        </div>
      </div>
      <SortableTable
        caption="Blocks"
        columns={columns}
        rows={blocks.data}
        getRowId={(b) => String(b.id)}
        loading={blocks.isPending}
        error={blocks.isError}
        onRetry={() => void blocks.refetch()}
        defaultSort={{ key: 'created', dir: 'desc' }}
        empty={{
          title: all ? 'No blocks yet' : 'No active blocks',
          description: 'Block a viewer from their timeline, or turn on auto-block in Rules.',
        }}
      />
      <BlockDialog target={blocking} onClose={() => setBlocking(null)} />
      <UnblockDialog block={unblocking} onClose={() => setUnblocking(null)} />
    </Card>
  );
}
