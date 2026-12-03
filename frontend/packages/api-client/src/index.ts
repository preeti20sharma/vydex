/**
 * Typed client for the dashboard API (`/api/app/...`), generated from the Django OpenAPI schema.
 *
 * Regenerate after backend changes:
 *   cd backend && python manage.py spectacular --file schema.yml
 *   cd frontend && pnpm api:generate
 */
import createClient, { type Middleware } from 'openapi-fetch';

import type { components, paths } from './schema';

export type { components, paths };
export type Schemas = components['schemas'];

export const CSRF_COOKIE = 'vs_csrftoken';
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function readCookie(
  name: string,
  cookieString = typeof document === 'undefined' ? '' : document.cookie,
) {
  for (const part of cookieString.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

/** Adds Django's CSRF header to writes and the active organization to every call. */
export function sessionMiddleware(getOrganizationId?: () => string | undefined): Middleware {
  return {
    onRequest({ request }) {
      if (UNSAFE.has(request.method.toUpperCase())) {
        const token = readCookie(CSRF_COOKIE);
        if (token) request.headers.set('X-CSRFToken', token);
      }
      const org = getOrganizationId?.();
      if (org) request.headers.set('X-Organization', org);
      return request;
    },
  };
}

export interface ApiClientOptions {
  /** Defaults to same-origin (the dashboard is served from the API's domain). */
  baseUrl?: string;
  getOrganizationId?: () => string | undefined;
  fetch?: typeof fetch;
}

export function createApiClient({
  baseUrl = '',
  getOrganizationId,
  fetch: fetchImpl,
}: ApiClientOptions = {}) {
  const client = createClient<paths>({
    baseUrl,
    credentials: 'include',
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  client.use(sessionMiddleware(getOrganizationId));
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;
