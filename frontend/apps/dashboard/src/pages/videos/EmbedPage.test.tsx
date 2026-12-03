import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIDEO_ID, videoDetail } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './EmbedPage';

afterEach(() => vi.unstubAllGlobals());

function embed(id: number, label: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    label,
    created_by: 'Ada Lovelace',
    created_at: '2026-12-02T10:00:00Z',
    expires_at: '2026-12-09T10:00:00Z',
    last_used_at: null as string | null,
    revoked_at: null as string | null,
    domains: ['example.com'],
    ip_geo: {},
    has_watermark: false,
    is_active: true,
    ...overrides,
  };
}

describe('Embed page', () => {
  it('shows a new Quick embed code once, then revokes a link', async () => {
    const user = userEvent.setup();
    let embeds = [embed(5, 'Front page')];
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      [`GET /api/app/videos/${VIDEO_ID}/`]: { body: videoDetail() },
      [`GET /api/app/videos/${VIDEO_ID}/embeds/`]: () => ({ body: embeds }),
      'GET /api/app/player-profiles/': { body: [] },
      'GET /api/app/watermark-templates/': { body: [] },
      [`POST /api/app/videos/${VIDEO_ID}/embeds/`]: (call) => {
        const created = embed(6, (call.body as { label: string }).label);
        embeds = [created, ...embeds];
        return {
          status: 201,
          body: {
            embed: created,
            otp: 'otp-secret-123',
            playback_info: 'pbi-456',
            player_url: 'http://localhost:5174/v1/?otp=otp-secret-123&playbackInfo=pbi-456',
          },
        };
      },
      'DELETE /api/app/embeds/5/': () => {
        embeds = embeds.map((e) =>
          e.id === 5 ? { ...e, is_active: false, revoked_at: '2026-12-03T00:00:00Z' } : e,
        );
        return { status: 204 };
      },
    });
    renderApp(`/videos/${VIDEO_ID}/embed`);

    expect(
      await screen.findByRole('heading', { name: 'Embed “Intro lesson”' }),
    ).toBeInTheDocument();
    // The default tab is the server-side OTP guide, with samples for each language.
    expect(screen.getByRole('tab', { name: 'Custom backend', selected: true })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Quick embed' }));
    const table = await screen.findByRole('table', { name: 'Quick embed links' });
    expect(await within(table).findByText('Front page')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Label'), 'Course page');
    await user.click(screen.getByRole('button', { name: 'Create embed code' }));

    const dialog = await screen.findByRole('dialog', { name: 'Your embed code' });
    expect(dialog).toHaveTextContent('otp=otp-secret-123');
    expect(dialog).toHaveTextContent('playbackInfo=pbi-456');
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({
      label: 'Course page',
      days: 7,
      domains: '',
      ip_geo: {},
      player: null,
      watermark: [],
      watermark_template_id: null,
    });

    await user.click(within(dialog).getByRole('button', { name: 'I’ve copied it' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Your embed code' })).not.toBeInTheDocument(),
    );
    // Once closed, the code is gone for good: the list never shows the OTP.
    expect(await within(table).findByText('Course page')).toBeInTheDocument();
    expect(screen.queryByText(/otp-secret-123/)).not.toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: 'Revoke Front page' }));
    const confirm = await screen.findByRole('dialog', { name: 'Revoke this link?' });
    await user.click(within(confirm).getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/app/embeds/5/')).toBe(
        true,
      ),
    );
    expect(await within(table).findByText('Revoked')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Revoke Front page' })).toBeNull();
  });
});
