/**
 * One stream: Overview (preview, health, ingest, connect guide, protection), Chat moderation,
 * Polls and quizzes, Embed code, Settings and past Broadcasts. The tab lives in `?tab=`.
 *
 * The moderator socket is opened here, so chat state and live poll results survive tab changes.
 */
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import StopRounded from '@mui/icons-material/StopRounded';
import Alert from '@mui/material/Alert';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ErrorState, Skeleton, TabPanel, Tabs, useToast } from '@vaultstream/ui';
import { useCallback, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';

import { ButtonLink } from '../../components/ButtonLink';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import {
  applySocketPoll,
  liveErrorMessage,
  removeSocketPoll,
  useStream,
  useStreamAction,
  type LiveAccess,
  type LiveStream,
  type SocketPoll,
} from '../../lib/live';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { ChatModeration } from './ChatModeration';
import { HealthCard } from './HealthCard';
import { ConnectGuide, IngestCard } from './IngestCard';
import { LiveEmbed } from './LiveEmbed';
import { useModeration } from './moderation';
import { LiveGate, SampleBadge, StatusBadge } from './parts';
import { PollComposer } from './PollComposer';
import { PreviewCard, ProtectionCard } from './PreviewCard';
import { SessionsTable } from './SessionsTable';
import { SettingsTab } from './SettingsTab';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'chat', label: 'Chat' },
  { value: 'polls', label: 'Polls and quizzes' },
  { value: 'embed', label: 'Embed' },
  { value: 'settings', label: 'Settings' },
  { value: 'broadcasts', label: 'Broadcasts' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'stream';

function Controls({ stream }: { stream: LiveStream }) {
  const toast = useToast();
  const start = useStreamAction(stream.id, 'start');
  const stop = useStreamAction(stream.id, 'stop');
  const [stopping, setStopping] = useState(false);
  const canStart = stream.status === 'scheduled' || stream.status === 'ended';
  const canStop = stream.status === 'live' || stream.status === 'idle';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canStart ? (
        <Button
          startIcon={<PlayArrowRounded />}
          loading={start.isPending}
          onClick={() =>
            start.mutate(undefined, {
              onSuccess: () => toast.success('Ready: connect your encoder to go live.'),
              onError: (e) => toast.error(liveErrorMessage(e)),
            })
          }
        >
          {stream.status === 'scheduled' ? 'Start now' : 'Start again'}
        </Button>
      ) : null}
      {canStop ? (
        <Button variant="destructive" startIcon={<StopRounded />} onClick={() => setStopping(true)}>
          Stop stream
        </Button>
      ) : null}
      <ConfirmDialog
        open={stopping}
        onClose={() => {
          setStopping(false);
          stop.reset();
        }}
        title="Stop the stream?"
        description={
          stream.status === 'live'
            ? `The encoder is disconnected and viewers see “This stream has ended”.${stream.record ? ' The broadcast is then recorded to your library.' : ''}`
            : 'Encoders can’t connect until you start the stream again.'
        }
        confirmLabel="Stop stream"
        variant="destructive"
        loading={stop.isPending}
        error={stop.error ? liveErrorMessage(stop.error) : null}
        onConfirm={() =>
          stop.mutate(undefined, {
            onSuccess: () => {
              setStopping(false);
              toast.success('Stream stopped.');
            },
          })
        }
      />
    </div>
  );
}

function StreamView({ access, id }: { access: LiveAccess; id: string }) {
  const client = useQueryClient();
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const stream = useStream(id);
  const canManage = can(me, 'manage_live');
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested) ? (requested as Tab) : 'overview';

  const onPoll = useCallback((poll: SocketPoll) => applySocketPoll(client, id, poll), [client, id]);
  const onPollRemoved = useCallback(
    (pollId: number) => removeSocketPoll(client, id, pollId),
    [client, id],
  );
  const moderation = useModeration(id, canManage && !!stream.data, { onPoll, onPollRemoved });

  const back = (
    <ButtonLink to="/live" variant="ghost" size="sm" startIcon={<ArrowBackRounded />}>
      All streams
    </ButtonLink>
  );

  if (stream.isPending) {
    return (
      <div className="grid gap-4">
        <div>{back}</div>
        <Skeleton variant="rounded" height={64} />
        <Skeleton variant="rounded" height={360} />
      </div>
    );
  }
  if (stream.isError || !stream.data) {
    const missing = stream.error instanceof ApiError && stream.error.status === 404;
    return (
      <div className="grid gap-4">
        <div>{back}</div>
        <ErrorState
          title={missing ? 'Stream not found' : undefined}
          description={missing ? 'It may have been deleted.' : stream.error?.message}
          onRetry={missing ? undefined : () => void stream.refetch()}
        />
      </div>
    );
  }

  const s = stream.data;
  return (
    <div>
      <div className="mb-2">{back}</div>
      <PageHeader
        title={s.title}
        lede={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={s.status} />
            {s.is_sample ? <SampleBadge /> : null}
            <span className="font-mono text-xs">{s.id}</span>
            {s.status === 'scheduled' && s.scheduled_at ? (
              <span>Starts {formatDateTime(s.scheduled_at)}</span>
            ) : null}
            {s.status === 'ended' && s.ended_at ? (
              <span>Ended {formatDateTime(s.ended_at)}</span>
            ) : null}
          </span>
        }
        action={canManage ? <Controls stream={s} /> : null}
      />
      {s.is_sample ? (
        <Alert severity="info" className="mb-4">
          This is a sample stream with made-up health data, chat and polls, so you can see how a
          broadcast looks. Create your own stream to go live.
        </Alert>
      ) : null}
      <Tabs
        aria-label="Stream sections"
        idPrefix={ID}
        items={TABS.map((t) => ({ value: t.value, label: t.label }))}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
      />
      <TabPanel idPrefix={ID} value="overview" current={tab}>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="grid content-start gap-6">
            <PreviewCard stream={s} />
            <HealthCard stream={s} />
          </div>
          <div className="grid content-start gap-6">
            <IngestCard stream={s} canManage={canManage} />
            <ConnectGuide />
            <ProtectionCard stream={s} />
          </div>
        </div>
      </TabPanel>
      <TabPanel idPrefix={ID} value="chat" current={tab}>
        {canManage ? (
          <ChatModeration
            stream={s}
            access={access}
            client={moderation.client}
            state={moderation.state}
          />
        ) : (
          <Alert severity="info">Moderating chat needs the Manage live permission.</Alert>
        )}
      </TabPanel>
      <TabPanel idPrefix={ID} value="polls" current={tab}>
        <PollComposer streamId={s.id} access={access} canManage={canManage} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="embed" current={tab}>
        <LiveEmbed streamId={s.id} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="settings" current={tab}>
        <SettingsTab stream={s} access={access} canManage={canManage} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="broadcasts" current={tab}>
        <SessionsTable streamId={s.id} />
      </TabPanel>
    </div>
  );
}

export function StreamDetailPage() {
  const { id = '' } = useParams();
  return <LiveGate title="Live">{(access) => <StreamView access={access} id={id} />}</LiveGate>;
}
