/**
 * Live streaming data for the dashboard: plan access, streams, health, broadcasts (sessions),
 * polls, and the realtime `live.status` / `live.health` events from the notifications socket.
 *
 * Chat moderation runs over its own WebSocket (pages/live/moderation.ts); everything else is REST.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';

import { api, ApiError, unwrap } from './api';

export type LiveAccess = Schemas['LiveAccess'];
export type LiveFeatures = Schemas['LiveFeatures'];
export type LiveStream = Schemas['LiveStream'];
export type LiveStatus = Schemas['LiveStatusEnum'];
export type LiveSession = Schemas['LiveSession'];
export type HealthSample = Schemas['HealthSample'];
export type StreamHealth = Schemas['StreamHealth'];
export type Ingest = Schemas['Ingest'];
export type CreatedStream = Schemas['CreatedStream'];
export type RotatedKey = Schemas['RotatedKey'];
export type ChatMode = Schemas['ChatModeEnum'];
export type LatencyMode = Schemas['LatencyModeEnum'];
export type RecordingStatus = Schemas['RecordingStatusEnum'];
export type StreamInput = Schemas['SaveStreamRequest'];
export type StreamChanges = Schemas['PatchedSaveStreamRequest'];
export type Poll = Omit<Schemas['Poll'], 'options'> & { options: string[] };
export type PollKind = Schemas['PollKindEnum'];
export type PollInput = Schemas['SavePollRequest'];
export type Mute = Schemas['Mute'];

export type StreamTab = 'active' | 'scheduled' | 'past';

export const liveKeys = {
  all: ['live'] as const,
  access: ['live', 'access'] as const,
  lists: ['live', 'streams'] as const,
  list: (tab: StreamTab) => ['live', 'streams', tab] as const,
  detail: (id: string) => ['live', 'stream', id] as const,
  health: (id: string) => ['live', 'health', id] as const,
  sessions: (id: string) => ['live', 'sessions', id] as const,
  polls: (id: string) => ['live', 'polls', id] as const,
};

/** How many health samples the chart keeps (the server keeps the last 90). */
export const MAX_SAMPLES = 90;

// ----------------------------------------------------------------------------- labels

export const STATUS_LABEL: Record<LiveStatus, string> = {
  live: 'Live',
  idle: 'Ready for encoder',
  scheduled: 'Scheduled',
  ended: 'Ended',
};

export const STATUS_TONE = {
  live: 'danger',
  idle: 'primary',
  scheduled: 'accent',
  ended: 'neutral',
} as const satisfies Record<LiveStatus, string>;

export const CHAT_MODE_LABEL: Record<ChatMode, string> = {
  anonymous: 'Anonymous',
  authenticated: 'Authenticated',
  off: 'Off',
};

export const LATENCY_LABEL: Record<LatencyMode, string> = {
  normal: 'Normal (12–20 s)',
  low: 'Low (3–6 s)',
};

export const RECORDING_LABEL: Record<RecordingStatus, string> = {
  off: 'Not recorded',
  pending: 'Waiting for the last segments',
  processing: 'Processing',
  ready: 'Ready',
  failed: 'Failed',
};

export const ISSUE_LABEL: Record<string, string> = {
  no_data: 'No data from the encoder',
  keyframe_interval: 'Keyframe interval over 4 s (set it to 2 s)',
  low_fps: 'Frame rate under 20 fps',
  transcoder_slow: 'Transcoder can’t keep up (slower than real time)',
};

export const FEATURE_LABEL: Record<keyof LiveFeatures, string> = {
  latency: 'Low latency',
  dvr: 'DVR',
  recording: 'Recording to VOD',
  chat: 'Chat',
  polls: 'Polls and quizzes',
};

/** DVR windows offered in the forms (seconds). The API accepts 60 to 14,400. */
export const DVR_WINDOWS = [
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
  { value: 1800, label: '30 minutes' },
  { value: 3600, label: '1 hour' },
  { value: 7200, label: '2 hours' },
  { value: 14400, label: '4 hours' },
];

export function dvrLabel(seconds: number): string {
  const known = DVR_WINDOWS.find((w) => w.value === seconds);
  if (known) return known.label;
  return seconds >= 3600
    ? `${Math.round((seconds / 3600) * 10) / 10} hours`
    : `${Math.round(seconds / 60)} minutes`;
}

/** Messages for the codes live endpoints answer with; anything else uses the server's text. */
export function liveErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (error.code === 'stream_live')
    return 'You can’t change latency, DVR or recording while the stream is live. Stop the stream first.';
  if (error.code === 'sample_stream')
    return 'This is a sample stream with no video behind it, so there is nothing to play. Connect OBS to a stream of your own to watch a real broadcast.';
  if (error.code === 'live_unavailable')
    return 'Live streaming is not in your plan. Pick a live plan in Billing.';
  return error.message;
}

// ----------------------------------------------------------------------------- queries

export function useLiveAccess() {
  return useQuery<LiveAccess>({
    queryKey: liveKeys.access,
    queryFn: () => unwrap(api.GET('/api/app/live/access/')),
    staleTime: 60_000,
  });
}

export function useStreams(tab: StreamTab, enabled = true) {
  return useQuery<LiveStream[]>({
    queryKey: liveKeys.list(tab),
    queryFn: () => unwrap(api.GET('/api/app/live/streams/', { params: { query: { tab } } })),
    enabled,
  });
}

export function useStream(id: string) {
  return useQuery<LiveStream>({
    queryKey: liveKeys.detail(id),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/live/streams/{stream_id}/', { params: { path: { stream_id: id } } }),
      ),
  });
}

/**
 * Health samples. The notifications socket pushes new ones; polling is the fallback, faster while
 * the stream is live.
 */
export function useStreamHealth(id: string, live: boolean) {
  return useQuery<StreamHealth>({
    queryKey: liveKeys.health(id),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/live/streams/{stream_id}/health/', {
          params: { path: { stream_id: id } },
        }),
      ),
    refetchInterval: live ? 15_000 : 60_000,
    staleTime: 5_000,
  });
}

export function useSessions(id: string) {
  return useQuery<LiveSession[]>({
    queryKey: liveKeys.sessions(id),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/live/streams/{stream_id}/sessions/', {
          params: { path: { stream_id: id } },
        }),
      ),
  });
}

export function usePolls(id: string, enabled = true) {
  return useQuery<Poll[]>({
    queryKey: liveKeys.polls(id),
    queryFn: async () =>
      (await unwrap(
        api.GET('/api/app/live/streams/{stream_id}/polls/', {
          params: { path: { stream_id: id } },
        }),
      )) as Poll[],
    enabled,
    // Votes arrive over the moderator socket; polling covers a dropped connection.
    refetchInterval: (query) =>
      query.state.data?.some((p) => p.status === 'open') ? 10_000 : false,
  });
}

// ----------------------------------------------------------------------------- stream mutations

function invalidateStream(client: QueryClient, id?: string) {
  void client.invalidateQueries({ queryKey: liveKeys.lists });
  if (id) {
    void client.invalidateQueries({ queryKey: liveKeys.detail(id) });
    void client.invalidateQueries({ queryKey: liveKeys.health(id) });
    void client.invalidateQueries({ queryKey: liveKeys.sessions(id) });
  }
}

export function useCreateStream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StreamInput) => unwrap(api.POST('/api/app/live/streams/', { body })),
    onSuccess: () => invalidateStream(client),
  });
}

export function useUpdateStream(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StreamChanges) =>
      unwrap(
        api.PATCH('/api/app/live/streams/{stream_id}/', {
          params: { path: { stream_id: id } },
          body,
        }),
      ),
    onSuccess: (stream) => {
      client.setQueryData(liveKeys.detail(id), stream);
      void client.invalidateQueries({ queryKey: liveKeys.lists });
    },
  });
}

export function useDeleteStream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE('/api/app/live/streams/{stream_id}/', { params: { path: { stream_id: id } } }),
      ),
    onSuccess: (_data, id) => {
      client.removeQueries({ queryKey: liveKeys.detail(id) });
      void client.invalidateQueries({ queryKey: liveKeys.lists });
    },
  });
}

export function useRotateKey(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/app/live/streams/{stream_id}/rotate-key/', {
          params: { path: { stream_id: id } },
        }),
      ),
    onSuccess: () => void client.invalidateQueries({ queryKey: liveKeys.detail(id) }),
  });
}

export function useStreamAction(id: string, action: 'start' | 'stop') {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(
        action === 'start'
          ? api.POST('/api/app/live/streams/{stream_id}/start/', {
              params: { path: { stream_id: id } },
            })
          : api.POST('/api/app/live/streams/{stream_id}/stop/', {
              params: { path: { stream_id: id } },
            }),
      ),
    onSuccess: (stream) => {
      client.setQueryData(liveKeys.detail(id), stream);
      invalidateStream(client, id);
    },
  });
}

export function useLivePreviewOtp(id: string) {
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/app/live/streams/{stream_id}/preview-otp/', {
          params: { path: { stream_id: id } },
        }),
      ),
  });
}

// ----------------------------------------------------------------------------- polls

export function useCreatePoll(streamId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: PollInput) =>
      unwrap(
        api.POST('/api/app/live/streams/{stream_id}/polls/', {
          params: { path: { stream_id: streamId } },
          body,
        }),
      ),
    onSuccess: () => void client.invalidateQueries({ queryKey: liveKeys.polls(streamId) }),
  });
}

export function useUpdatePoll(streamId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<PollInput> & { id: number }) =>
      unwrap(
        api.PATCH('/api/app/live/streams/{stream_id}/polls/{poll_id}/', {
          params: { path: { stream_id: streamId, poll_id: id } },
          body,
        }),
      ),
    onSuccess: () => void client.invalidateQueries({ queryKey: liveKeys.polls(streamId) }),
  });
}

export function useDeletePoll(streamId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api.DELETE('/api/app/live/streams/{stream_id}/polls/{poll_id}/', {
          params: { path: { stream_id: streamId, poll_id: id } },
        }),
      ),
    onSuccess: (_data, id) => {
      client.setQueryData<Poll[]>(liveKeys.polls(streamId), (polls) =>
        polls?.filter((p) => p.id !== id),
      );
      void client.invalidateQueries({ queryKey: liveKeys.polls(streamId) });
    },
  });
}

export type PollAction = 'open' | 'close' | 'reveal';

export function usePollAction(streamId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: number; action: PollAction }) => {
      const params = { params: { path: { stream_id: streamId, poll_id: id } } };
      return unwrap(
        action === 'open'
          ? api.POST('/api/app/live/streams/{stream_id}/polls/{poll_id}/open/', params)
          : action === 'close'
            ? api.POST('/api/app/live/streams/{stream_id}/polls/{poll_id}/close/', params)
            : api.POST('/api/app/live/streams/{stream_id}/polls/{poll_id}/reveal/', params),
      ) as Promise<Poll>;
    },
    onSuccess: (poll) => {
      client.setQueryData<Poll[]>(liveKeys.polls(streamId), (polls) =>
        polls?.map((p) => (p.id === poll.id ? poll : p)),
      );
    },
  });
}

/** A poll as the moderator socket sends it (camelCase), merged into the cached REST list. */
export interface SocketPoll {
  id: number;
  kind: PollKind;
  question: string;
  options: string[];
  status: Poll['status'];
  revealed: boolean;
  results: { counts: number[]; total: number } | null;
  totalVotes: number;
  correctOption: number | null;
  openedAt: string | null;
  closedAt: string | null;
}

export function applySocketPoll(client: QueryClient, streamId: string, poll: SocketPoll) {
  client.setQueryData<Poll[]>(liveKeys.polls(streamId), (polls) => {
    if (!polls) return polls;
    const known = polls.some((p) => p.id === poll.id);
    if (!known) {
      void client.invalidateQueries({ queryKey: liveKeys.polls(streamId) });
      return polls;
    }
    return polls.map((p) =>
      p.id === poll.id
        ? {
            ...p,
            status: poll.status,
            revealed: poll.revealed,
            correct_option: poll.correctOption ?? p.correct_option,
            opened_at: poll.openedAt,
            closed_at: poll.closedAt,
            results: poll.results ?? {
              counts: p.results.counts,
              total: poll.totalVotes,
            },
          }
        : p,
    );
  });
}

export function removeSocketPoll(client: QueryClient, streamId: string, id: number) {
  client.setQueryData<Poll[]>(liveKeys.polls(streamId), (polls) =>
    polls?.filter((p) => p.id !== id),
  );
}

// ----------------------------------------------------------------------------- realtime events

export interface LiveStatusEvent {
  type: 'live.status';
  streamId: string;
  status: LiveStatus;
  sessionId?: number | null;
}

export interface LiveHealthEvent {
  type: 'live.health';
  streamId: string;
  sessionId?: number | null;
  sample: HealthSample;
  viewers: number;
  peakViewers: number;
}

export function isLiveEvent(event: { type: string }): event is LiveStatusEvent | LiveHealthEvent {
  return event.type === 'live.status' || event.type === 'live.health';
}

/** Patch cached health and stream data from a notifications-socket event. */
export function applyLiveEvent(client: QueryClient, event: LiveStatusEvent | LiveHealthEvent) {
  if (event.type === 'live.health') {
    client.setQueryData<StreamHealth>(liveKeys.health(event.streamId), (health) =>
      health
        ? {
            ...health,
            viewers: event.viewers,
            peak_viewers: event.peakViewers,
            samples: [...health.samples, event.sample].slice(-MAX_SAMPLES),
          }
        : health,
    );
    client.setQueryData<LiveStream>(liveKeys.detail(event.streamId), (stream) =>
      stream ? { ...stream, viewers: event.viewers } : stream,
    );
    return;
  }
  client.setQueryData<LiveStream>(liveKeys.detail(event.streamId), (stream) =>
    stream ? { ...stream, status: event.status } : stream,
  );
  client.setQueryData<StreamHealth>(liveKeys.health(event.streamId), (health) =>
    health ? { ...health, status: event.status } : health,
  );
  invalidateStream(client, event.streamId);
}
