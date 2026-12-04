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

interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

type Handler = (call: Call) => Reply | undefined;

function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text; // multipart uploads
  }
}

type Handlers = Record<string, Handler | Reply>;

/** An empty library, so pages that list videos render without each test registering it. */
export const EMPTY_LIBRARY: Handlers = {
  'GET /api/app/videos/': { body: { count: 0, next: null, previous: null, results: [] } },
  'GET /api/app/folders/': { body: [] },
  'GET /api/app/tags/': { body: [] },
};

/** What the Overview asks for besides the library: an account with no playback yet. */
export const EMPTY_OVERVIEW: Handlers = {
  // Functions: the fixtures below are defined later in this module.
  'GET /api/app/analytics/overview/': () => ({ body: envelope(overviewData({ empty: true })) }),
  'GET /api/app/developers/keys/': { body: [] },
  'GET /api/app/security/settings/': () => ({ body: securitySettings() }),
};

export function mockServer(overrides: Handlers) {
  const handlers: Handlers = { ...EMPTY_LIBRARY, ...EMPTY_OVERVIEW, ...overrides };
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
    // A string body is sent as is (CSV downloads); anything else as JSON.
    const raw = typeof result.body === 'string';
    return new Response(
      status === 204 ? null : raw ? (result.body as string) : JSON.stringify(result.body ?? {}),
      {
        status,
        headers: {
          'Content-Type': raw ? 'text/csv; charset=utf-8' : 'application/json',
          ...result.headers,
        },
      },
    );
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

// ----------------------------------------------------------------------------- analytics

const DAY0 = Date.UTC(2026, 10, 5);
/** `n` UTC days ending 4 Dec 2026, as YYYY-MM-DD. */
export function days(n = 30): string[] {
  return Array.from({ length: n }, (_, i) =>
    new Date(DAY0 + (i + 30 - n) * 86_400_000).toISOString().slice(0, 10),
  );
}

export const RANGE = { start: '2026-11-05', end: '2026-12-04', clamped: false };

/** The analytics answer: data, or (gated) a sample and the plan that has it. */
export function envelope<T>(data: T, gated: false | { feature: string; plan?: string } = false) {
  return gated
    ? {
        gated: true,
        feature: gated.feature,
        required_plan: gated.plan ? { id: gated.plan.toLowerCase(), name: gated.plan } : null,
        sample: data,
      }
    : { gated: false, feature: null, required_plan: null, data };
}

export function overviewData({ empty = false } = {}) {
  const series = days().map((date, i) => ({
    date,
    views: empty ? 0 : 10 + i,
    watch_hours: empty ? 0 : 1.5,
    bandwidth_bytes: empty ? 0 : 50 * 1024 ** 2,
    blocked: empty ? 0 : i % 3,
  }));
  return {
    range: RANGE,
    empty,
    totals: empty
      ? { views: 0, viewers: 0, watch_hours: 0, bandwidth_bytes: 0, storage_bytes: 0, blocked: 0 }
      : {
          views: 735,
          viewers: 120,
          watch_hours: 45,
          bandwidth_bytes: 1500 * 1024 ** 2,
          storage_bytes: 3 * 1024 ** 3,
          blocked: 29,
        },
    series,
  };
}

export function bandwidthData(rows = 3) {
  return {
    range: RANGE,
    totals: { bandwidth_bytes: 6 * 1024 ** 3, storage_bytes: 2 * 1024 ** 3, views: 60 },
    rows: days(rows).map((date, i) => ({
      date,
      bandwidth_bytes: (i + 1) * 1024 ** 3,
      storage_bytes: 2 * 1024 ** 3,
      views: (i + 1) * 10,
    })),
  };
}

export function videoUsageRow(id: string, title: string, views: number) {
  return {
    video_id: id,
    title,
    folder: 'Course A',
    duration: 600,
    views,
    viewers: Math.ceil(views / 2),
    watch_seconds: views * 300,
    avg_watch_seconds: 300,
    completions: Math.floor(views / 4),
    completion_rate: 0.25,
    bandwidth_bytes: views * 1024 ** 2,
  };
}

export function videoAnalyticsData(id: string) {
  return {
    range: RANGE,
    video: { id, title: 'Intro lesson', duration: 30 },
    totals: {
      views: 40,
      viewers: 22,
      watch_seconds: 900,
      avg_watch_seconds: 22.5,
      completions: 12,
      completion_rate: 0.3,
      bandwidth_bytes: 200 * 1024 ** 2,
    },
    series: days(3).map((date) => ({ date, views: 10, watch_seconds: 300, completions: 4 })),
    heatmap: [0, 5, 10, 15, 20, 25].map((start, i) => ({ start, views: 40 - i * 5 })),
  };
}

export function watchTimeData() {
  return {
    range: RANGE,
    rows: [
      {
        user_id: 'learner-1',
        views: 4,
        videos: 2,
        watch_seconds: 7200,
        last_seen: '2026-12-03T10:00:00Z',
      },
      {
        user_id: 'learner-2',
        views: 9,
        videos: 5,
        watch_seconds: 600,
        last_seen: '2026-12-02T10:00:00Z',
      },
    ],
  };
}

// ----------------------------------------------------------------------------- piracy

export function piracySummary() {
  return {
    range: RANGE,
    total_attempts: 57,
    blocked_sessions: 14,
    confirmed_piracy: 3,
    flagged_viewers: 9,
    active_blocks: 2,
    by_priority: { high: 2, medium: 3, low: 4 },
    by_rule: { concurrent_sessions: 10, webdriver: 4 },
  };
}

export function piracyViewer(viewer: string, overrides: Record<string, unknown> = {}) {
  const ip = viewer.startsWith('ip:');
  return {
    viewer,
    user_id: ip ? '' : viewer,
    ip: ip ? viewer.slice(3) : '203.0.113.7',
    blocked_sessions: 3,
    findings: 5,
    top_reason: 'concurrent_sessions',
    top_reason_label: 'Too many concurrent sessions',
    reasons: { concurrent_sessions: 3, many_ips: 2 },
    score: 85,
    priority: 'high',
    countries: ['IN', 'US'],
    ip_count: 6,
    last_seen: '2026-12-03T10:00:00Z',
    blocked: false,
    warned: false,
    ...overrides,
  };
}

export function viewersPage(rows: unknown[], count = rows.length, page = 1, limit = 25) {
  return { range: RANGE, count, page, limit, rows };
}

export function timeline(viewer: string, overrides: Record<string, unknown> = {}) {
  return {
    range: RANGE,
    viewer,
    user_id: viewer.startsWith('ip:') ? '' : viewer,
    score: 85,
    priority: 'high',
    reasons: { concurrent_sessions: 3 },
    blocks: [],
    items: [
      {
        at: '2026-12-03T10:00:00Z',
        kind: 'finding',
        code: 'concurrent_sessions',
        label: 'Too many concurrent sessions',
        session_id: 'sess-1',
        video_id: 'v1',
        video_title: 'Intro lesson',
        ip: '203.0.113.7',
        country: 'IN',
        device_fingerprint: 'fp-abc123',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0',
        device: 'Desktop · Chrome · Windows',
        weight: 30,
        blocked: false,
        detail: {},
        actor: '',
      },
      {
        at: '2026-12-03T09:00:00Z',
        kind: 'session',
        code: 'session_started',
        label: 'Session started',
        session_id: 'sess-1',
        video_id: 'v1',
        video_title: 'Intro lesson',
        ip: '203.0.113.7',
        country: 'IN',
        device_fingerprint: 'fp-abc123',
        user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0',
        device: 'Desktop · Chrome · Windows',
        weight: 0,
        blocked: false,
        detail: {},
        actor: '',
      },
    ],
    ...overrides,
  };
}

export function block(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: 'user_id',
    value: 'learner-9',
    reason: 'Shared login',
    source: 'manual',
    expires_at: null,
    created_at: '2026-12-01T10:00:00Z',
    created_by: 'Ada Lovelace',
    unblocked_at: null,
    active: true,
    ...overrides,
  };
}

const RULES = [
  ['concurrent_sessions', 'Too many concurrent sessions', 30],
  ['webdriver', 'Browser automation', 35],
  ['watch_time', 'Watch-time rule exceeded', 40],
] as const;

export function piracySettings(overrides: Record<string, unknown> = {}) {
  return {
    low_threshold: 10,
    medium_threshold: 40,
    high_threshold: 80,
    weights: {},
    sharing_sessions: 3,
    sharing_ips: 5,
    sharing_countries: 2,
    license_failures: 5,
    auto_block: false,
    auto_block_priority: 'high',
    auto_block_ip: false,
    auto_block_hours: 24,
    concurrent_limit: null,
    rules: RULES.map(([code, label, weight]) => ({
      code,
      label,
      description: `${label}.`,
      default_weight: weight,
      weight,
    })),
    ...overrides,
  };
}

export function watchRule(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Data course',
    folder: { id: 3, name: 'Data course', path: ['Courses', 'Data course'] },
    allowed_seconds: 36_000,
    window_days: 180,
    auto_block: false,
    enabled: true,
    flagged_viewers: 2,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

// ----------------------------------------------------------------------------- security

export function securitySettings(overrides: Record<string, unknown> = {}) {
  return {
    domains: [],
    override_whitelists: false,
    country_mode: 'off',
    countries: [],
    ip_mode: 'off',
    ips: [],
    original_download: { enabled: false, expires_at: null, enabled_by: null },
    ...overrides,
  };
}

const NO_PROVIDER = {
  name: null,
  label: null,
  configured: false,
  systems: [] as string[],
  persistent_licenses: false,
};

export function fairplay(
  certificate: Record<string, unknown> | null = null,
  overrides: Record<string, unknown> = {},
) {
  return {
    available: false,
    status: 'provider_required',
    message: 'FairPlay needs a multi-DRM provider, which is not configured yet.',
    provider: NO_PROVIDER,
    certificate,
    ...overrides,
  };
}
