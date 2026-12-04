import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import {
  delivery,
  deliveryPage,
  EMPTY_DEVELOPERS,
  me,
  mockServer,
  policy,
  SESSION_OK,
  usageReport,
  webhook,
} from '../../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import '../DevelopersPage';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
  ...EMPTY_DEVELOPERS,
};

describe('Developers: webhooks', () => {
  it('adds an endpoint and shows its signing secret once, and again after rotation', async () => {
    const user = userEvent.setup({ delay: null });
    let hooks: ReturnType<typeof webhook>[] = [];
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/developers/webhooks/': () => ({ body: hooks }),
      'POST /api/app/developers/webhooks/': (call) => {
        const body = call.body as { url: string; events: string[] };
        const created = webhook(7, { url: body.url, events: body.events });
        hooks = [created];
        return { status: 201, body: { webhook: created, secret: 'whsec_Zmlyc3Qtc2VjcmV0' } };
      },
      'POST /api/app/developers/webhooks/7/rotate-secret/': {
        body: {
          secret: 'whsec_c2Vjb25kLXNlY3JldA==',
          previous_secret_expires_at: '2026-12-05T10:00:00Z',
        },
      },
    });
    renderApp('/developers?tab=webhooks');

    expect(await screen.findByText('No webhook endpoints yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add endpoint' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a webhook endpoint' });

    // http is refused before anything is sent.
    await user.type(within(dialog).getByLabelText('Endpoint URL'), 'http://hooks.example.com/in');
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));
    expect(within(dialog).getByText('Webhook URLs must use https.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const url = within(dialog).getByLabelText('Endpoint URL');
    await user.clear(url);
    await user.type(url, 'https://hooks.example.com/in');
    await user.click(within(dialog).getByRole('checkbox', { name: /video:deleted/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));

    const shown = await screen.findByRole('dialog', { name: 'Endpoint added' });
    expect(shown).toHaveTextContent('whsec_Zmlyc3Qtc2VjcmV0');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      url: 'https://hooks.example.com/in',
      description: '',
      events: ['video:ready', 'video:deleted'],
    });
    await user.click(within(shown).getByRole('button', { name: 'I’ve stored it' }));
    await waitFor(() => expect(screen.queryByText('whsec_Zmlyc3Qtc2VjcmV0')).toBeNull());

    const table = await screen.findByRole('table', { name: 'Webhook endpoints' });
    expect(await within(table).findByText('https://hooks.example.com/in')).toBeInTheDocument();
    expect(within(table).getByText('Healthy')).toBeInTheDocument();

    await user.click(
      within(table).getByRole('button', { name: 'Actions for https://hooks.example.com/in' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Rotate signing secret' }));
    const confirm = await screen.findByRole('dialog', { name: 'Rotate the signing secret?' });
    await user.click(within(confirm).getByRole('button', { name: 'Rotate secret' }));
    const rotated = await screen.findByRole('dialog', { name: 'New signing secret' });
    expect(rotated).toHaveTextContent('whsec_c2Vjb25kLXNlY3JldA==');
    expect(rotated).toHaveTextContent(/24 hours/);
  });

  it('shows health: failing and auto-disabled endpoints, with re-enable', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/developers/webhooks/': {
        body: [
          webhook(1, { failing_since: '2026-12-01T10:00:00Z', consecutive_failures: 4 }),
          webhook(2, {
            active: false,
            disabled_at: '2026-12-02T10:00:00Z',
            disabled_reason: 'Failed for 5 days (15 attempts in a row).',
          }),
        ],
      },
      'PATCH /api/app/developers/webhooks/2/': { body: webhook(2) },
    });
    renderApp('/developers?tab=webhooks');

    const table = await screen.findByRole('table', { name: 'Webhook endpoints' });
    expect(await within(table).findByText('Failing')).toBeInTheDocument();
    expect(within(table).getByText(/4 in a row/)).toBeInTheDocument();
    expect(within(table).getByText('Auto-disabled')).toBeInTheDocument();
    expect(within(table).getByText(/Failed for 5 days/)).toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: 'Re-enable' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
        path: '/api/app/developers/webhooks/2/',
        body: { active: true },
      }),
    );
  });

  it('sends a test event and shows the result inline', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/developers/webhooks/': { body: [webhook(1)] },
      'POST /api/app/developers/webhooks/1/test/': {
        body: delivery(50, {
          status: 'succeeded',
          response_code: 204,
          error: '',
          duration_ms: 42,
          is_test: true,
          attempts: 1,
          response_body: '',
        }),
      },
    });
    renderApp('/developers?tab=webhooks');

    const table = await screen.findByRole('table', { name: 'Webhook endpoints' });
    await user.click(await within(table).findByRole('button', { name: 'Test' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send a test event' });
    await user.click(within(dialog).getByRole('button', { name: 'Send test event' }));

    expect(
      await within(dialog).findByText(/Delivered: your endpoint answered 204 in 42 ms/),
    ).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/test/'))?.body).toEqual({ event: 'video:ready' });
  });

  it('opens a delivery, retries it and replays it', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/developers/webhooks/': { body: [webhook(1)] },
      'GET /api/app/developers/webhook-deliveries/': { body: deliveryPage([delivery(9)]) },
      'GET /api/app/developers/webhook-deliveries/9/': { body: delivery(9) },
      'POST /api/app/developers/webhook-deliveries/9/retry/': {
        body: delivery(9, { status: 'succeeded', response_code: 200, error: '', attempts: 4 }),
      },
      'POST /api/app/developers/webhook-deliveries/9/replay/': {
        status: 201,
        body: delivery(10, { replay_of: 9, status: 'pending', attempts: 0 }),
      },
    });
    renderApp('/developers?tab=webhooks');

    const log = await screen.findByRole('table', { name: 'Webhook deliveries' });
    expect(await within(log).findByText('Failed')).toBeInTheDocument();
    await user.click(within(log).getByRole('button', { name: 'Details for delivery 9' }));

    const drawer = await screen.findByRole('dialog', { name: 'video:ready delivery' });
    expect(await within(drawer).findByText('Internal Server Error')).toBeInTheDocument();
    expect(within(drawer).getByText('HTTP 500')).toBeInTheDocument();
    expect(within(drawer).getByText(/"hookId": 1/)).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Retry now' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/9/retry/'))).toBe(true),
    );
    // Delivered now: retry is off, replay still works.
    await waitFor(() =>
      expect(within(drawer).getByRole('button', { name: 'Retry now' })).toBeDisabled(),
    );
    expect(within(drawer).getByText('Delivered')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Replay' }));
    expect(await within(drawer).findByText(/Sent again as delivery #10/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      '/api/app/developers/webhook-deliveries/9/retry/',
      '/api/app/developers/webhook-deliveries/9/replay/',
    ]);
  });

  it('filters the delivery log', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/developers/webhooks/': { body: [webhook(1)] },
      'GET /api/app/developers/webhook-deliveries/': (call) => ({
        body: deliveryPage(call.query.status === 'succeeded' ? [] : [delivery(9)]),
      }),
    });
    renderApp('/developers?tab=webhooks');

    await screen.findByRole('table', { name: 'Webhook deliveries' });
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Delivered' }));

    expect(await screen.findByText('No deliveries match')).toBeInTheDocument();
    const last = calls.filter((c) => c.path === '/api/app/developers/webhook-deliveries/').at(-1);
    expect(last?.query).toMatchObject({ status: 'succeeded', page: '1', limit: '20' });
  });
});

describe('Developers: policies', () => {
  it('validates the form and maps server errors to fields', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'POST /api/app/policies/': {
        status: 409,
        body: { code: 'duplicate_name', message: 'A policy with this name already exists.' },
      },
    });
    renderApp('/developers?tab=policies');

    expect(await screen.findByText('No policies yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New policy' }));
    const dialog = await screen.findByRole('dialog', { name: 'New policy' });

    await user.type(within(dialog).getByLabelText('OTP lifetime (seconds)'), '10');
    await user.type(within(dialog).getByLabelText('Only in these countries'), 'IN, USA');
    await user.click(within(dialog).getByRole('button', { name: 'Create policy' }));
    expect(within(dialog).getByText('Give the policy a name.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Whole seconds from 30 to 604800/)).toBeInTheDocument();
    expect(within(dialog).getByText('“USA” is not a two-letter country code.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(within(dialog).getByLabelText('Name'), 'Course videos');
    const ttl = within(dialog).getByLabelText('OTP lifetime (seconds)');
    await user.clear(ttl);
    await user.type(ttl, '600');
    const allow = within(dialog).getByLabelText('Only in these countries');
    await user.clear(allow);
    await user.type(allow, 'in, us');
    await user.type(within(dialog).getByLabelText('Allowed websites'), 'example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Create policy' }));

    expect(
      await within(dialog).findByText('A policy with this name already exists.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Course videos',
      description: '',
      ttl: 600,
      domains: ['example.com'],
      ip_geo: { allow: ['IN', 'US'] },
      watermark: [],
      watermark_template: null,
      player: null,
      offline: { allowed: false },
    });
    // The offline switch is shown but cannot be turned on.
    expect(within(dialog).getByRole('switch', { name: /Allow offline playback/ })).toBeDisabled();
  });

  it('shows rule errors from the server', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'GET /api/app/policies/': { body: [policy(3, { name: 'Course videos' })] },
      'PATCH /api/app/policies/3/': {
        status: 400,
        body: { code: 'invalid_rules', message: '300.1.1.1 is not an IP address or range.' },
      },
    });
    renderApp('/developers?tab=policies');

    const table = await screen.findByRole('table', { name: 'Security policies' });
    expect(await within(table).findByText('policyId 3')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Actions for Course videos' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit policy' });
    await user.type(within(dialog).getByLabelText('Only from these IPs'), '300.1.1.1');
    await user.click(within(dialog).getByRole('button', { name: 'Save policy' }));
    expect(
      await within(dialog).findByText('300.1.1.1 is not an IP address or range.'),
    ).toBeInTheDocument();
  });

  it('is read-only for people who can only view content', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'GET /api/app/me/': { body: me({ role: 'analyst', capabilities: ['view_content'] }) },
      'GET /api/app/policies/': { body: [policy(3, { name: 'Course videos', ttl: 3600 })] },
    });
    renderApp('/developers');

    // Without developer rights the page opens on policies.
    const table = await screen.findByRole('table', { name: 'Security policies' });
    expect(await within(table).findByText('Course videos')).toBeInTheDocument();
    expect(within(table).getByText('1 h')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New policy' })).toBeNull();

    await user.click(within(table).getByRole('button', { name: 'View' }));
    const dialog = await screen.findByRole('dialog', { name: 'Course videos' });
    expect(within(dialog).getByLabelText('Name')).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Save policy' })).toBeNull();
  });
});

describe('Developers: usage', () => {
  it('charts 30 days and lists each key', async () => {
    mockServer({ ...BASE, 'GET /api/app/developers/usage/': { body: usageReport(10) } });
    renderApp('/developers?tab=usage');

    expect(
      await screen.findByRole('figure', {
        name: 'API requests, errors and throttled requests per day',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/300 requests, 30 errors and 0 throttled/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'API usage by key' });
    expect(within(table).getByText('Website')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Rate limits/ })[0]).toHaveAttribute(
      'href',
      expect.stringMatching(/\/rate-limits-and-idempotency$/),
    );
  });

  it('says so when no key was used', async () => {
    mockServer(BASE);
    renderApp('/developers?tab=usage');
    expect(await screen.findByText('No API requests in the last 30 days')).toBeInTheDocument();
    expect(screen.getByText('No key was used in the last 30 days')).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/developers/usage/': {
        status: 403,
        body: { code: 'permission_denied', message: 'No.' },
      },
    });
    renderApp('/developers?tab=usage');
    // The chart card and the key table each offer a retry.
    expect(await screen.findAllByRole('button', { name: 'Try again' })).toHaveLength(2);
  });
});
