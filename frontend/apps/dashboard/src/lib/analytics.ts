/**
 * Analytics, piracy tracker and account security data for the dashboard.
 *
 * Analytics tabs answer an envelope: `{gated, feature, required_plan, data | sample}`. A tab the
 * plan doesn't include carries made-up `sample` data of the same shape, which the page shows
 * blurred behind an upgrade prompt.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';

import { api, ApiError, unwrap } from './api';
import { csrfToken, ensureCsrf } from './http';

export type Range = Schemas['Range'];
export type RequiredPlan = Schemas['RequiredPlan'];
export type Overview = Schemas['Overview'];
export type OverviewPoint = Schemas['OverviewPoint'];
export type Bandwidth = Schemas['Bandwidth'];
export type BandwidthRow = Schemas['BandwidthRow'];
export type VideoUsage = Schemas['VideoUsage'];
export type VideoUsageRow = Schemas['VideoUsageRow'];
export type VideoAnalytics = Schemas['VideoAnalytics'];
export type Views = Schemas['Views'];
export type WatchTime = Schemas['WatchTime'];
export type WatchTimeRow = Schemas['WatchTimeRow'];
export type Devices = Schemas['Devices'];
export type BreakdownRow = Schemas['BreakdownRow'];
export type Blocked = Schemas['Blocked'];
export type PiracySummary = Schemas['PiracySummary'];
export type PiracyViewers = Schemas['PiracyViewers'];
export type PiracyViewer = Schemas['PiracyViewer'];
export type Priority = Schemas['PriorityEnum'];
export type Timeline = Schemas['Timeline'];
export type TimelineItem = Schemas['TimelineItem'];
export type BlockedEntity = Schemas['BlockedEntity'];
export type PiracySettings = Schemas['PiracySettings'];
export type PiracySettingsInput = Schemas['PiracySettingsRequest'];
export type RuleInfo = Schemas['RuleInfo'];
export type WatchTimeRule = Schemas['WatchTimeRule'];
export type WatchTimeRuleInput = Schemas['SaveWatchTimeRuleRequest'];
export type SecuritySettings = Schemas['SecuritySettings'];
export type SecuritySettingsInput = Schemas['SecuritySettingsRequest'];
export type ListMode = Schemas['ListModeEnum'];
export type FairPlayStatus = Schemas['FairPlayStatus'];

/** Every analytics answer has this shape; `data` or `sample` is set depending on `gated`. */
export interface Envelope<T> {
  gated: boolean;
  feature: string | null;
  required_plan: RequiredPlan | null;
  data?: T;
  sample?: T;
}

const FEATURE_LABEL: Record<string, string> = {
  perUser: 'Per-viewer watch time',
  piracy: 'The piracy tracker',
  watchRules: 'Watch-time rules',
};

/** What a plan feature is called in upgrade prompts. */
export function featureLabel(feature: string | null | undefined): string {
  return (feature && FEATURE_LABEL[feature]) || 'This report';
}

/** The filters every analytics tab takes; kept in the page's query string. */
export interface AnalyticsFilters {
  start?: string;
  end?: string;
  folder?: number;
  video?: string;
  user_id?: string;
}

export const analyticsKeys = {
  all: ['analytics'] as const,
  overview: ['analytics', 'overview'] as const,
  tab: (tab: string, filters: AnalyticsFilters) => ['analytics', tab, filters] as const,
  video: (id: string, filters: AnalyticsFilters) => ['analytics', 'video', id, filters] as const,
};

export const piracyKeys = {
  all: ['piracy'] as const,
  summary: ['piracy', 'summary'] as const,
  viewers: (f: ViewerFilters) => ['piracy', 'viewers', f] as const,
  timeline: (viewer: string) => ['piracy', 'timeline', viewer] as const,
  blocks: (all: boolean) => ['piracy', 'blocks', all] as const,
  settings: ['piracy-settings'] as const,
  watchRules: ['piracy-watch-rules'] as const,
};

export const securityKeys = {
  settings: ['security-settings'] as const,
  fairplay: ['security-fairplay'] as const,
};

function query(filters: AnalyticsFilters) {
  return {
    start: filters.start || undefined,
    end: filters.end || undefined,
    folder: filters.folder || undefined,
    video: filters.video || undefined,
    user_id: filters.user_id || undefined,
  };
}

// ----------------------------------------------------------------------------- analytics

export function useOverview(enabled = true) {
  return useQuery<Envelope<Overview>>({
    queryKey: analyticsKeys.overview,
    queryFn: () => unwrap(api.GET('/api/app/analytics/overview/')),
    enabled,
  });
}

const tabOptions = { placeholderData: keepPreviousData } as const;

export function useBandwidth(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<Bandwidth>>({
    queryKey: analyticsKeys.tab('bandwidth', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/bandwidth/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useVideoUsage(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<VideoUsage>>({
    queryKey: analyticsKeys.tab('videos', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/videos/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useViews(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<Views>>({
    queryKey: analyticsKeys.tab('views', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/views/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useWatchTime(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<WatchTime>>({
    queryKey: analyticsKeys.tab('watch-time', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/watch-time/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useDevices(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<Devices>>({
    queryKey: analyticsKeys.tab('devices', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/devices/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useBlockedPlayback(filters: AnalyticsFilters, enabled = true) {
  return useQuery<Envelope<Blocked>>({
    queryKey: analyticsKeys.tab('blocked', filters),
    queryFn: () =>
      unwrap(api.GET('/api/app/analytics/blocked/', { params: { query: query(filters) } })),
    enabled,
    ...tabOptions,
  });
}

export function useVideoAnalytics(videoId: string | undefined, filters: AnalyticsFilters) {
  const { video: _video, ...rest } = filters;
  return useQuery<Envelope<VideoAnalytics>>({
    queryKey: analyticsKeys.video(videoId ?? '', rest),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/analytics/videos/{video_id}/', {
          params: { path: { video_id: videoId! }, query: query(rest) },
        }),
      ),
    enabled: !!videoId,
    ...tabOptions,
  });
}

// ----------------------------------------------------------------------------- piracy tracker

export interface ViewerFilters {
  priority?: Exclude<Priority, 'none'>;
  q?: string;
  page: number;
  limit: number;
}

export function usePiracySummary(enabled = true) {
  return useQuery<Envelope<PiracySummary>>({
    queryKey: piracyKeys.summary,
    queryFn: () => unwrap(api.GET('/api/app/piracy/summary/')),
    enabled,
  });
}

export function usePiracyViewers(filters: ViewerFilters, enabled = true) {
  return useQuery<Envelope<PiracyViewers>>({
    queryKey: piracyKeys.viewers(filters),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/piracy/viewers/', {
          params: {
            query: {
              page: filters.page,
              limit: filters.limit,
              priority: filters.priority,
              q: filters.q || undefined,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTimeline(viewer: string | null) {
  return useQuery<Timeline>({
    queryKey: piracyKeys.timeline(viewer ?? ''),
    queryFn: () =>
      unwrap(api.GET('/api/app/piracy/timeline/', { params: { query: { viewer: viewer! } } })),
    enabled: !!viewer,
  });
}

export function useBlocks(all: boolean, enabled = true) {
  return useQuery<BlockedEntity[]>({
    queryKey: piracyKeys.blocks(all),
    queryFn: () =>
      unwrap(api.GET('/api/app/piracy/blocks/', { params: { query: all ? { all: true } : {} } })),
    enabled,
  });
}

/** Blocks and warnings change the viewers table, the KPIs and the open timeline. */
function useInvalidatePiracy() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: piracyKeys.all });
}

export interface BlockInput {
  type: 'user_id' | 'ip';
  value: string;
  reason: string;
  /** null: until unblocked. */
  hours: number | null;
}

export function useCreateBlock() {
  const invalidate = useInvalidatePiracy();
  return useMutation({
    mutationFn: (body: BlockInput) => unwrap(api.POST('/api/app/piracy/blocks/', { body })),
    onSuccess: invalidate,
  });
}

export function useUnblock() {
  const invalidate = useInvalidatePiracy();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/app/piracy/blocks/{id}/', { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

export function useWarn() {
  const invalidate = useInvalidatePiracy();
  return useMutation({
    mutationFn: (body: { viewer: string; note: string }) =>
      unwrap(api.POST('/api/app/piracy/warn/', { body })),
    onSuccess: invalidate,
  });
}

export function usePiracySettings(enabled = true) {
  return useQuery<PiracySettings>({
    queryKey: piracyKeys.settings,
    queryFn: () => unwrap(api.GET('/api/app/piracy/settings/')),
    enabled,
  });
}

export function useSavePiracySettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: PiracySettingsInput) =>
      unwrap(api.PUT('/api/app/piracy/settings/', { body })),
    onSuccess: (saved) => {
      client.setQueryData(piracyKeys.settings, saved);
      void client.invalidateQueries({ queryKey: piracyKeys.all });
    },
  });
}

export function useWatchRules(enabled = true) {
  return useQuery<Envelope<{ rules: WatchTimeRule[] }>>({
    queryKey: piracyKeys.watchRules,
    queryFn: () => unwrap(api.GET('/api/app/piracy/watch-rules/')),
    enabled,
  });
}

export function useSaveWatchRule() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: WatchTimeRuleInput & { id?: number }) =>
      id
        ? unwrap(api.PATCH('/api/app/piracy/watch-rules/{id}/', { params: { path: { id } }, body }))
        : unwrap(api.POST('/api/app/piracy/watch-rules/', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: piracyKeys.watchRules }),
  });
}

export function useDeleteWatchRule() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/app/piracy/watch-rules/{id}/', { params: { path: { id } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: piracyKeys.watchRules }),
  });
}

/** Download the viewers table as CSV (same filters as the table), through the browser. */
export async function downloadPiracyCsv(filters: Omit<ViewerFilters, 'page' | 'limit'>) {
  const params = new URLSearchParams();
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.q) params.set('q', filters.q);
  const qs = params.toString();
  let response: Response;
  try {
    response = await fetch(`/api/app/piracy/export/${qs ? `?${qs}` : ''}`, {
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new ApiError(
      response.status,
      body.code ?? 'error',
      body.message ?? 'The export could not be made. Please try again.',
    );
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? 'piracy-viewers.csv';
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

// ----------------------------------------------------------------------------- account security

export function useSecuritySettings(enabled = true) {
  return useQuery<SecuritySettings>({
    queryKey: securityKeys.settings,
    queryFn: () => unwrap(api.GET('/api/app/security/settings/')),
    enabled,
  });
}

export function useSaveSecuritySettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SecuritySettingsInput) =>
      unwrap(api.PUT('/api/app/security/settings/', { body })),
    onSuccess: (saved) => client.setQueryData(securityKeys.settings, saved),
  });
}

export function useSetOriginalDownload() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      unwrap(api.POST('/api/app/security/original-download/', { body: { enabled } })),
    onSuccess: (saved) => client.setQueryData(securityKeys.settings, saved),
  });
}

export function useFairPlay(enabled = true) {
  return useQuery<FairPlayStatus>({
    queryKey: securityKeys.fairplay,
    queryFn: () => unwrap(api.GET('/api/app/security/fairplay/')),
    enabled,
  });
}

/** Multipart certificate upload (openapi-fetch would JSON-encode the file). */
export async function uploadFairPlayCertificate(file: File): Promise<FairPlayStatus> {
  await ensureCsrf();
  const form = new FormData();
  form.append('certificate', file);
  let response: Response;
  try {
    response = await fetch('/api/app/security/fairplay/', {
      method: 'POST',
      body: form,
      credentials: 'include',
      headers: { 'X-CSRFToken': csrfToken() },
    });
  } catch {
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const details = (body.details ?? {}) as Record<string, string[]>;
    const first = Object.values(details).flat()[0];
    throw new ApiError(
      response.status,
      String(body.code ?? 'error'),
      String(body.message ?? first ?? 'The certificate could not be uploaded.'),
      details,
    );
  }
  return body as unknown as FairPlayStatus;
}

export function useUploadFairPlay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: uploadFairPlayCertificate,
    onSuccess: (status) => client.setQueryData(securityKeys.fairplay, status),
  });
}

export function useDeleteFairPlay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/app/security/fairplay/')),
    onSuccess: () => client.invalidateQueries({ queryKey: securityKeys.fairplay }),
  });
}
