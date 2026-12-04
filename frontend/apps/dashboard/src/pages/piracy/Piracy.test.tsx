import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import {
  block,
  envelope,
  me,
  mockServer,
  piracySettings,
  piracySummary,
  piracyViewer,
  SESSION_OK,
  timeline,
  viewersPage,
  watchRule,
} from '../../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './PiracyPage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const VIEWERS = [
  piracyViewer('learner-7'),
  piracyViewer('ip:198.51.100.4', { priority: 'low', score: 12, blocked: true }),
];

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
  'GET /api/app/piracy/summary/': { body: envelope(piracySummary()) },
  'GET /api/app/piracy/viewers/': { body: envelope(viewersPage(VIEWERS)) },
};

describe('Piracy tracker: viewers', () => {
  it('shows the KPIs and the viewers, and blocks a user ID after confirming', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/piracy/timeline/': (call) => ({ body: timeline(call.query.viewer!) }),
      'POST /api/app/piracy/blocks/': (call) => ({
        status: 201,
        body: block(5, call.body as Record<string, unknown>),
      }),
    });
    renderApp('/piracy');

    const summary = await screen.findByLabelText('Piracy summary');
    await waitFor(() => expect(summary).toHaveTextContent('57'));
    expect(summary).toHaveTextContent('Confirmed piracy');
    expect(summary).toHaveTextContent('Active blocks');

    const table = await screen.findByRole('table', { name: 'Viewers by risk' });
    const row = (await within(table).findByText('learner-7')).closest('tr')!;
    expect(row).toHaveTextContent('Too many concurrent sessions');
    expect(row).toHaveTextContent('85');
    expect(within(row).getByText('High')).toBeInTheDocument();
    expect(within(table).getByText('198.51.100.4').closest('tr')).toHaveTextContent('Blocked');

    // Drill down: the timeline shows where and how they played.
    await user.click(row);
    const drawer = await screen.findByRole('dialog', { name: 'learner-7' });
    expect((await within(drawer).findAllByText('fp-abc123')).length).toBeGreaterThan(0);
    expect(within(drawer).getAllByText('203.0.113.7').length).toBeGreaterThan(0);
    expect(within(drawer).getAllByText(/Chrome\/131/).length).toBeGreaterThan(0);
    expect(within(drawer).getAllByText('India').length).toBeGreaterThan(0);
    expect(calls.find((c) => c.path === '/api/app/piracy/timeline/')?.query.viewer).toBe(
      'learner-7',
    );

    await user.click(within(drawer).getByRole('button', { name: 'Block user ID' }));
    const confirm = await screen.findByRole('dialog', { name: 'Block this user ID?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(confirm).getByRole('combobox', { name: 'Duration' }));
    await user.click(await screen.findByRole('option', { name: '7 days' }));
    await user.type(within(confirm).getByLabelText('Reason (optional)'), 'Shared login');
    await user.click(within(confirm).getByRole('button', { name: 'Block user ID' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        type: 'user_id',
        value: 'learner-7',
        reason: 'Shared login',
        hours: 168,
      }),
    );
    expect(await screen.findByText('User ID learner-7 blocked.')).toBeInTheDocument();
  });

  it('blocks an IP with a duration and shows a bad address on the field', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'GET /api/app/piracy/timeline/': (call) => ({ body: timeline(call.query.viewer!) }),
      'POST /api/app/piracy/blocks/': {
        status: 400,
        body: { code: 'invalid_ip', message: '“203.0.113.7x” is not an IP address.' },
      },
    });
    renderApp('/piracy');
    const table = await screen.findByRole('table', { name: 'Viewers by risk' });
    await user.click(await within(table).findByText('learner-7'));
    const drawer = await screen.findByRole('dialog', { name: 'learner-7' });
    await user.click(await within(drawer).findByRole('button', { name: 'Block IP' }));
    const confirm = await screen.findByRole('dialog', { name: 'Block this IP address?' });
    const field = within(confirm).getByLabelText('IP address');
    expect(field).toHaveValue('203.0.113.7');
    await user.type(field, 'x');
    await user.click(within(confirm).getByRole('button', { name: 'Block IP address' }));
    expect(
      await within(confirm).findByText('“203.0.113.7x” is not an IP address.'),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('offers no actions without Manage security', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'GET /api/app/me/': {
        body: me({ role: 'analyst', capabilities: ['view_content', 'view_analytics'] }),
      },
      'GET /api/app/piracy/timeline/': (call) => ({
        body: timeline(call.query.viewer!, { blocks: [block(9, { value: 'learner-7' })] }),
      }),
    });
    renderApp('/piracy');
    const table = await screen.findByRole('table', { name: 'Viewers by risk' });
    await user.click(await within(table).findByText('learner-7'));
    const drawer = await screen.findByRole('dialog', { name: 'learner-7' });
    expect(await within(drawer).findByText('Active blocks')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Block|Warn|Unblock/ })).toBeNull();
  });

  it('downloads the viewers as CSV with the current filters', async () => {
    const user = userEvent.setup({ delay: null });
    const create = vi.fn(() => 'blob:csv');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/piracy/export/': {
        body: 'viewer,score\nlearner-7,85\n',
        headers: {
          'Content-Disposition': 'attachment; filename="piracy-2026-11-05-to-2026-12-04.csv"',
        },
      },
    });
    renderApp('/piracy');
    await screen.findByRole('table', { name: 'Viewers by risk' });
    await user.click(screen.getByRole('button', { name: /High/ }));
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => expect(clicked).toEqual(['piracy-2026-11-05-to-2026-12-04.csv']));
    expect(create).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.path === '/api/app/piracy/export/')?.query).toEqual({
      priority: 'high',
    });
  });

  it('shows the gated sample with an upgrade prompt on a plan without the tracker', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/piracy/summary/': {
        body: envelope(piracySummary(), { feature: 'piracy', plan: 'Growth' }),
      },
      'GET /api/app/piracy/viewers/': {
        body: envelope(viewersPage(VIEWERS), { feature: 'piracy', plan: 'Growth' }),
      },
    });
    renderApp('/piracy');
    const prompt = await screen.findByRole('region', { name: 'Upgrade to unlock' });
    expect(prompt).toHaveTextContent('The piracy tracker comes with the Growth plan');
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    expect(screen.getByTestId('gated-sample')).toHaveTextContent('learner-7');
  });
});

describe('Piracy tracker: blocks', () => {
  it('lists blocks and unblocks after confirming', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/piracy/blocks/': { body: [block(4, { expires_at: '2026-12-05T10:00:00Z' })] },
      'DELETE /api/app/piracy/blocks/4/': { status: 204 },
    });
    renderApp('/piracy?tab=blocks');
    const table = await screen.findByRole('table', { name: 'Blocks' });
    expect(await within(table).findByText('learner-9')).toBeInTheDocument();
    expect(within(table).getByText('Shared login')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Unblock learner-9' }));
    const confirm = await screen.findByRole('dialog', { name: 'Unblock learner-9?' });
    await user.click(within(confirm).getByRole('button', { name: 'Unblock' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.path === '/api/app/piracy/blocks/4/'),
      ).toBe(true),
    );
  });
});

describe('Piracy tracker: rules', () => {
  it('validates thresholds and maps invalid_thresholds to the right field', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/piracy/settings/': { body: piracySettings() },
      'PUT /api/app/piracy/settings/': {
        status: 400,
        body: {
          code: 'invalid_thresholds',
          message: 'Thresholds must be above zero and in order: low <= medium <= high.',
        },
      },
    });
    renderApp('/piracy?tab=rules');

    const high = await screen.findByLabelText('High from');
    await user.clear(high);
    await user.type(high, '30');
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    expect(
      await screen.findByText('Thresholds go up: Low ≤ Medium ≤ High, all above zero.'),
    ).toBeInTheDocument();
    expect(high).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    // Weights are checked too.
    await user.clear(high);
    await user.type(high, '90');
    const weight = screen.getByLabelText('Weight for Browser automation');
    await user.clear(weight);
    await user.type(weight, '5000');
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    expect(await screen.findByText('From 0 to 1,000.')).toBeInTheDocument();

    // The server's own threshold check lands on the threshold that is out of order.
    await user.clear(weight);
    await user.type(weight, '50');
    const medium = screen.getByLabelText('Medium from');
    await user.clear(medium);
    await user.type(medium, '40');
    await user.click(screen.getByLabelText('Auto-block viewers who reach a priority'));
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      high_threshold: 90,
      weights: { webdriver: 50 },
      auto_block: true,
      auto_block_hours: 24,
      concurrent_limit: null,
    });
    expect(
      await screen.findByText('Thresholds must be above zero and in order: low <= medium <= high.'),
    ).toBeInTheDocument();
    expect(medium).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows watch-time rules as an upgrade on Growth', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/piracy/watch-rules/': {
        body: envelope({ rules: [watchRule(1)] }, { feature: 'watchRules', plan: 'Scale' }),
      },
    });
    renderApp('/piracy?tab=watch-rules');
    const prompt = await screen.findByRole('region', { name: 'Upgrade to unlock' });
    expect(prompt).toHaveTextContent('Watch-time rules comes with the Scale plan');
    expect(within(prompt).getByRole('link', { name: 'Upgrade to Scale' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
  });

  it('adds a watch-time rule for a folder, 180 days by default', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/folders/': {
        body: [{ id: 3, name: 'Data course', parent: null, video_count: 4 }],
      },
      'GET /api/app/piracy/watch-rules/': { body: envelope({ rules: [] }) },
      'POST /api/app/piracy/watch-rules/': (call) => ({
        status: 201,
        body: watchRule(2, call.body as Record<string, unknown>),
      }),
    });
    renderApp('/piracy?tab=watch-rules');
    expect(await screen.findByText('No watch-time rules yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a watch-time rule' });
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(within(dialog).getByText('Pick the folder this rule watches.')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Name'), 'Data course');
    await user.click(within(dialog).getByRole('combobox', { name: /Folder/ }));
    await user.click(await screen.findByRole('option', { name: 'Data course' }));
    await user.type(within(dialog).getByLabelText('Time allowed (hours)'), '10');
    expect(within(dialog).getByLabelText('Window (days)')).toHaveValue(180);
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        name: 'Data course',
        folder_id: 3,
        allowed_seconds: 36_000,
        window_days: 180,
        auto_block: false,
        enabled: true,
      }),
    );
  });
});
