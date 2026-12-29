/**
 * Typed dashboard API client (generated from the OpenAPI schema) plus a helper that turns error
 * responses ({code, message, details}) into thrown `ApiError`s for TanStack Query.
 */
import { createApiClient, type Schemas } from '@vaultstream/api-client';

import { ensureCsrf } from './http';

// Same origin as the page (absolute, so it also works under jsdom in tests).
export const api = createApiClient({
  baseUrl: typeof window === 'undefined' ? '' : window.location.origin,
  // Look fetch up per call (openapi-fetch would otherwise keep the one present at import time).
  fetch: (input) => globalThis.fetch(input),
});

// The CSRF cookie must exist before the first write.
api.use({
  async onRequest({ request }) {
    if (request.method !== 'GET') await ensureCsrf();
    return undefined;
  },
});

export type Me = Schemas['Me'];
export type Team = Schemas['Team'];
export type Member = Schemas['Member'];
export type Invitation = Schemas['Invitation'];
export type Role = Schemas['RoleEnum'];
export type Subscription = Schemas['Subscription'];
export type Video = Schemas['Video'];
export type VideoDetail = Schemas['VideoDetail'];
export type VideoPage = Schemas['VideoPage'];
export type VideoStatus = Schemas['VideoStatusEnum'];
export type Folder = Schemas['Folder'];
export type Tag = Schemas['Tag'];
export type VideoFiles = Schemas['Files'];
export type Usage = Schemas['Usage'];
export type QuickEmbed = Schemas['QuickEmbed'];
export type ApiKey = Schemas['ApiKey'];
export type ApiKeyLevel = Schemas['LevelEnum'];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, string[]> = {},
  ) {
    super(message);
  }

  /** First message per field, for react-hook-form's setError. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(this.details)
        .filter(([, v]) => Array.isArray(v) && v.length)
        .map(([k, v]) => [k, String(v[0])]),
    );
  }
}

interface Result<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

export async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await promise;
  } catch {
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;
  const body = (error ?? {}) as {
    code?: string;
    message?: string;
    details?: Record<string, string[]>;
  };
  const message =
    body.message ??
    (response.status === 429
      ? 'Too many requests. Wait a moment and try again.'
      : 'Something went wrong. Please try again.');
  throw new ApiError(response.status, body.code ?? 'error', message, body.details ?? {});
}
