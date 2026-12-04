import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import {
  bandwidthData,
  envelope,
  me,
  mockServer,
  overviewData,
  securitySettings,
  SESSION_OK,
  videoAnalyticsData,
  videoUsageRow,
  watchTimeData,
} from '../../test/server';
import { videoDetail, VIDEO_ID } from '../../test/fixtures';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './AnalyticsPage';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
};

describe('Overview', () => {
  it('shows the last 30 days and ticks off the checklist from live data', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/me/': { body: me({ usage: { storage_bytes: 3_000_000, videos: 2 } }) },
      'GET /api/app/analytics/overview/': { body: envelope(overviewData()) },
      'GET /api/app/developers/keys/': {
        body: [{ id: 1, name: 'Site', level: 'otpCreator', prefix: 'ab', is_active: true }],
      },
      'GET /api/app/security/settings/': { body: securitySettings({ domains: ['example.com'] }) },
    });
    renderApp('/');

    expect(await screen.findByText('735')).toBeInTheDocument();
    expect(screen.getByText('Watch hours')).toBeInTheDocument();
    expect(screen.getByText('1.5 GB')).toBeInTheDocument();
    expect(screen.getByText('3.0 GB')).toBeInTheDocument();
    expect(screen.getByText('Piracy attempts blocked')).toBeInTheDocument();
    expect(screen.queryByText('Sample')).not.toBeInTheDocument();
    expect(screen.getByText('The last 30 days, in UTC days.')).toBeInTheDocument();
    // Upload, embed (views > 0), domains and an API key: all four done.
    expect(
      await screen.findByText('All set: your videos are protected and embedded.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(4);
  });

  it('shows sample charts, clearly marked, until the first view', async () => {
    mockServer(BASE);
    renderApp('/');
    expect(
      await screen.findByText('Sample data until your first viewer plays a video.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('Sample').length).toBeGreaterThanOrEqual(5));
    expect(screen.getByLabelText('Sample views per day')).toBeInTheDocument();
    expect(
      await screen.findByText('4 of 4 steps left to your first protected embed.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload a video' })).toBeInTheDocument();
  });

  it('tells people without analytics access instead of asking for it', async () => {
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/me/': {
        body: me({ role: 'uploader', capabilities: ['view_content', 'upload'] }),
      },
    });
    renderApp('/');
    expect(
      await screen.findByText(/Ask an owner or admin for analytics access/),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/app/analytics/overview/')).toBe(false);
    expect(calls.some((c) => c.path === '/api/app/security/settings/')).toBe(false);
  });
});

describe('Analytics', () => {
  it('shows bandwidth per day, sorts the table and keeps filters in the address', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/folders/': {
        body: [{ id: 3, name: 'Course A', parent: null, video_count: 2 }],
      },
      'GET /api/app/analytics/bandwidth/': { body: envelope(bandwidthData()) },
    });
    const { router } = renderApp('/analytics?folder=3&user_id=learner-1');

    const table = await screen.findByRole('table', { name: 'Bandwidth and storage per day' });
    expect(screen.getByText('6.0 GB')).toBeInTheDocument();
    const request = calls.find((c) => c.path === '/api/app/analytics/bandwidth/');
    expect(request?.query).toMatchObject({ folder: '3', user_id: 'learner-1' });

    // Newest day first by default; sort by bandwidth ascending then descending.
    const firstCell = () => within(table).getAllByRole('row')[1]!.querySelectorAll('td')[1]!;
    expect(firstCell()).toHaveTextContent('3.0 GB');
    await user.click(within(table).getByRole('button', { name: /Bandwidth/ }));
    expect(firstCell()).toHaveTextContent('3.0 GB');
    await user.click(within(table).getByRole('button', { name: /Bandwidth/ }));
    expect(firstCell()).toHaveTextContent('1.0 GB');

    // The period goes into the address too.
    await user.click(screen.getByRole('combobox', { name: 'Period' }));
    await user.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    await waitFor(() => expect(router.state.location.search).toContain('start='));
    expect(router.state.location.search).toContain('folder=3');
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path === '/api/app/analytics/bandwidth/').at(-1)?.query.start,
      ).toBeTruthy(),
    );
  });

  it('shows a plan-gated tab as a blurred sample with an upgrade link', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/analytics/watch-time/': {
        body: envelope(watchTimeData(), { feature: 'perUser', plan: 'Growth' }),
      },
    });
    renderApp('/analytics?tab=watch-time');

    const prompt = await screen.findByRole('region', { name: 'Upgrade to unlock' });
    expect(prompt).toHaveTextContent('Per-viewer watch time comes with the Growth plan');
    expect(within(prompt).getByRole('link', { name: 'Upgrade to Growth' })).toHaveAttribute(
      'href',
      '/billing',
    );
    // The sample is there, but hidden from assistive tech and blurred.
    expect(screen.getByTestId('gated-sample')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('gated-sample')).toHaveTextContent('learner-1');
  });

  it('explains a filter error and retries', async () => {
    const user = userEvent.setup({ delay: null });
    let fail = true;
    mockServer({
      ...BASE,
      'GET /api/app/analytics/videos/': () =>
        fail
          ? { status: 404, body: { code: 'video_not_found', message: 'No video with this id.' } }
          : {
              body: envelope({
                range: overviewData().range,
                rows: [videoUsageRow('v1', 'Lesson 1', 12)],
              }),
            },
      'GET /api/app/videos/v1/': { body: videoDetail({ id: 'v1', title: 'Lesson 1' }) },
    });
    renderApp('/analytics?tab=videos&video=v1');

    expect(await screen.findByText('That video no longer exists')).toBeInTheDocument();
    expect(screen.getByText('No video with this id.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const table = await screen.findByRole('table', { name: 'Usage per video' });
    expect(within(table).getByText('Lesson 1')).toBeInTheDocument();
    expect(within(table).getByText('25%')).toBeInTheDocument();
  });

  it('shows the empty state when nothing was played', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/analytics/views/': {
        body: envelope({
          range: overviewData().range,
          totals: { views: 0, viewers: 0, watch_seconds: 0, completions: 0 },
          series: [],
        }),
      },
    });
    renderApp('/analytics?tab=views');
    expect(await screen.findByText('No views in this range')).toBeInTheDocument();
  });

  it('shows one video’s series, completion and 5-second heatmap', async () => {
    mockServer({
      ...BASE,
      [`GET /api/app/videos/${VIDEO_ID}/`]: { body: videoDetail() },
      [`GET /api/app/analytics/videos/${VIDEO_ID}/`]: {
        body: envelope(videoAnalyticsData(VIDEO_ID)),
      },
    });
    renderApp(`/analytics?tab=video&video=${VIDEO_ID}`);

    expect(await screen.findByRole('heading', { name: /Intro lesson/ })).toBeInTheDocument();
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /Most played: 0:00–0:05, 40 plays/ }),
    ).toBeInTheDocument();
  });
});
