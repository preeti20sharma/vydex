/** Past broadcasts of a stream, with each one's recording and a link to the recorded video. */
import { Badge, Card, CardHeader, DataTable, type Column } from '@vaultstream/ui';
import { Link } from 'react-router';

import { formatDateTime, formatDuration, formatNumber } from '../../lib/format';
import {
  RECORDING_LABEL,
  useSessions,
  type LiveSession,
  type RecordingStatus,
} from '../../lib/live';

const RECORDING_TONE = {
  off: 'neutral',
  pending: 'warning',
  processing: 'primary',
  ready: 'success',
  failed: 'danger',
} as const satisfies Record<RecordingStatus, string>;

const END_REASON: Record<string, string> = {
  stopped: 'Stopped',
  disconnected: 'Encoder disconnected',
  lost: 'Signal lost',
};

const columns: Column<LiveSession>[] = [
  {
    key: 'started',
    header: 'Started',
    render: (s) => (
      <span className="grid">
        <span className="text-text">{formatDateTime(s.started_at)}</span>
        {s.status === 'active' ? (
          <span className="text-xs text-danger-strong">On air now</span>
        ) : null}
      </span>
    ),
  },
  {
    key: 'duration',
    header: 'Duration',
    render: (s) => (s.duration != null ? formatDuration(s.duration) : '—'),
  },
  {
    key: 'peak',
    header: 'Peak viewers',
    align: 'right',
    render: (s) => formatNumber(s.peak_viewers ?? 0),
  },
  {
    key: 'end',
    header: 'Ended',
    render: (s) =>
      s.end_reason ? (END_REASON[s.end_reason] ?? s.end_reason) : s.status === 'active' ? '—' : '',
  },
  {
    key: 'recording',
    header: 'Recording',
    render: (s) => {
      const status = s.recording_status ?? 'off';
      return (
        <span className="grid justify-items-start gap-1">
          <Badge tone={RECORDING_TONE[status]} label={RECORDING_LABEL[status]} />
          {status === 'failed' && s.recording_error ? (
            <span className="text-xs text-text-muted">{s.recording_error}</span>
          ) : null}
        </span>
      );
    },
  },
  {
    key: 'video',
    header: 'Video',
    render: (s) =>
      s.video ? (
        <Link
          to={`/videos?video=${s.video.id}`}
          className="font-medium text-primary hover:underline"
        >
          {s.video.title}
        </Link>
      ) : (
        <span className="text-text-muted">—</span>
      ),
  },
];

export function SessionsTable({ streamId }: { streamId: string }) {
  const sessions = useSessions(streamId);
  return (
    <Card padding="none">
      <div className="p-6 pb-2">
        <CardHeader
          title="Broadcasts"
          description="Every time an encoder went live on this stream. Recorded broadcasts become encrypted videos in the “Live recordings” folder, with your watermark."
        />
      </div>
      <DataTable
        caption="Broadcasts"
        columns={columns}
        rows={sessions.data}
        loading={sessions.isPending}
        error={sessions.isError}
        onRetry={() => void sessions.refetch()}
        getRowId={(s) => String(s.id)}
        empty={{
          title: 'No broadcasts yet',
          description: 'They appear here once an encoder has gone live on this stream.',
        }}
      />
    </Card>
  );
}
