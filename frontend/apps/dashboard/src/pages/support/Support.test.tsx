import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { supportInfo, ticket } from '../../test/billing';
import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
  'GET /api/app/support/': { body: supportInfo() },
};

describe('Support page', () => {
  it('shows an empty ticket list, guides, tutorials and the demo link', async () => {
    mockServer({ ...BASE, 'GET /api/app/support/tickets/': { body: [] } });
    renderApp('/support');
    // The first test also pays for loading the lazy page module.
    expect(
      await screen.findByText('No tickets yet', undefined, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.getByText('Playback problems')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Quickstart/ })).toHaveAttribute('target', '_blank');
    expect(await screen.findByRole('link', { name: 'Request a demo' })).toHaveAttribute(
      'href',
      'https://example.com/contact/?topic=demo',
    );
    expect(screen.getByRole('link', { name: 'support@example.com' })).toHaveAttribute(
      'href',
      'mailto:support@example.com',
    );
  });

  it('opens a ticket and shows it', async () => {
    const user = userEvent.setup();
    const created = ticket(9, {
      subject: 'Upload stuck at 99%',
      category: 'upload',
      status: 'open',
      replies: 0,
      messages: [
        {
          id: 1,
          author: 'Ada Lovelace',
          is_staff: false,
          body: 'My upload stops at 99% every time.',
          created_at: '2026-12-04T10:00:00Z',
        },
      ],
    });
    let tickets: unknown[] = [];
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/support/tickets/': () => ({ body: tickets }),
      'POST /api/app/support/tickets/': () => {
        tickets = [created];
        return { status: 201, body: created };
      },
      'GET /api/app/support/tickets/9/': { body: created },
    });
    renderApp('/support');
    await screen.findByText('No tickets yet');

    await user.click(screen.getByRole('button', { name: 'Send to support' }));
    expect(await screen.findByText('Use at least 4 characters.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Subject'), 'Upload stuck at 99%');
    await user.click(screen.getByRole('combobox', { name: 'Topic' }));
    await user.click(await screen.findByRole('option', { name: 'Uploads' }));
    await user.type(screen.getByLabelText('What happened?'), 'My upload stops at 99% every time.');
    await user.click(screen.getByRole('button', { name: 'Send to support' }));

    const drawer = await screen.findByRole('dialog');
    expect(
      await within(drawer).findByText('My upload stops at 99% every time.'),
    ).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/app/support/tickets/');
    expect(post?.body).toEqual({
      subject: 'Upload stuck at 99%',
      category: 'upload',
      priority: 'normal',
      message: 'My upload stops at 99% every time.',
      video_id: '',
    });
    // The drawer is modal, so the list behind it is hidden from the accessibility tree.
    const table = screen.getByRole('table', { name: 'Support tickets', hidden: true });
    expect(await within(table).findByText(/Upload stuck at 99%/)).toBeInTheDocument();
  });

  it('opens a ticket from the link, replies and resolves it', async () => {
    const user = userEvent.setup();
    const open = ticket(4);
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/support/tickets/': { body: [open] },
      'GET /api/app/support/tickets/4/': { body: open },
      'POST /api/app/support/tickets/4/messages/': (call) => ({
        status: 201,
        body: {
          ...open,
          status: 'open',
          messages: [
            ...open.messages,
            {
              id: 3,
              author: 'Ada Lovelace',
              is_staff: false,
              body: (call.body as { message: string }).message,
              created_at: '2026-12-04T10:00:00Z',
            },
          ],
        },
      }),
      'POST /api/app/support/tickets/4/resolve/': { body: { ...open, status: 'resolved' } },
    });
    renderApp('/support?ticket=4');

    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Which country are they in?')).toBeInTheDocument();
    await user.type(within(drawer).getByLabelText('Reply'), 'Mostly India.');
    await user.click(within(drawer).getByRole('button', { name: 'Send reply' }));
    expect(await within(drawer).findByText('Mostly India.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/app/support/tickets/4/messages/')).toBe(true);

    await user.click(within(drawer).getByRole('button', { name: 'Mark resolved' }));
    expect(await within(drawer).findByText(/Resolved · opened by/)).toBeInTheDocument();
  });

  it('shows an error with a retry when tickets fail to load', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/support/tickets/': { status: 500, body: { detail: 'boom' } },
    });
    renderApp('/support');
    // Server errors are retried twice (with backoff) before the error state shows.
    expect(
      await screen.findByRole('button', { name: /try again/i }, { timeout: 10_000 }),
    ).toBeInTheDocument();
  });
});
