/**
 * A tiny fetch mock for component tests: register handlers by "METHOD /path" and get the calls
 * back for assertions. Unhandled requests fail the test loudly.
 */
import { vi } from 'vitest';

export interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

type Handler = (call: Call) => { status?: number; body?: unknown } | undefined;

function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text; // multipart uploads
  }
}

type Handlers = Record<string, Handler | { status?: number; body?: unknown }>;

/** An empty library, so pages that list videos render without each test registering it. */
export const EMPTY_LIBRARY: Handlers = {
  'GET /api/app/videos/': { body: { count: 0, next: null, previous: null, results: [] } },
  'GET /api/app/folders/': { body: [] },
  'GET /api/app/tags/': { body: [] },
};

export function mockServer(overrides: Handlers) {
  const handlers: Handlers = { ...EMPTY_LIBRARY, ...overrides };
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    // jsdom's FormData is not one undici's Request accepts, so multipart bodies are read as-is.
    const form = init?.body instanceof FormData ? init.body : null;
    const request =
      input instanceof Request
        ? input
        : new Request(
            new URL(String(input), 'http://localhost'),
            form ? { ...init, body: null } : init,
          );
    const url = new URL(request.url);
    const text = request.method === 'GET' || form ? '' : await request.text();
    const call: Call = {
      method: request.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: form ?? parseBody(text),
    };
    calls.push(call);
    const handler = handlers[`${call.method} ${call.path}`];
    if (!handler) throw new Error(`Unhandled request: ${call.method} ${call.path}`);
    const result = (typeof handler === 'function' ? handler(call) : handler) ?? {};
    const status = result.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(result.body ?? {}), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

// ----------------------------------------------------------------------------- fixtures

export const SESSION_OK = {
  status: 200,
  body: {
    status: 200,
    data: {
      user: { id: 1, email: 'ada@example.com', display: 'Ada', has_usable_password: true },
      methods: [],
    },
    meta: { is_authenticated: true },
  },
};

export const SESSION_ANON = {
  status: 401,
  body: {
    status: 401,
    data: { flows: [{ id: 'login' }, { id: 'signup' }] },
    meta: { is_authenticated: false },
  },
};

export const CONFIG = {
  body: {
    status: 200,
    data: {
      account: { login_methods: ['email'], is_open_for_signup: true },
      socialaccount: { providers: [] },
      mfa: { supported_types: ['totp', 'recovery_codes'] },
    },
  },
};

const ALL_CAPS = [
  'delete_content',
  'delete_org',
  'edit_content',
  'manage_billing',
  'manage_developers',
  'manage_live',
  'manage_org',
  'manage_player',
  'manage_security',
  'manage_team',
  'upload',
  'view_analytics',
  'view_content',
];

export function me(
  overrides: {
    role?: string;
    capabilities?: string[];
    trial?: boolean;
    usage?: { storage_bytes: number; videos: number };
  } = {},
) {
  const role = overrides.role ?? 'owner';
  return {
    user: { id: 1, email: 'ada@example.com', full_name: 'Ada Lovelace', name: 'Ada Lovelace' },
    organizations: [
      { id: 'org-1', name: 'Ada’s account', slug: 'adas-account', role },
      { id: 'org-2', name: 'Side project', slug: 'side-project', role: 'analyst' },
    ],
    active_organization: 'org-1',
    active: {
      organization: { id: 'org-1', name: 'Ada’s account', slug: 'adas-account', role },
      capabilities: overrides.capabilities ?? ALL_CAPS,
      subscription: {
        kind: 'vod',
        plan_id: overrides.trial === false ? 'growth' : 'trial',
        status: overrides.trial === false ? 'active' : 'trialing',
        is_trial: overrides.trial !== false,
        is_current: true,
        starts_at: '2026-12-01T00:00:00Z',
        expires_at: '2026-12-31T00:00:00Z',
        days_left: 28,
        bandwidth_gb: 5,
        storage_gb: 10,
        max_videos: 4,
        seats: 3,
        excluded_features: ['fairplay'],
      },
      usage: overrides.usage ?? { storage_bytes: 0, videos: 0 },
    },
  };
}

// ----------------------------------------------------------------------------- developers

export const WEBHOOK_EVENTS = [
  { name: 'video:ready', description: 'The video can be played.' },
  { name: 'video:error', description: 'Processing failed.' },
  { name: 'video:deleted', description: 'The video was moved to the trash or deleted.' },
];

export function webhook(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: `https://hooks.example.com/${id}`,
    events: ['video:ready'],
    description: '',
    active: true,
    created_by: 'Ada Lovelace',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    consecutive_failures: 0,
    failing_since: null,
    last_success_at: null,
    last_failure_at: null,
    disabled_at: null,
    disabled_reason: '',
    previous_secret_expires_at: null,
    ...overrides,
  };
}

export function delivery(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    webhook: 1,
    webhook_url: 'https://hooks.example.com/1',
    message_id: `msg_${id}`,
    event: 'video:ready',
    status: 'failed',
    attempts: 3,
    response_code: 500,
    error: 'HTTP 500',
    duration_ms: 120,
    last_attempt_at: '2026-12-02T10:00:00Z',
    next_attempt_at: null,
    is_test: false,
    replay_of: null,
    created_at: '2026-12-02T09:00:00Z',
    payload: { hookId: 1, event: 'video:ready', time: 1764666000, payload: { id: 'abc' } },
    response_body: 'Internal Server Error',
    ...overrides,
  };
}

export function deliveryPage(results: unknown[], count = results.length) {
  return { count, next: null, previous: null, results };
}

export function policy(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Policy ${id}`,
    description: '',
    ttl: null,
    domains: [],
    ip_geo: {},
    watermark: [],
    watermark_template: null,
    player: null,
    offline: { allowed: false },
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

/** A 30-day usage report; `perDay` requests a day for one key (0 for a quiet account). */
export function usageReport(perDay = 10) {
  const day = (i: number) => new Date(Date.UTC(2026, 10, 4 + i)).toISOString().slice(0, 10);
  const series = Array.from({ length: 30 }, (_, i) => ({
    date: day(i),
    requests: perDay,
    errors: perDay ? 1 : 0,
    throttled: 0,
  }));
  const totals = { requests: perDay * 30, errors: perDay ? 30 : 0, throttled: 0 };
  return {
    start: day(0),
    end: day(29),
    total: series,
    totals,
    keys: perDay
      ? [
          {
            id: 1,
            name: 'Website',
            prefix: 'ab1cd',
            level: 'otpCreator',
            is_active: true,
            series,
            totals,
          },
        ]
      : [],
  };
}

/** The lookups the Developers tabs make, empty, so each test registers only what it is about. */
export const EMPTY_DEVELOPERS = {
  'GET /api/app/developers/keys/': { body: [] },
  'GET /api/app/developers/webhooks/': { body: [] },
  'GET /api/app/developers/webhook-events/': { body: WEBHOOK_EVENTS },
  'GET /api/app/developers/webhook-deliveries/': { body: deliveryPage([]) },
  'GET /api/app/policies/': { body: [] },
  'GET /api/app/player-profiles/': { body: [] },
  'GET /api/app/watermark-templates/': { body: [] },
  'GET /api/app/developers/usage/': { body: usageReport(0) },
} satisfies Handlers;
