/**
 * Live: streams in three tabs (Active = live or waiting for the encoder, Scheduled, Past), the
 * create dialog, and the plan's live features. The tab lives in `?tab=`.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import Alert from '@mui/material/Alert';
import {
  Button,
  Card,
  Chip,
  DataTable,
  TabPanel,
  Tabs,
  type Column,
  type EmptyStateProps,
} from '@vaultstream/ui';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { PageHeader } from '../../components/PageHeader';
import { formatDateTime, formatNumber } from '../../lib/format';
import {
  CHAT_MODE_LABEL,
  dvrLabel,
  FEATURE_LABEL,
  useStreams,
  type LiveAccess,
  type LiveFeatures,
  type LiveStream,
  type StreamTab,
} from '../../lib/live';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { DocsLink } from '../developers/shared';
import { CreateStreamDialog } from './CreateStreamDialog';
import { LiveGate, SampleBadge, StatusBadge } from './parts';

const TABS = [
  { value: 'active', label: 'Active' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'past', label: 'Past' },
] as const;

const ID = 'live';
const LEDE =
  'Encrypted live streams with domain restriction, chat and polls. Recordings become protected videos.';

function columns(tab: StreamTab): Column<LiveStream>[] {
  const title: Column<LiveStream> = {
    key: 'title',
    header: 'Stream',
    render: (s) => (
      <span className="grid gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <Link to={`/live/${s.id}`} className="font-medium text-text hover:underline">
            {s.title}
          </Link>
          {s.is_sample ? <SampleBadge /> : null}
        </span>
        <span className="font-mono text-xs text-text-muted">{s.id}</span>
      </span>
    ),
  };
  const status: Column<LiveStream> = {
    key: 'status',
    header: 'Status',
    render: (s) => <StatusBadge status={s.status} />,
  };
  const settings: Column<LiveStream> = {
    key: 'settings',
    header: 'Settings',
    render: (s) => (
      <span className="text-sm text-text-muted">
        Chat {CHAT_MODE_LABEL[s.chat_mode].toLowerCase()} · DVR{' '}
        {s.dvr_enabled ? dvrLabel(s.dvr_window) : 'off'} · {s.record ? 'Recorded' : 'Not recorded'}
        {s.latency_mode === 'low' ? ' · Low latency' : ''}
      </span>
    ),
  };
  if (tab === 'scheduled')
    return [
      title,
      status,
      {
        key: 'when',
        header: 'Starts',
        render: (s) => formatDateTime(s.scheduled_at),
      },
      settings,
    ];
  if (tab === 'past')
    return [
      title,
      status,
      { key: 'ended', header: 'Ended', render: (s) => formatDateTime(s.ended_at) || '—' },
      {
        key: 'peak',
        header: 'Peak viewers',
        align: 'right',
        render: (s) => formatNumber(s.last_session?.peak_viewers ?? 0),
      },
      settings,
    ];
  return [
    title,
    status,
    {
      key: 'viewers',
      header: 'Viewers',
      align: 'right',
      render: (s) => (s.status === 'live' ? formatNumber(s.viewers) : '—'),
    },
    settings,
  ];
}

const EMPTY: Record<StreamTab, EmptyStateProps> = {
  active: {
    title: 'No active streams',
    description: 'Create a stream, then connect OBS or any RTMP or SRT encoder to go live.',
  },
  scheduled: {
    title: 'Nothing scheduled',
    description: 'Schedule a stream to list it here before it starts.',
  },
  past: {
    title: 'No past streams yet',
    description: 'Streams you stop show up here, with their recordings.',
  },
};

function StreamList({ tab, onCreate }: { tab: StreamTab; onCreate: (() => void) | null }) {
  const navigate = useNavigate();
  const streams = useStreams(tab);
  return (
    <Card padding="none">
      <DataTable
        caption={`${TABS.find((t) => t.value === tab)?.label} streams`}
        columns={columns(tab)}
        rows={streams.data}
        loading={streams.isPending}
        error={streams.isError}
        onRetry={() => void streams.refetch()}
        getRowId={(s) => s.id}
        onRowClick={(s) => navigate(`/live/${s.id}`)}
        empty={{
          ...EMPTY[tab],
          action:
            onCreate && tab !== 'past' ? (
              <Button startIcon={<AddRounded />} onClick={onCreate}>
                Create stream
              </Button>
            ) : undefined,
        }}
      />
    </Card>
  );
}

function PlanSummary({ access }: { access: LiveAccess }) {
  const features = Object.keys(FEATURE_LABEL) as (keyof LiveFeatures)[];
  return (
    <section aria-label="Live plan" className="mb-5 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-text">
        {access.trial ? 'Free trial' : (access.plan_name ?? 'Live plan')}
      </span>
      {access.concurrent_viewers ? (
        <span className="text-text-muted">
          · up to {formatNumber(access.concurrent_viewers)} concurrent viewers
        </span>
      ) : null}
      <span className="flex flex-wrap gap-1.5">
        {features.map((f) => (
          <Chip
            key={f}
            size="small"
            variant="outlined"
            icon={
              access.features[f] ? (
                <CheckRounded fontSize="small" />
              ) : (
                <LockRounded fontSize="small" />
              )
            }
            label={FEATURE_LABEL[f]}
            className={access.features[f] ? '' : 'opacity-60'}
            title={access.features[f] ? undefined : 'Needs a higher live plan'}
          />
        ))}
      </span>
    </section>
  );
}

function LiveStreams({ access }: { access: LiveAccess }) {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const requested = params.get('tab');
  const tab: StreamTab = TABS.some((t) => t.value === requested)
    ? (requested as StreamTab)
    : 'active';
  const canManage = can(me, 'manage_live');
  const onCreate = canManage ? () => setCreating(true) : null;

  return (
    <div>
      <PageHeader
        title="Live"
        lede={LEDE}
        action={
          <div className="flex flex-wrap items-center gap-4">
            <DocsLink page="live">Live streaming guide</DocsLink>
            {onCreate ? (
              <Button startIcon={<AddRounded />} onClick={onCreate}>
                Create stream
              </Button>
            ) : null}
          </div>
        }
      />
      <PlanSummary access={access} />
      {!canManage ? (
        <Alert severity="info" className="mb-4">
          You can watch streams and their health. Ask an owner, admin or uploader to create or run
          streams.
        </Alert>
      ) : null}
      <Tabs
        aria-label="Streams"
        idPrefix={ID}
        items={TABS.map((t) => ({ value: t.value, label: t.label }))}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
      />
      {TABS.map((t) => (
        <TabPanel key={t.value} idPrefix={ID} value={t.value} current={tab}>
          <StreamList tab={t.value} onCreate={onCreate} />
        </TabPanel>
      ))}
      {canManage ? (
        <CreateStreamDialog open={creating} access={access} onClose={() => setCreating(false)} />
      ) : null}
    </div>
  );
}

export function LivePage() {
  return (
    <LiveGate title="Live" lede={LEDE}>
      {(access) => <LiveStreams access={access} />}
    </LiveGate>
  );
}
