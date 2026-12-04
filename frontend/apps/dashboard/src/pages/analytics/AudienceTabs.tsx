/** Watch-time tracking (per userId), Devices and browsers, and Blocked playback. */
import { Card, CardHeader } from '@vaultstream/ui';

import { SortableTable, type SortColumn } from '../../components/SortableTable';
import {
  useBlockedPlayback,
  useDevices,
  useWatchTime,
  type AnalyticsFilters,
  type BreakdownRow,
  type WatchTimeRow,
} from '../../lib/analytics';
import { countryName, formatDateTime, formatNumber, formatWatchTime } from '../../lib/format';
import { DailyChart, ShareBar, TabBody, Totals } from './parts';

// ----------------------------------------------------------------------------- watch time

export function WatchTimeTab({
  filters,
  onPickUser,
}: {
  filters: AnalyticsFilters;
  onPickUser: (userId: string) => void;
}) {
  const query = useWatchTime(filters);
  const columns: SortColumn<WatchTimeRow>[] = [
    {
      key: 'user',
      header: 'User ID',
      render: (r) => (
        <button
          type="button"
          className="font-mono text-sm text-primary hover:underline"
          onClick={() => onPickUser(r.user_id)}
          title="Show this viewer only"
        >
          {r.user_id}
        </button>
      ),
      sortValue: (r) => r.user_id,
    },
    {
      key: 'watch',
      header: 'Watch time',
      align: 'right',
      render: (r) => formatWatchTime(r.watch_seconds),
      sortValue: (r) => r.watch_seconds,
    },
    {
      key: 'views',
      header: 'Views',
      align: 'right',
      render: (r) => formatNumber(r.views),
      sortValue: (r) => r.views,
    },
    {
      key: 'videos',
      header: 'Videos',
      align: 'right',
      render: (r) => formatNumber(r.videos),
      sortValue: (r) => r.videos,
    },
    {
      key: 'last',
      header: 'Last seen',
      render: (r) => formatDateTime(r.last_seen),
      sortValue: (r) => r.last_seen,
    },
  ];
  return (
    <TabBody
      query={query}
      isEmpty={(d) => d.rows.length === 0}
      empty={{
        title: 'No viewer with a userId in this range',
        description: 'Pass userId when your server requests an OTP to track watch time per viewer.',
      }}
    >
      {(data) => (
        <Card padding="none">
          <div className="px-5 pt-4">
            <h2 className="font-heading text-h4 text-text">Watch time per viewer</h2>
            <p className="text-sm text-text-muted">
              Time actually played, by the userId your server put in the OTP.
            </p>
          </div>
          <div className="pt-3">
            <SortableTable
              caption="Watch time per viewer"
              columns={columns}
              rows={data.rows}
              getRowId={(r) => r.user_id}
              defaultSort={{ key: 'watch', dir: 'desc' }}
            />
          </div>
        </Card>
      )}
    </TabBody>
  );
}

// ----------------------------------------------------------------------------- devices

function breakdownColumns(
  name: string,
  label: (key: string) => string,
): SortColumn<BreakdownRow>[] {
  return [
    {
      key: 'key',
      header: name,
      render: (r) => <span className="font-medium text-text">{label(r.key)}</span>,
      sortValue: (r) => label(r.key),
    },
    { key: 'share', header: 'Share', render: (r) => <ShareBar share={r.share} /> },
    {
      key: 'views',
      header: 'Views',
      align: 'right',
      render: (r) => formatNumber(r.views),
      sortValue: (r) => r.views,
    },
    {
      key: 'watch',
      header: 'Watch time',
      align: 'right',
      render: (r) => formatWatchTime(r.watch_seconds),
      sortValue: (r) => r.watch_seconds,
    },
  ];
}

const plain = (key: string) => key || 'Unknown';
const BREAKDOWNS = [
  { key: 'devices', title: 'Devices', name: 'Device', label: plain },
  { key: 'browsers', title: 'Browsers', name: 'Browser', label: plain },
  { key: 'os', title: 'Operating systems', name: 'OS', label: plain },
  {
    key: 'countries',
    title: 'Countries',
    name: 'Country',
    label: (k: string) => (k ? countryName(k) : 'Unknown'),
  },
] as const;

export function DevicesTab({ filters }: { filters: AnalyticsFilters }) {
  const query = useDevices(filters);
  return (
    <TabBody
      query={query}
      isEmpty={(d) => !d.devices.length && !d.browsers.length && !d.countries.length}
      empty={{
        title: 'No plays in this range',
        description: 'Devices, browsers and countries show up once viewers play.',
      }}
    >
      {(data) => (
        <div className="grid gap-6 xl:grid-cols-2">
          {BREAKDOWNS.map((b) => (
            <Card padding="none" key={b.key}>
              <h2 className="px-5 pt-4 font-heading text-h4 text-text">{b.title}</h2>
              <div className="pt-3">
                <SortableTable
                  caption={b.title}
                  columns={breakdownColumns(b.name, b.label)}
                  rows={data[b.key]}
                  getRowId={(r) => r.key || 'unknown'}
                  defaultSort={{ key: 'views', dir: 'desc' }}
                  empty={{ title: 'Nothing recorded', compact: true }}
                />
              </div>
            </Card>
          ))}
        </div>
      )}
    </TabBody>
  );
}

// ----------------------------------------------------------------------------- blocked

export function BlockedTab({ filters }: { filters: AnalyticsFilters }) {
  const query = useBlockedPlayback(filters);
  return (
    <TabBody
      query={query}
      isEmpty={(d) => d.total === 0}
      empty={{
        title: 'No playback was refused in this range',
        description: 'Refusals by your domain, country, IP and block rules show up here.',
      }}
    >
      {(data) => (
        <>
          <Totals
            label="Blocked playback totals"
            metrics={[
              { label: 'Playbacks refused', value: formatNumber(data.total) },
              {
                label: 'Top reason',
                value: data.reasons[0]?.label ?? '—',
                hint: data.reasons[0] ? `${formatNumber(data.reasons[0].count)} times` : undefined,
              },
            ]}
          />
          <Card padding="md">
            <CardHeader title="Refused per day" />
            <DailyChart
              kind="bar"
              label="Refused playbacks per day"
              days={data.series.map((p) => p.date)}
              series={[
                {
                  key: 'count',
                  label: 'Refused',
                  color: 'var(--danger)',
                  data: data.series.map((p) => p.count),
                },
              ]}
            />
          </Card>
          <Card padding="none">
            <SortableTable
              caption="Refusals by reason"
              rows={data.reasons}
              getRowId={(r) => r.reason}
              defaultSort={{ key: 'count', dir: 'desc' }}
              columns={[
                {
                  key: 'label',
                  header: 'Reason',
                  render: (r) => (
                    <span className="grid">
                      <span className="font-medium text-text">{r.label}</span>
                      <span className="font-mono text-xs text-text-muted">{r.reason}</span>
                    </span>
                  ),
                  sortValue: (r) => r.label,
                },
                {
                  key: 'share',
                  header: 'Share',
                  render: (r) => <ShareBar share={data.total ? r.count / data.total : 0} />,
                },
                {
                  key: 'count',
                  header: 'Refused',
                  align: 'right',
                  render: (r) => formatNumber(r.count),
                  sortValue: (r) => r.count,
                },
              ]}
            />
          </Card>
        </>
      )}
    </TabBody>
  );
}
