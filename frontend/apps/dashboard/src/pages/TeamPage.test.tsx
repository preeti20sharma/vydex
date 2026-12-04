import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../test/render';
import { me, mockServer, SESSION_OK } from '../test/server';

afterEach(() => vi.unstubAllGlobals());

const TEAM = {
  members: [
    {
      id: 1,
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      role: 'owner',
      active_from: '2026-12-01T00:00:00Z',
      is_you: true,
    },
    {
      id: 2,
      email: 'uma@example.com',
      name: 'Uma',
      role: 'uploader',
      active_from: '2026-12-02T00:00:00Z',
      is_you: false,
    },
  ],
  invitations: [
    {
      id: 7,
      email: 'new@example.com',
      role: 'analyst',
      status: 'pending',
      invited_by: 'Ada Lovelace',
      created_at: '2026-12-02T00:00:00Z',
      expires_at: '2026-12-09T00:00:00Z',
    },
  ],
  seats_used: 3,
  seat_limit: 5,
  roles: [],
};

describe('Team page', () => {
  it('lists members, invitations and seats, and sends an invitation', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/team/': { body: TEAM },
      'POST /api/app/team/invitations/': (call) => ({
        status: 201,
        body: {
          id: 8,
          ...(call.body as object),
          status: 'pending',
          invited_by: 'Ada',
          created_at: '',
          expires_at: '',
        },
      }),
    });
    renderApp('/team');
    const members = await screen.findByRole('table', { name: 'Team members' });
    expect(within(members).getByText('uma@example.com')).toBeInTheDocument();
    expect(within(members).getByText('You')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Pending invitations' })).toHaveTextContent(
      'new@example.com',
    );
    expect(screen.getByText('Team seats')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /invite teammate/i }));
    const dialog = await screen.findByRole('dialog');
    const send = within(dialog).getByRole('button', { name: /send invitation/i });
    expect(send).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/email/i), 'Bo@Example.com');
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        email: 'bo@example.com',
        role: 'uploader',
      }),
    );
  });

  it('shows the seat-limit message from the server', async () => {
    const user = userEvent.setup();
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/team/': { body: TEAM },
      'POST /api/app/team/invitations/': {
        status: 409,
        body: {
          code: 'seat_limit_reached',
          message: 'Your plan includes 5 team seats and all are in use.',
        },
      },
    });
    renderApp('/team');
    await user.click(await screen.findByRole('button', { name: /invite teammate/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/email/i), 'bo@example.com');
    await user.click(within(dialog).getByRole('button', { name: /send invitation/i }));
    expect(await within(dialog).findByText(/all are in use/)).toBeInTheDocument();
  });

  it('hides invitations and role controls from roles that cannot manage the team', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': {
        body: me({ role: 'analyst', capabilities: ['view_content', 'view_analytics'] }),
      },
      'GET /api/app/team/': { body: { ...TEAM, invitations: [] } },
    });
    renderApp('/team');
    await screen.findByRole('table', { name: 'Team members' });
    expect(screen.queryByRole('button', { name: /invite teammate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Pending invitations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
