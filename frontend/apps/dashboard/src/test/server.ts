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
