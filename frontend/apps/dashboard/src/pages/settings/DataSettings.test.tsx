import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Me } from '../../lib/api';
import { videoDetail } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { me, mockServer } from '../../test/server';
import { OriginalDownload } from '../videos/OriginalDownload';
import { DataSettings } from './DataSettings';

afterEach(() => vi.unstubAllGlobals());

function exportRow(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    status: 'ready',
    size: 48_200,
    error: '',
    requested_by: 'ada@example.com',
    created_at: '2026-12-04T10:00:00Z',
    completed_at: '2026-12-04T10:00:05Z',
    expires_at: '2026-12-11T10:00:05Z',
    ...overrides,
  };
}

describe('DataSettings', () => {
  it('lists exports with a download link and requests a new one', async () => {
    const { calls } = mockServer({
      'GET /api/app/organization/exports/': { body: [exportRow(3)] },
      'POST /api/app/organization/exports/': {
        status: 202,
        body: exportRow(4, { status: 'pending', size: 0 }),
      },
    });
    renderWithProviders(<DataSettings me={me() as unknown as Me} />);
    const link = await screen.findByRole('link', { name: /download/i });
    expect(link).toHaveAttribute('href', '/api/app/organization/exports/3/download/');
    expect(screen.getByText(/48 KB/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Request export' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/api/app/organization/exports/'),
      ).toBe(true),
    );
  });

  it('shows the empty state, and only owners can delete', async () => {
    mockServer({ 'GET /api/app/organization/exports/': { body: [] } });
    const admin = me({ role: 'admin', capabilities: ['manage_org', 'view_content'] });
    renderWithProviders(<DataSettings me={admin as unknown as Me} />);
    expect(await screen.findByText('No exports yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete organization' })).not.toBeInTheDocument();
  });

  it('shows an error state when exports fail to load', async () => {
    mockServer({
      'GET /api/app/organization/exports/': { status: 500, body: { code: 'error', message: 'x' } },
    });
    renderWithProviders(<DataSettings me={me() as unknown as Me} />);
    expect(await screen.findByText("Exports didn't load")).toBeInTheDocument();
  });

  it('is hidden without manage_org', () => {
    mockServer({});
    const analyst = me({ role: 'analyst', capabilities: ['view_content'] });
    const { container } = renderWithProviders(<DataSettings me={analyst as unknown as Me} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('deletes the organization only after the name is typed', async () => {
    const { calls } = mockServer({
      'GET /api/app/organization/exports/': { body: [] },
      'POST /api/app/organization/delete/': ({ body }) =>
        (body as { confirm: string }).confirm === 'Ada’s account'
          ? { status: 204 }
          : {
              status: 400,
              body: { code: 'confirmation_mismatch', message: "Type the organization's name." },
            },
      'GET /api/app/me/': { body: me() },
    });
    renderWithProviders(<DataSettings me={me() as unknown as Me} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete organization' }));
    await userEvent.type(screen.getByLabelText('Organization name'), 'Ada');
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(await screen.findByText("Type the organization's name.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Organization name'));
    await userEvent.type(screen.getByLabelText('Organization name'), 'Ada’s account');
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path === '/api/app/organization/delete/').map((c) => c.body),
      ).toEqual([{ confirm: 'Ada' }, { confirm: 'Ada’s account' }]),
    );
  });
});

describe('OriginalDownload', () => {
  it('explains how to switch downloads on when they are off', async () => {
    const video = videoDetail();
    mockServer({
      [`POST /api/app/videos/${video.id}/original/`]: {
        status: 403,
        body: {
          code: 'original_download_disabled',
          message: 'Turn on original-file downloads under Security, Advanced first.',
        },
      },
    });
    renderWithProviders(<OriginalDownload video={video} />);
    await userEvent.click(screen.getByRole('button', { name: 'Download original' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Turn on original-file downloads/);
    expect(screen.getByRole('link', { name: 'Open Security, Advanced' })).toHaveAttribute(
      'href',
      '/security?tab=advanced',
    );
  });

  it('follows the signed link when downloads are on', async () => {
    const video = videoDetail();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'http://localhost' });
    mockServer({
      [`POST /api/app/videos/${video.id}/original/`]: {
        body: {
          url: 'https://s3.example.com/source.mp4?sig=1',
          filename: 'a.mp4',
          expires_in: 300,
        },
      },
    });
    renderWithProviders(<OriginalDownload video={video} />);
    await userEvent.click(screen.getByRole('button', { name: 'Download original' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://s3.example.com/source.mp4?sig=1'),
    );
  });
});
