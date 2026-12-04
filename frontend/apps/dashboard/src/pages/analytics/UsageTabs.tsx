/** Bandwidth and storage, Video usage and Views. */
import { Card, CardHeader, SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { SortableTable, type SortColumn } from '../../components/SortableTable';
import {
  useBandwidth,
  useVideoUsage,
  useViews,
  type AnalyticsFilters,
  type BandwidthRow,
  type VideoUsageRow,
} from '../../lib/analytics';
import {
  formatBytes,
  formatDuration,
  formatNumber,
  formatPercent,
  formatWatchTime,
  longDate,
} from '../../lib/format';
import { DailyChart, TabBody, Totals } from './parts';

// ----------------------------------------------------------------------------- bandwidth

const BANDWIDTH_COLUMNS: SortColumn<BandwidthRow>[] = [
  { key: 'date', header: 'Day (UTC)', render: (r) => longDate(r.date), sortValue: (r) => r.date },
  {
    key: 'bandwidth',
    header: 'Bandwidth',
    align: 'right',
    render: (r) => formatBytes(r.bandwidth_bytes),
    sortValue: (r) => r.bandwidth_bytes,
  },
  {
    key: 'storage',
    header: 'Storage',
    align: 'right',
    render: (r) => formatBytes(r.storage_bytes),
    sortValue: (r) => r.storage_bytes,
  },
  {
    key: 'views',
    header: 'Views',
    align: 'right',
    render: (r) => formatNumber(r.views),
    sortValue: (r) => r.views,
  },
];

export function BandwidthTab({ filters }: { filters: AnalyticsFilters }) {
  const query = useBandwidth(filters);
  const [metric, setMetric] = useState<'bandwidth' | 'storage'>('bandwidth');
  return (
    <TabBody
      query={query}
      empty={{ title: 'No days in this range' }}
      isEmpty={(d) => d.rows.length === 0}
    >
      {(data) => (
        <>
          <Totals
            label="Bandwidth and storage totals"
            metrics={[
              {
                label: 'Bandwidth',
                value: formatBytes(data.totals.bandwidth_bytes),
                hint: 'Estimated from the bitrate played',
              },
              { label: 'Storage now', value: formatBytes(data.totals.storage_bytes) },
              { label: 'Views', value: formatNumber(data.totals.views) },
            ]}
          />
          <Card padding="md">
            <CardHeader
              title="Per day"
              action={
                <SegmentedControl
                  size="sm"
                  aria-label="Chart"
                  value={metric}
                  onChange={setMetric}
                  options={[
                    { value: 'bandwidth', label: 'Bandwidth' },
                    { value: 'storage', label: 'Storage' },
                  ]}
                />
              }
            />
            <div className="pt-4">
              <DailyChart
                kind={metric === 'bandwidth' ? 'bar' : 'line'}
                label={metric === 'bandwidth' ? 'Bandwidth per day' : 'Storage per day'}
                days={data.rows.map((r) => r.date)}
                format={formatBytes}
                series={[
                  metric === 'bandwidth'
                    ? {
                        key: 'bandwidth',
                        label: 'Bandwidth',
                        color: 'var(--primary)',
                        data: data.rows.map((r) => r.bandwidth_bytes),
                      }
                    : {
                        key: 'storage',
                        label: 'Storage',
                        color: 'var(--accent)',
                        data: data.rows.map((r) => r.storage_bytes),
                      },
                ]}
              />
            </div>
          </Card>
          <Card padding="none">
            <SortableTable
              caption="Bandwidth and storage per day"
              columns={BANDWIDTH_COLUMNS}
              rows={data.rows}
              getRowId={(r) => r.date}
              defaultSort={{ key: 'date', dir: 'desc' }}
              maxHeight={480}
            />
          </Card>
        </>
      )}
    </TabBody>
  );
}

// ----------------------------------------------------------------------------- video usage

export function VideoUsageTab({
  filters,
  onOpenVideo,
}: {
  filters: AnalyticsFilters;
  onOpenVideo: (id: string) => void;
}) {
  const query = useVideoUsage(filters);
  const columns: SortColumn<VideoUsageRow>[] = [
    {
      key: 'title',
      header: 'Video',
      render: (r) => (
        <button
          type="button"
          className="grid text-left"
          onClick={() => onOpenVideo(r.video_id)}
          aria-label={`Views of ${r.title}`}
        >
          <span className="font-medium text-primary hover:underline">{r.title}</span>
          <span className="text-xs text-text-muted">
            {[r.folder, formatDuration(r.duration)].filter(Boolean).join(' · ')}
          </span>
        </button>
      ),
      sortValue: (r) => r.title,
    },
    {
      key: 'views',
      header: 'Views',
      align: 'right',
      render: (r) => formatNumber(r.views),
      sortValue: (r) => r.views,
    },
    {
      key: 'viewers',
      header: 'Viewers',
      align: 'right',
      render: (r) => formatNumber(r.viewers),
      sortValue: (r) => r.viewers,
    },
    {
      key: 'watch',
      header: 'Watch time',
      align: 'right',
      render: (r) => formatWatchTime(r.watch_seconds),
      sortValue: (r) => r.watch_seconds,
    },
    {
      key: 'avg',
      header: 'Avg per view',
      align: 'right',
      render: (r) => formatWatchTime(r.avg_watch_seconds),
      sortValue: (r) => r.avg_watch_seconds,
    },
    {
      key: 'completion',
      header: 'Completion',
      align: 'right',
      render: (r) => formatPercent(r.completion_rate),
      sortValue: (r) => r.completion_rate,
    },
    {
      key: 'bandwidth',
      header: 'Bandwidth',
      align: 'right',
      render: (r) => formatBytes(r.bandwidth_bytes),
      sortValue: (r) => r.bandwidth_bytes,
    },
  ];
  return (
    <TabBody
      query={query}
      isEmpty={(d) => d.rows.length === 0}
      empty={{
        title: 'No video was played in this range',
        description: 'Videos show up here once someone plays them.',
      }}
    >
      {(data) => (
        <Card padding="none">
          <SortableTable
            caption="Usage per video"
            columns={columns}
            rows={data.rows}
            getRowId={(r) => r.video_id}
            defaultSort={{ key: 'views', dir: 'desc' }}
          />
        </Card>
      )}
    </TabBody>
  );
}

// ----------------------------------------------------------------------------- views

export function ViewsTab({ filters }: { filters: AnalyticsFilters }) {
  const query = useViews(filters);
  return (
    <TabBody
      query={query}
      isEmpty={(d) => d.totals.views === 0}
      empty={{
        title: 'No views in this range',
        description: 'A view counts when a viewer starts playing.',
      }}
    >
      {(data) => (
        <>
          <Totals
            label="View totals"
            metrics={[
              { label: 'Views', value: formatNumber(data.totals.views) },
              { label: 'Viewers', value: formatNumber(data.totals.viewers), hint: 'By userId' },
              { label: 'Watch time', value: formatWatchTime(data.totals.watch_seconds) },
              {
                label: 'Completions',
                value: formatNumber(data.totals.completions),
                hint: data.totals.views
                  ? `${formatPercent(data.totals.completions / data.totals.views)} of views`
                  : undefined,
              },
            ]}
          />
          <Card padding="md">
            <CardHeader title="Views per day" />
            <div className="pt-4">
              <DailyChart
                label="Views, viewers and completions per day"
                days={data.series.map((p) => p.date)}
                series={[
                  {
                    key: 'views',
                    label: 'Views',
                    color: 'var(--primary)',
                    data: data.series.map((p) => p.views),
                  },
                  {
                    key: 'viewers',
                    label: 'Viewers',
                    color: 'var(--accent)',
                    data: data.series.map((p) => p.viewers),
                  },
                  {
                    key: 'completions',
                    label: 'Completions',
                    color: 'var(--success)',
                    data: data.series.map((p) => p.completions),
                  },
                ]}
              />
            </div>
          </Card>
        </>
      )}
    </TabBody>
  );
}
