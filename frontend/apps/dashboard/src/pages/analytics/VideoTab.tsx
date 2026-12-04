/** Per-video views: pick a video, then its daily series, completion and 5-second heatmap. */
import OndemandVideoRounded from '@mui/icons-material/OndemandVideoRounded';
import { Card, CardHeader, EmptyState } from '@vaultstream/ui';

import { VideoPicker } from '../../components/VideoPicker';
import { useVideoAnalytics, type AnalyticsFilters } from '../../lib/analytics';
import {
  formatBytes,
  formatDuration,
  formatNumber,
  formatPercent,
  formatWatchTime,
} from '../../lib/format';
import { DailyChart, Heatmap, TabBody, Totals } from './parts';

export function VideoTab({
  filters,
  onPick,
}: {
  filters: AnalyticsFilters;
  onPick: (id: string | null) => void;
}) {
  const query = useVideoAnalytics(filters.video, filters);
  return (
    <div className="grid gap-6">
      <VideoPicker
        className="max-w-md"
        size="medium"
        label="Video to show"
        value={filters.video}
        onChange={onPick}
      />
      {!filters.video ? (
        <EmptyState
          icon={<OndemandVideoRounded />}
          title="Pick a video"
          description="Search by title above to see its daily views, how far viewers get and which parts they watch most."
        />
      ) : (
        <TabBody
          query={query}
          isEmpty={(d) => d.totals.views === 0}
          empty={{
            title: 'No plays of this video in this range',
            description: 'Try a longer period, or clear the folder and user filters.',
          }}
        >
          {(data) => (
            <>
              <h2 className="font-heading text-h4 text-text">
                {data.video.title}
                {data.video.duration ? (
                  <span className="ml-2 text-sm font-normal text-text-muted">
                    {formatDuration(data.video.duration)}
                  </span>
                ) : null}
              </h2>
              <Totals
                label="Video totals"
                metrics={[
                  { label: 'Views', value: formatNumber(data.totals.views) },
                  { label: 'Viewers', value: formatNumber(data.totals.viewers) },
                  {
                    label: 'Watch time',
                    value: formatWatchTime(data.totals.watch_seconds),
                    hint: `${formatWatchTime(data.totals.avg_watch_seconds)} per view`,
                  },
                  {
                    label: 'Completion rate',
                    value: formatPercent(data.totals.completion_rate),
                    hint: `${formatNumber(data.totals.completions)} completions · ${formatBytes(
                      data.totals.bandwidth_bytes,
                    )} served`,
                  },
                ]}
              />
              <Card padding="md">
                <CardHeader title="Views per day" />
                <DailyChart
                  label="Views and completions per day"
                  days={data.series.map((p) => p.date)}
                  series={[
                    {
                      key: 'views',
                      label: 'Views',
                      color: 'var(--primary)',
                      data: data.series.map((p) => p.views),
                    },
                    {
                      key: 'completions',
                      label: 'Completions',
                      color: 'var(--success)',
                      data: data.series.map((p) => p.completions),
                    },
                  ]}
                />
              </Card>
              <Card padding="md">
                <CardHeader
                  title="Engagement heatmap"
                  description="Plays in each 5-second slice. Peaks show the parts viewers rewatch; a fade shows where they leave."
                />
                <Heatmap buckets={data.heatmap} duration={data.video.duration} />
              </Card>
            </>
          )}
        </TabBody>
      )}
    </div>
  );
}
