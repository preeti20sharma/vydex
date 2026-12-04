/** KPI tiles and the viewers ranked by risk, with the drill-down drawer and CSV export. */
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import InputAdornment from '@mui/material/InputAdornment';
import TablePagination from '@mui/material/TablePagination';
import TextField from '@mui/material/TextField';
import {
  Badge,
  Button,
  Card,
  DataTable,
  SegmentedControl,
  Skeleton,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useEffect, useState } from 'react';

import { GatedSample } from '../../components/GatedSample';
import {
  downloadPiracyCsv,
  usePiracySummary,
  usePiracyViewers,
  type BlockedEntity,
  type PiracySummary,
  type PiracyViewer,
  type ViewerFilters,
} from '../../lib/analytics';
import { formatDateTime, formatNumber } from '../../lib/format';
import { BlockDialog, UnblockDialog, WarnDialog, type BlockTarget } from './actions';
import { PRIORITY, viewerLabel } from './helpers';
import { ViewerDrawer } from './ViewerDrawer';

type PriorityFilter = 'all' | 'high' | 'medium' | 'low';

export function Kpis({ summary }: { summary: PiracySummary | undefined }) {
  const tiles = [
    {
      label: 'Total attempts',
      value: summary?.total_attempts,
      hint: 'Findings in the last 30 days',
    },
    { label: 'Blocked sessions', value: summary?.blocked_sessions, hint: 'Refused or stopped' },
    {
      label: 'Confirmed piracy',
      value: summary?.confirmed_piracy,
      hint: 'High priority or blocked',
    },
    { label: 'Flagged viewers', value: summary?.flagged_viewers, hint: 'Any finding' },
    { label: 'Active blocks', value: summary?.active_blocks, hint: 'User IDs and IPs' },
  ];
  return (
    <dl
      aria-label="Piracy summary"
      className="m-0 grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-3 xl:grid-cols-5"
    >
      {tiles.map((t) => (
        <div key={t.label}>
          <dt className="text-sm font-medium text-text-muted">{t.label}</dt>
          <dd className="m-0 font-heading text-h3 tabular-nums text-text">
            {t.value === undefined ? <Skeleton width={60} /> : formatNumber(t.value)}
          </dd>
          <dd className="m-0 text-xs text-text-muted">{t.hint}</dd>
        </div>
      ))}
    </dl>
  );
}

function columns(): Column<PiracyViewer>[] {
  return [
    {
      key: 'viewer',
      header: 'Viewer',
      render: (v) => (
        <span className="grid">
          <span className="font-mono text-sm font-medium text-text">{viewerLabel(v.viewer)}</span>
          <span className="text-xs text-text-muted">
            {v.user_id ? `${v.ip_count} IP${v.ip_count === 1 ? '' : 's'}` : 'No userId'}
            {v.countries.length ? ` · ${v.countries.join(', ')}` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'blocked',
      header: 'Blocked sessions',
      align: 'right',
      render: (v) => formatNumber(v.blocked_sessions),
    },
    {
      key: 'reason',
      header: 'Top reason',
      render: (v) => (
        <span className="grid">
          <span className="text-sm text-text">{v.top_reason_label || '—'}</span>
          <span className="text-xs text-text-muted">
            {formatNumber(v.findings)} finding{v.findings === 1 ? '' : 's'}
          </span>
        </span>
      ),
    },
    { key: 'score', header: 'Score', align: 'right', render: (v) => formatNumber(v.score) },
    {
      key: 'priority',
      header: 'Priority',
      render: (v) => <Badge tone={PRIORITY[v.priority].tone} label={PRIORITY[v.priority].label} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (v) => (
        <span className="flex flex-wrap gap-1">
          {v.blocked ? <Badge tone="danger" appearance="outline" label="Blocked" /> : null}
          {v.warned ? <Badge tone="warning" appearance="outline" label="Warned" /> : null}
          {!v.blocked && !v.warned ? <span className="text-sm text-text-muted">—</span> : null}
        </span>
      ),
    },
    { key: 'seen', header: 'Last seen', render: (v) => formatDateTime(v.last_seen) },
  ];
}

export function ViewersTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const summary = usePiracySummary();
  const [priority, setPriority] = useState<PriorityFilter>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const filters: ViewerFilters = {
    page,
    limit,
    q: q || undefined,
    priority: priority === 'all' ? undefined : priority,
  };
  const viewers = usePiracyViewers(filters);
  const [open, setOpen] = useState<PiracyViewer | null>(null);
  const [blocking, setBlocking] = useState<BlockTarget | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [unblocking, setUnblocking] = useState<BlockedEntity | null>(null);
  const [exporting, setExporting] = useState(false);

  const gated = summary.data?.gated || viewers.data?.gated;
  if (gated) {
    const envelope = summary.data?.gated ? summary.data : viewers.data;
    return (
      <GatedSample feature={envelope?.feature ?? 'piracy'} plan={envelope?.required_plan}>
        <div className="grid gap-6">
          <Kpis summary={summary.data?.sample} />
          <Card padding="none">
            <DataTable
              caption="Sample viewers"
              columns={columns()}
              rows={viewers.data?.sample?.rows}
              getRowId={(v) => v.viewer}
              loading={viewers.isPending}
            />
          </Card>
        </div>
      </GatedSample>
    );
  }

  const data = viewers.data?.data;
  const exportCsv = async () => {
    setExporting(true);
    try {
      const name = await downloadPiracyCsv({ priority: filters.priority, q: filters.q });
      toast.success(`Downloaded ${name}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid gap-6">
      <Kpis summary={summary.data?.data} />
      {summary.isError ? (
        <p role="alert" className="text-sm text-danger-strong">
          The summary could not be loaded.{' '}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => void summary.refetch()}
          >
            Try again
          </button>
        </p>
      ) : null}
      <Card padding="none">
        <div className="flex flex-wrap items-center gap-3 px-5 pb-3 pt-4">
          <SegmentedControl<PriorityFilter>
            size="sm"
            aria-label="Priority"
            value={priority}
            onChange={(value) => {
              setPriority(value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All' },
              {
                value: 'high',
                label: `High${summary.data?.data ? ` (${summary.data.data.by_priority.high ?? 0})` : ''}`,
              },
              {
                value: 'medium',
                label: `Medium${summary.data?.data ? ` (${summary.data.data.by_priority.medium ?? 0})` : ''}`,
              },
              {
                value: 'low',
                label: `Low${summary.data?.data ? ` (${summary.data.data.by_priority.low ?? 0})` : ''}`,
              },
            ]}
          />
          <TextField
            size="small"
            type="search"
            label="Search"
            placeholder="userId or IP address"
            className="min-w-56 flex-1 sm:max-w-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value.slice(0, 128))}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRounded fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <span className="flex-1" />
          <Button
            variant="outline"
            size="sm"
            startIcon={<DownloadRounded />}
            loading={exporting}
            onClick={() => void exportCsv()}
          >
            Export CSV
          </Button>
        </div>
        <DataTable
          caption="Viewers by risk"
          columns={columns()}
          rows={data?.rows}
          getRowId={(v) => v.viewer}
          loading={viewers.isPending}
          error={viewers.isError}
          onRetry={() => void viewers.refetch()}
          onRowClick={setOpen}
          empty={
            q || priority !== 'all'
              ? {
                  title: 'No viewer matches',
                  description: 'Clear the search or pick another priority.',
                }
              : {
                  title: 'No piracy findings in the last 30 days',
                  description:
                    'Viewers show up here when a rule fires: shared logins, automation, refused keys and more.',
                }
          }
        />
        {data && data.count > 0 ? (
          <TablePagination
            component="div"
            count={data.count}
            page={page - 1}
            rowsPerPage={limit}
            rowsPerPageOptions={[25, 50, 100]}
            onPageChange={(_e, next) => setPage(next + 1)}
            onRowsPerPageChange={(e) => {
              setLimit(Number(e.target.value));
              setPage(1);
            }}
          />
        ) : null}
      </Card>
      <ViewerDrawer
        viewer={open?.viewer ?? null}
        latestIp={open?.ip}
        canManage={canManage}
        onClose={() => setOpen(null)}
        onBlock={setBlocking}
        onWarn={setWarning}
        onUnblock={setUnblocking}
      />
      <BlockDialog target={blocking} onClose={() => setBlocking(null)} />
      <WarnDialog viewer={warning} onClose={() => setWarning(null)} />
      <UnblockDialog block={unblocking} onClose={() => setUnblocking(null)} />
    </div>
  );
}
