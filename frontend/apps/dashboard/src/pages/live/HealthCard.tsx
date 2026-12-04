/**
 * Stream health: the latest sample (bitrate, fps, keyframe interval), viewers and peak, current
 * issues, and a small bitrate / fps chart. Samples arrive on the notifications socket
 * (`live.health`); the query polls as a fallback.
 */
import { LineChart } from '@mui/x-charts/LineChart';
import Alert from '@mui/material/Alert';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@vaultstream/ui';

import { formatNumber } from '../../lib/format';
import { ISSUE_LABEL, useStreamHealth, type HealthSample, type LiveStream } from '../../lib/live';
import { StatusBadge } from './parts';

const SAMPLE_TONE = { good: 'success', warning: 'warning', bad: 'danger' } as const;
const SAMPLE_LABEL = { good: 'Healthy', warning: 'Check encoder', bad: 'Problem' } as const;

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs font-medium text-text-muted">{label}</dt>
      <dd className="m-0 font-heading text-h4 tabular-nums text-text">
        {value}
        {unit ? <span className="ml-1 text-sm font-normal text-text-muted">{unit}</span> : null}
      </dd>
    </div>
  );
}

function SampleChart({
  samples,
  label,
  pick,
  color,
  unit,
}: {
  samples: HealthSample[];
  label: string;
  pick: (s: HealthSample) => number | null;
  color: string;
  unit: string;
}) {
  const data = samples.map(pick);
  const known = data.filter((n): n is number => n != null);
  const last = known[known.length - 1];
  return (
    <figure
      className="m-0 grid gap-1"
      aria-label={`${label} over the last ${samples.length} samples`}
    >
      <figcaption className="text-xs font-medium text-text-muted">
        {label}
        {last != null ? ` · now ${formatNumber(Math.round(last * 10) / 10)} ${unit}` : ''}
      </figcaption>
      <div aria-hidden className="h-36">
        <LineChart
          height={144}
          xAxis={[{ scaleType: 'point', data: samples.map((s) => clock(s.at)) }]}
          yAxis={[{ min: 0 }]}
          series={[{ id: label, label, color, data, showMark: false, curve: 'monotoneX' as const }]}
          margin={{ left: 4, right: 12, top: 8, bottom: 4 }}
          grid={{ horizontal: true }}
          hideLegend
        />
      </div>
      <p className="sr-only">
        {known.length
          ? `From ${formatNumber(Math.min(...known))} to ${formatNumber(Math.max(...known))} ${unit}.`
          : 'No values yet.'}
      </p>
    </figure>
  );
}

export function HealthCard({ stream }: { stream: LiveStream }) {
  const health = useStreamHealth(stream.id, stream.status === 'live');
  const data = health.data;
  const samples = data?.samples ?? [];
  const latest = samples[samples.length - 1];
  const live = (data?.status ?? stream.status) === 'live';

  let body;
  if (health.isPending) body = <Skeleton variant="rounded" height={220} />;
  else if (health.isError || !data)
    body = <ErrorState description={health.error?.message} onRetry={() => void health.refetch()} />;
  else
    body = (
      <div className="grid gap-4">
        <dl className="m-0 grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Metric
            label="Bitrate"
            value={latest ? formatNumber(latest.bitrate_kbps) : '—'}
            unit={latest ? 'Kbps' : undefined}
          />
          <Metric
            label="Frame rate"
            value={latest?.fps != null ? String(latest.fps) : '—'}
            unit={latest?.fps != null ? 'fps' : undefined}
          />
          <Metric
            label="Keyframe interval"
            value={latest?.keyframe_interval != null ? String(latest.keyframe_interval) : '—'}
            unit={latest?.keyframe_interval != null ? 's' : undefined}
          />
          <Metric label="Viewers" value={formatNumber(data.viewers)} />
          <Metric label="Peak viewers" value={formatNumber(data.peak_viewers)} />
        </dl>
        {latest && latest.issues.length ? (
          <Alert severity={latest.status === 'bad' ? 'error' : 'warning'}>
            <ul className="m-0 list-disc pl-4">
              {latest.issues.map((issue) => (
                <li key={issue}>{ISSUE_LABEL[issue] ?? issue}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {samples.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <SampleChart
              samples={samples}
              label="Bitrate"
              unit="Kbps"
              pick={(s) => s.bitrate_kbps}
              color="var(--primary)"
            />
            <SampleChart
              samples={samples}
              label="Frame rate"
              unit="fps"
              pick={(s) => s.fps}
              color="var(--accent)"
            />
          </div>
        ) : (
          <EmptyState
            compact
            title={live ? 'Waiting for the first sample' : 'No health data yet'}
            description="Samples arrive every 10 seconds while your encoder is connected."
          />
        )}
      </div>
    );

  return (
    <Card>
      <CardHeader
        title="Health"
        description={
          latest ? `Last sample at ${clock(latest.at)}.` : 'Bitrate, frame rate and keyframes.'
        }
        action={
          <span className="flex items-center gap-2">
            {latest ? (
              <Badge tone={SAMPLE_TONE[latest.status]} label={SAMPLE_LABEL[latest.status]} />
            ) : null}
            <StatusBadge status={data?.status ?? stream.status} />
          </span>
        }
      />
      {body}
    </Card>
  );
}
