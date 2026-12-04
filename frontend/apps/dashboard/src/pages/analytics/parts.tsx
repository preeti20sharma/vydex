/** Building blocks the Analytics tabs share: the four states, totals, daily charts, the heatmap. */
import { BarChart } from '@mui/x-charts/BarChart';
import { LineChart } from '@mui/x-charts/LineChart';
import type { UseQueryResult } from '@tanstack/react-query';
import { EmptyState, ErrorState, Skeleton, type EmptyStateProps } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import { GatedSample } from '../../components/GatedSample';
import type { Envelope, Range } from '../../lib/analytics';
import { ApiError } from '../../lib/api';
import { formatDuration, longDate, shortDate } from '../../lib/format';

const FILTER_ERRORS: Record<string, string> = {
  invalid_date: 'Check the dates',
  invalid_range: 'Check the date range',
  folder_not_found: 'That folder no longer exists',
  video_not_found: 'That video no longer exists',
};

/** Loading, error (with retry), gated sample, empty, or the tab itself. */
export function TabBody<T extends { range: Range }>({
  query,
  isEmpty,
  empty,
  children,
}: {
  query: UseQueryResult<Envelope<T>>;
  isEmpty?: (data: T) => boolean;
  empty: EmptyStateProps;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <div className="grid gap-4" aria-busy="true" aria-label="Loading">
        <Skeleton variant="rounded" height={72} />
        <Skeleton variant="rounded" height={280} />
      </div>
    );
  }
  if (query.isError || !query.data) {
    const error = query.error instanceof ApiError ? query.error : null;
    return (
      <ErrorState
        title={(error && FILTER_ERRORS[error.code]) || undefined}
        description={error?.message}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const envelope = query.data;
  if (envelope.gated) {
    return envelope.sample ? (
      <GatedSample feature={envelope.feature} plan={envelope.required_plan}>
        {children(envelope.sample)}
      </GatedSample>
    ) : (
      <GatedSample feature={envelope.feature} plan={envelope.required_plan}>
        <Skeleton variant="rounded" height={320} />
      </GatedSample>
    );
  }
  const data = envelope.data;
  if (!data) return <ErrorState onRetry={() => void query.refetch()} />;
  return (
    <div className="grid gap-6" aria-busy={query.isFetching || undefined}>
      <RangeNote range={data.range} />
      {isEmpty?.(data) ? <EmptyState {...empty} /> : children(data)}
    </div>
  );
}

export function RangeNote({ range }: { range: Range }) {
  return (
    <p className="text-sm text-text-muted">
      {longDate(range.start)} to {longDate(range.end)} (UTC).
      {range.clamped ? (
        <span className="font-semibold text-warning-strong">
          {' '}
          Your plan keeps analytics from {longDate(range.start)}, so earlier days are left out.
        </span>
      ) : null}
    </p>
  );
}

export interface Metric {
  label: string;
  value: string;
  hint?: string;
}

export function Totals({ metrics, label }: { metrics: Metric[]; label: string }) {
  return (
    <dl
      aria-label={label}
      className="m-0 grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-4"
    >
      {metrics.map((m) => (
        <div key={m.label}>
          <dt className="text-sm font-medium text-text-muted">{m.label}</dt>
          <dd className="m-0 font-heading text-h3 tabular-nums text-text">{m.value}</dd>
          {m.hint ? <dd className="m-0 text-xs text-text-muted">{m.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  data: number[];
}

/** One value per UTC day: a line or bar chart, with an sr-only summary for screen readers. */
export function DailyChart({
  days,
  series,
  kind = 'line',
  format = (n) => n.toLocaleString(),
  label,
  height = 280,
}: {
  days: string[];
  series: ChartSeries[];
  kind?: 'line' | 'bar';
  format?: (n: number) => string;
  label: string;
  height?: number;
}) {
  const x = days.map(shortDate);
  const valueFormatter = (v: number | null) => (v == null ? '' : format(v));
  const common = {
    height,
    yAxis: [{ min: 0, valueFormatter: (v: number) => format(v), width: 64 }],
    margin: { left: 8, right: 16, top: 16, bottom: 8 },
    grid: { horizontal: true },
  };
  return (
    <figure className="m-0" aria-label={label}>
      <div aria-hidden style={{ height }}>
        {kind === 'bar' ? (
          <BarChart
            {...common}
            xAxis={[{ scaleType: 'band', data: x }]}
            series={series.map((s) => ({
              id: s.key,
              label: s.label,
              color: s.color,
              data: s.data,
              valueFormatter,
            }))}
          />
        ) : (
          <LineChart
            {...common}
            xAxis={[{ scaleType: 'point', data: x }]}
            series={series.map((s) => ({
              id: s.key,
              label: s.label,
              color: s.color,
              data: s.data,
              valueFormatter,
              showMark: false,
              curve: 'monotoneX' as const,
            }))}
          />
        )}
      </div>
      <figcaption className="sr-only">
        {label}
        {days.length ? `, ${longDate(days[0]!)} to ${longDate(days[days.length - 1]!)}` : ''}:{' '}
        {series
          .map((s) => `${s.label} ${format(s.data.reduce((sum, n) => sum + n, 0))} in total`)
          .join(', ')}
        .
      </figcaption>
    </figure>
  );
}

/** Plays per 5-second slice of the video: darker means more plays. */
export function Heatmap({
  buckets,
  duration,
}: {
  buckets: { start: number; views: number }[];
  duration: number | null;
}) {
  if (!buckets.length) {
    return (
      <EmptyState
        compact
        title="No plays in this period"
        description="The heatmap fills in as viewers watch."
      />
    );
  }
  const max = Math.max(1, ...buckets.map((b) => b.views));
  const peak = buckets.reduce((a, b) => (b.views > a.views ? b : a), buckets[0]!);
  const end = duration ?? (buckets[buckets.length - 1]?.start ?? 0) + 5;
  const span = (start: number) => `${formatDuration(start)}–${formatDuration(start + 5)}`;
  return (
    <figure className="m-0 grid gap-2">
      <div
        role="img"
        aria-label={`Engagement heatmap in 5-second slices. Most played: ${span(peak.start)}, ${peak.views} plays.`}
        className="flex h-12 w-full overflow-hidden rounded-lg border border-border"
      >
        {buckets.map((b) => (
          <span
            key={b.start}
            title={`${span(b.start)}: ${b.views} plays`}
            className="h-full min-w-0 flex-1"
            style={{
              backgroundColor: `color-mix(in srgb, var(--primary) ${Math.round(
                8 + (b.views / max) * 92,
              )}%, var(--card))`,
            }}
          />
        ))}
      </div>
      <figcaption className="flex justify-between text-xs text-text-muted">
        <span>0:00</span>
        <span>
          Most played: {span(peak.start)} ({peak.views.toLocaleString()} plays)
        </span>
        <span>{formatDuration(end)}</span>
      </figcaption>
    </figure>
  );
}

/** A thin bar for a 0 to 1 share, with the percentage as text. */
export function ShareBar({ share }: { share: number }) {
  const pct = Math.max(0, Math.min(1, share)) * 100;
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-1.5 w-24 overflow-hidden rounded-full bg-border">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
      <span className="tabular-nums">{pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%</span>
    </span>
  );
}
