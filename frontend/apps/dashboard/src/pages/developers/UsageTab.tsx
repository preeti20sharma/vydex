/** Public API usage: 30 days of requests, errors and 429s, overall and per key. */
import { LineChart } from '@mui/x-charts/LineChart';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import {
  Badge,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorState,
  Skeleton,
  type Column,
} from '@vaultstream/ui';

import { useApiUsage, type UsageKey, type UsageReport } from '../../lib/developers';
import { LEVEL_LABEL } from './ApiKeysTab';
import { formatNumber } from './helpers';
import { DocsLink } from './shared';

const SERIES = [
  { key: 'requests', label: 'Requests', color: 'var(--primary)' },
  { key: 'errors', label: 'Errors', color: 'var(--danger)' },
  { key: 'throttled', label: 'Throttled (429)', color: 'var(--warning)' },
] as const;

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

function Totals({ report }: { report: UsageReport }) {
  const rate = report.totals.requests ? (report.totals.errors / report.totals.requests) * 100 : 0;
  return (
    <dl className="m-0 grid gap-4 sm:grid-cols-4">
      {SERIES.map((s) => (
        <div key={s.key}>
          <dt className="text-sm font-medium text-text-muted">{s.label}</dt>
          <dd className="m-0 font-heading text-h3 tabular-nums text-text">
            {formatNumber(report.totals[s.key])}
          </dd>
        </div>
      ))}
      <div>
        <dt className="text-sm font-medium text-text-muted">Error rate</dt>
        <dd className="m-0 font-heading text-h3 tabular-nums text-text">{rate.toFixed(1)}%</dd>
      </div>
    </dl>
  );
}

export function UsageChart({ report }: { report: UsageReport }) {
  const dates = report.total.map((p) => shortDate(p.date));
  return (
    <figure className="m-0" aria-label="API requests, errors and throttled requests per day">
      <div aria-hidden className="h-72">
        <LineChart
          height={288}
          xAxis={[{ scaleType: 'point', data: dates }]}
          yAxis={[{ min: 0 }]}
          series={SERIES.map((s) => ({
            id: s.key,
            label: s.label,
            color: s.color,
            data: report.total.map((p) => p[s.key]),
            showMark: false,
            curve: 'monotoneX' as const,
          }))}
          margin={{ left: 8, right: 16, top: 16, bottom: 8 }}
          grid={{ horizontal: true }}
        />
      </div>
      <figcaption className="sr-only">
        From {report.start} to {report.end}: {report.totals.requests} requests,{' '}
        {report.totals.errors} errors and {report.totals.throttled} throttled.
      </figcaption>
    </figure>
  );
}

export function UsageTab() {
  const usage = useApiUsage();
  const report = usage.data;
  const quiet = report && report.totals.requests === 0;

  const columns: Column<UsageKey>[] = [
    {
      key: 'name',
      header: 'Key',
      render: (k) => (
        <span className="grid">
          <span className="font-medium text-text">{k.name}</span>
          <span className="font-mono text-xs text-text-muted">
            vsk_{k.prefix}_… · {LEVEL_LABEL[k.level] ?? k.level}
          </span>
        </span>
      ),
    },
    {
      key: 'trend',
      header: 'Last 30 days',
      render: (k) => (
        <span aria-hidden className="block h-8 w-32">
          <SparkLineChart
            data={k.series.map((p) => p.requests)}
            height={32}
            width={128}
            curve="natural"
            area
            color="var(--primary)"
          />
        </span>
      ),
    },
    {
      key: 'requests',
      header: 'Requests',
      align: 'right',
      render: (k) => formatNumber(k.totals.requests),
    },
    {
      key: 'errors',
      header: 'Errors',
      align: 'right',
      render: (k) => formatNumber(k.totals.errors),
    },
    {
      key: 'throttled',
      header: '429s',
      align: 'right',
      render: (k) => formatNumber(k.totals.throttled),
    },
    {
      key: 'status',
      header: 'Status',
      render: (k) =>
        k.is_active ? <Badge tone="success" label="Active" /> : <Badge label="Revoked" />,
    },
  ];

  return (
    <div className="grid gap-6">
      <Card padding="md">
        <CardHeader
          title="API usage"
          description={
            report
              ? `Requests to the public API from ${shortDate(report.start)} to ${shortDate(report.end)}, all keys. Errors count every 4xx and 5xx answer, 429s included.`
              : 'Requests to the public API over the last 30 days, all keys.'
          }
          action={<DocsLink page="rateLimits">Rate limits</DocsLink>}
        />
        <div className="grid gap-5 pt-4">
          {usage.isPending ? (
            <Skeleton variant="rounded" height={288} />
          ) : usage.isError || !report ? (
            <ErrorState onRetry={() => void usage.refetch()} />
          ) : (
            <>
              <Totals report={report} />
              {quiet ? (
                <EmptyState
                  compact
                  title="No API requests in the last 30 days"
                  description="Requests made with any of your keys show up here the next time you look."
                  action={<DocsLink page="quickstart">Make your first request</DocsLink>}
                />
              ) : (
                <UsageChart report={report} />
              )}
            </>
          )}
        </div>
      </Card>
      <Card padding="none">
        <div className="px-5 pt-4">
          <h2 className="font-heading text-h4 text-text">By key</h2>
          <p className="text-sm text-text-muted">Keys used in the last 30 days.</p>
        </div>
        <div className="pt-3">
          <DataTable
            caption="API usage by key"
            columns={columns}
            rows={report?.keys}
            getRowId={(k) => String(k.id)}
            loading={usage.isPending}
            error={usage.isError}
            onRetry={() => void usage.refetch()}
            empty={{
              title: 'No key was used in the last 30 days',
              description: 'Once your server calls the API, each key’s traffic shows here.',
            }}
          />
        </div>
      </Card>
      <p className="flex flex-wrap gap-x-5 gap-y-2">
        <DocsLink page="rateLimits">Rate limits and idempotency</DocsLink>
        <DocsLink page="errors">Error codes</DocsLink>
        <DocsLink page="apiReference">API reference</DocsLink>
      </p>
    </div>
  );
}
