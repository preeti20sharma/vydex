/**
 * Developers data for the dashboard: webhooks and their delivery log, security policies and API
 * usage. API keys live in ./playback.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';
import type { WatermarkLayer } from '@vaultstream/player-sdk';

import { api, unwrap } from './api';
import type { IpGeo } from './playback';

export type Webhook = Schemas['Webhook'];
export type WebhookEventName = Schemas['WebhookEventEnum'];
export type WebhookEvent = Schemas['WebhookEvent'];
export type CreatedWebhook = Schemas['CreatedWebhook'];
export type RotatedSecret = Schemas['RotatedSecret'];
export type WebhookDelivery = Schemas['WebhookDelivery'];
export type WebhookDeliveryDetail = Schemas['WebhookDeliveryDetail'];
export type WebhookDeliveryPage = Schemas['WebhookDeliveryPage'];
export type DeliveryStatus = Schemas['WebhookDeliveryStatusEnum'];
export type Policy = Omit<Schemas['Policy'], 'watermark' | 'ip_geo'> & {
  watermark: WatermarkLayer[];
  ip_geo: IpGeo;
};
export type UsageReport = Schemas['UsageReport'];
export type UsagePoint = Schemas['UsagePoint'];
export type UsageKey = Schemas['UsageKey'];

export interface DeliveryFilters {
  webhook?: number;
  status?: DeliveryStatus;
  event?: WebhookEventName;
  page: number;
  limit: number;
}

export interface PolicyInput {
  name: string;
  description: string;
  ttl: number | null;
  domains: string[];
  ip_geo: IpGeo;
  watermark: WatermarkLayer[];
  watermark_template: number | null;
  player: number | null;
  offline: { allowed: boolean };
}

export const developerKeys = {
  webhooks: ['webhooks'] as const,
  events: ['webhook-events'] as const,
  /** Every page of the log (not the open delivery, which retry and replay update directly). */
  deliveries: ['webhook-deliveries', 'list'] as const,
  deliveryList: (filters: DeliveryFilters) => ['webhook-deliveries', 'list', filters] as const,
  delivery: (id: number) => ['webhook-deliveries', 'detail', id] as const,
  policies: ['policies'] as const,
  usage: ['api-usage'] as const,
};

// ----------------------------------------------------------------------------- webhooks

export function useWebhookEvents(enabled = true) {
  return useQuery<WebhookEvent[]>({
    queryKey: developerKeys.events,
    queryFn: () => unwrap(api.GET('/api/app/developers/webhook-events/')),
    staleTime: Infinity,
    enabled,
  });
}

export function useWebhooks(enabled = true) {
  return useQuery<Webhook[]>({
    queryKey: developerKeys.webhooks,
    queryFn: () => unwrap(api.GET('/api/app/developers/webhooks/')),
    enabled,
  });
}

function useInvalidateWebhooks() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: developerKeys.webhooks });
}

export function useCreateWebhook() {
  const invalidate = useInvalidateWebhooks();
  return useMutation({
    mutationFn: (body: { url: string; events: WebhookEventName[]; description?: string }) =>
      unwrap(api.POST('/api/app/developers/webhooks/', { body })),
    onSuccess: invalidate,
  });
}

export function useUpdateWebhook() {
  const invalidate = useInvalidateWebhooks();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      url?: string;
      events?: WebhookEventName[];
      description?: string;
      active?: boolean;
    }) =>
      unwrap(api.PATCH('/api/app/developers/webhooks/{id}/', { params: { path: { id } }, body })),
    onSuccess: invalidate,
  });
}

export function useDeleteWebhook() {
  const invalidate = useInvalidateWebhooks();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/app/developers/webhooks/{id}/', { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

export function useRotateWebhookSecret() {
  const invalidate = useInvalidateWebhooks();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api.POST('/api/app/developers/webhooks/{id}/rotate-secret/', { params: { path: { id } } }),
      ),
    onSuccess: invalidate,
  });
}

export function useTestWebhook() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, event }: { id: number; event: WebhookEventName }) =>
      unwrap(
        api.POST('/api/app/developers/webhooks/{id}/test/', {
          params: { path: { id } },
          body: { event },
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: developerKeys.webhooks });
      void client.invalidateQueries({ queryKey: developerKeys.deliveries });
    },
  });
}

// ----------------------------------------------------------------------------- deliveries

export function useDeliveries(filters: DeliveryFilters, enabled = true) {
  return useQuery<WebhookDeliveryPage>({
    queryKey: developerKeys.deliveryList(filters),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/developers/webhook-deliveries/', {
          params: {
            query: {
              page: filters.page,
              limit: filters.limit,
              ...(filters.webhook ? { webhook: filters.webhook } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.event ? { event: filters.event } : {}),
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useDelivery(id: number | null) {
  return useQuery<WebhookDeliveryDetail>({
    queryKey: developerKeys.delivery(id ?? 0),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/developers/webhook-deliveries/{id}/', { params: { path: { id: id! } } }),
      ),
    enabled: id !== null,
  });
}

export function useRetryDelivery() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api.POST('/api/app/developers/webhook-deliveries/{id}/retry/', {
          params: { path: { id } },
        }),
      ),
    onSuccess: (detail) => {
      client.setQueryData(developerKeys.delivery(detail.id), detail);
      void client.invalidateQueries({ queryKey: developerKeys.deliveries });
      void client.invalidateQueries({ queryKey: developerKeys.webhooks });
    },
  });
}

export function useReplayDelivery() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api.POST('/api/app/developers/webhook-deliveries/{id}/replay/', {
          params: { path: { id } },
        }),
      ),
    onSuccess: (detail) => {
      client.setQueryData(developerKeys.delivery(detail.id), detail);
      void client.invalidateQueries({ queryKey: developerKeys.deliveries });
      void client.invalidateQueries({ queryKey: developerKeys.webhooks });
    },
  });
}

// ----------------------------------------------------------------------------- policies

export function usePolicies(enabled = true) {
  return useQuery<Policy[]>({
    queryKey: developerKeys.policies,
    queryFn: async () => (await unwrap(api.GET('/api/app/policies/'))) as unknown as Policy[],
    enabled,
  });
}

export function useSavePolicy() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: PolicyInput & { id?: number }) => {
      const result = id
        ? await unwrap(api.PATCH('/api/app/policies/{id}/', { params: { path: { id } }, body }))
        : await unwrap(api.POST('/api/app/policies/', { body }));
      return result as unknown as Policy;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: developerKeys.policies }),
  });
}

export function useDeletePolicy() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/app/policies/{id}/', { params: { path: { id } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: developerKeys.policies }),
  });
}

// ----------------------------------------------------------------------------- usage

export function useApiUsage(enabled = true) {
  return useQuery<UsageReport>({
    queryKey: developerKeys.usage,
    queryFn: () => unwrap(api.GET('/api/app/developers/usage/')),
    enabled,
  });
}
