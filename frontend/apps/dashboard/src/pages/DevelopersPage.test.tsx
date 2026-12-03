import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../test/render';
import { me, mockServer, SESSION_OK } from '../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './DevelopersPage';

afterEach(() => vi.unstubAllGlobals());

function key(id: number, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name,
    level: 'otpCreator',
    prefix: `ab${id}cd`,
    created_by: 'Ada Lovelace',
    created_at: '2026-12-01T10:00:00Z',
    last_used_at: null,
    revoked_at: null,
    is_active: true,
    ...overrides,
  };
}

describe('Developers page', () => {
  it('creates a key and shows its secret once', async () => {
    const user = userEvent.setup();
    let keys = [key(1, 'Website')];
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/developers/keys/': () => ({ body: keys }),
      'POST /api/app/developers/keys/': (call) => {
        const created = key(2, (call.body as { name: string }).name);
        keys = [created, ...keys];
        return { status: 201, body: { key: created, secret: 'vsk_ab2cd_s3cr3t-value' } };
      },
    });
    renderApp('/developers');

    const table = await screen.findByRole('table', { name: 'API keys' });
    expect(await within(table).findByText('Website')).toBeInTheDocument();
    expect(within(table).getByText('vsk_ab1cd_…')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create API key' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create an API key' });
    await user.type(within(dialog).getByLabelText('Name'), 'LMS server');
    await user.click(within(dialog).getByRole('button', { name: 'Create key' }));

    const secret = await screen.findByRole('dialog', { name: 'Key “LMS server” created' });
    expect(secret).toHaveTextContent('vsk_ab2cd_s3cr3t-value');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: 'LMS server' });

    await user.click(within(secret).getByRole('button', { name: 'I’ve stored it' }));
    await waitFor(() => expect(screen.queryByText('vsk_ab2cd_s3cr3t-value')).toBeNull());
    expect(await within(table).findByText('LMS server')).toBeInTheDocument();
  });
});
