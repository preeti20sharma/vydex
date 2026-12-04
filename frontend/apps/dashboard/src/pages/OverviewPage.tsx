import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import Alert from '@mui/material/Alert';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  KpiSparklineCard,
  Skeleton,
  SkeletonText,
  Stepper,
} from '@vaultstream/ui';
import { Link, useNavigate } from 'react-router';

import { useOverview, useSecuritySettings, type Overview } from '../lib/analytics';
import { formatBytes, formatHours, formatNumber } from '../lib/format';
import { can } from '../lib/permissions';
import { useApiKeys } from '../lib/playback';
import { useMe } from '../lib/queries';
import { sampleOverview } from '../lib/samples';
import { formatDate, useVideos } from '../lib/videos';
import { DailyChart } from './analytics/parts';
import { PageHeader } from '../components/PageHeader';
import { Poster, StatusPill } from './videos/parts';

function RecentUploads({ canUpload }: { canUpload: boolean }) {
  const { data, isPending, isError, refetch } = useVideos({ sort: 'newest', limit: 5 });
  const navigate = useNavigate();
  if (isPending) return <SkeletonText lines={4} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (!data?.results.length)
    return (
      <EmptyState
        compact
        title="No videos yet"
        description="Uploads appear here as they process."
        action={
          canUpload ? (
            <Button size="sm" onClick={() => navigate('/videos?upload=1')}>
              Upload video
            </Button>
          ) : undefined
        }
      />
    );
  return (
    <ul className="flex min-w-0 flex-col gap-1">
      {data.results.map((v) => (
        <li key={v.id}>
          <Link
            to={`/videos?video=${v.id}`}
            className="flex items-center gap-3 rounded-lg p-1.5 hover:bg-primary-soft"
          >
            <Poster video={v} className="w-20 shrink-0 rounded-md" showDuration={false} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-text">{v.title}</span>
              <span className="block text-xs text-text-muted">
                {formatDate(v.uploaded_at ?? v.created_at)}
              </span>
            </span>
            <span className="shrink-0">
              <StatusPill status={v.status} progress={v.progress} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Kpis({ overview, sample }: { overview: Overview; sample: boolean }) {
  const s = overview.series;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <KpiSparklineCard
        sample={sample}
        label="Views"
        value={formatNumber(overview.totals.views)}
        series={s.map((p) => p.views)}
        footnote={`${formatNumber(overview.totals.viewers)} viewers`}
      />
      <KpiSparklineCard
        sample={sample}
        label="Watch hours"
        value={formatHours(overview.totals.watch_hours)}
        series={s.map((p) => p.watch_hours)}
      />
      <KpiSparklineCard
        sample={sample}
        label="Bandwidth used"
        value={formatBytes(overview.totals.bandwidth_bytes)}
        series={s.map((p) => p.bandwidth_bytes)}
      />
      <KpiSparklineCard
        sample={sample}
        label="Storage"
        value={formatBytes(overview.totals.storage_bytes)}
        // Storage is a level, not a daily flow: a flat line at today's value.
        series={[overview.totals.storage_bytes, overview.totals.storage_bytes]}
        footnote="All renditions, now"
      />
      <KpiSparklineCard
        sample={sample}
        label="Piracy attempts blocked"
        value={formatNumber(overview.totals.blocked)}
        higherIsBetter={false}
        series={s.map((p) => p.blocked)}
      />
    </div>
  );
}

function Charts({ overview, sample }: { overview: Overview; sample: boolean }) {
  const days = overview.series.map((p) => p.date);
  const marker = sample ? <Badge label="Sample" appearance="outline" /> : undefined;
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <Card padding="md">
        <CardHeader title="Views, last 30 days" action={marker} />
        <DailyChart
          height={240}
          label={sample ? 'Sample views per day' : 'Views per day'}
          days={days}
          series={[
            {
              key: 'views',
              label: 'Views',
              color: 'var(--primary)',
              data: overview.series.map((p) => p.views),
            },
          ]}
        />
      </Card>
      <Card padding="md">
        <CardHeader title="Bandwidth, last 30 days" action={marker} />
        <DailyChart
          kind="bar"
          height={240}
          label={sample ? 'Sample bandwidth per day' : 'Bandwidth per day'}
          days={days}
          format={formatBytes}
          series={[
            {
              key: 'bandwidth',
              label: 'Bandwidth',
              color: 'var(--accent)',
              data: overview.series.map((p) => p.bandwidth_bytes),
            },
          ]}
        />
      </Card>
    </div>
  );
}

function Insights({ enabled }: { enabled: boolean }) {
  const overview = useOverview(enabled);
  if (!enabled) {
    return (
      <Alert severity="info">
        Ask an owner or admin for analytics access to see views, watch time and bandwidth here.
      </Alert>
    );
  }
  if (overview.isPending) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={150} />
        ))}
      </div>
    );
  }
  const data = overview.data?.data;
  if (overview.isError || !data) {
    return (
      <Card padding="md">
        <ErrorState description={overview.error?.message} onRetry={() => void overview.refetch()} />
      </Card>
    );
  }
  const sample = data.empty;
  const shown = sample ? sampleOverview() : data;
  return (
    <>
      <Kpis overview={shown} sample={sample} />
      <Charts overview={shown} sample={sample} />
    </>
  );
}

/** Four steps to a first protected embed; each ticks itself off from live data. */
function GettingStarted({ canUpload }: { canUpload: boolean }) {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const analytics = can(me, 'view_analytics');
  const security = can(me, 'manage_security');
  const developers = can(me, 'manage_developers');
  const overview = useOverview(analytics);
  const settings = useSecuritySettings(security);
  const keys = useApiKeys(developers);

  const steps = [
    {
      label: 'Upload a video',
      done: (me?.active?.usage.videos ?? 0) > 0,
      to: '/videos?upload=1',
      allowed: canUpload,
    },
    {
      label: 'Embed it',
      // A first view means the embed works on a real page.
      done: overview.data?.data
        ? !overview.data.data.empty && overview.data.data.totals.views > 0
        : false,
      to: '/videos',
      allowed: true,
    },
    {
      label: 'Whitelist your domain',
      done: (settings.data?.domains?.length ?? 0) > 0,
      to: '/security',
      allowed: security,
    },
    {
      label: 'Create an API key',
      done: (keys.data ?? []).some((k) => k.is_active),
      to: '/developers?tab=keys',
      allowed: developers,
    },
  ];
  const completed = steps.flatMap((s, i) => (s.done ? [i] : []));
  const next = steps.findIndex((s) => !s.done);
  const remaining = steps.length - completed.length;

  return (
    <Card>
      <CardHeader
        title="Get started"
        description={
          remaining
            ? `${remaining} of ${steps.length} steps left to your first protected embed.`
            : 'All set: your videos are protected and embedded.'
        }
        action={
          next >= 0 && steps[next]!.allowed ? (
            <Button size="sm" onClick={() => navigate(steps[next]!.to)}>
              {steps[next]!.label}
            </Button>
          ) : undefined
        }
      />
      <Stepper
        activeStep={next < 0 ? steps.length : next}
        completed={completed}
        steps={steps.map((s) => ({
          label: s.label,
          description: s.done ? 'Done' : undefined,
        }))}
      />
    </Card>
  );
}

export function OverviewPage() {
  const { data: me } = useMe();
  const first = me?.user.full_name?.split(' ')[0];
  const canUpload = can(me, 'upload');
  const analytics = can(me, 'view_analytics');
  const overview = useOverview(analytics);
  const empty = overview.data?.data?.empty;

  return (
    <>
      <PageHeader
        title={first ? `Welcome, ${first}` : 'Overview'}
        lede={
          empty
            ? 'Sample data until your first viewer plays a video.'
            : 'The last 30 days, in UTC days.'
        }
        action={
          analytics ? (
            <Link
              to="/analytics"
              className="inline-flex items-center text-sm font-semibold text-primary"
            >
              Analytics <ChevronRightRounded fontSize="small" />
            </Link>
          ) : undefined
        }
      />
      <Insights enabled={analytics} />
      {/* items-start: the checklist keeps its own height instead of stretching to the uploads list. */}
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <GettingStarted canUpload={canUpload} />
        <Card>
          <CardHeader
            title="Recent uploads"
            action={
              <Link
                to="/videos"
                className="inline-flex items-center text-sm font-semibold text-primary"
              >
                All videos <ChevronRightRounded fontSize="small" />
              </Link>
            }
          />
          <RecentUploads canUpload={canUpload} />
        </Card>
      </div>
    </>
  );
}
