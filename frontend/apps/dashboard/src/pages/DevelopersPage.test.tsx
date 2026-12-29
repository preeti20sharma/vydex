import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../test/render';
import { me, mockServer, SESSION_OK } from '../test/server';

afterEach(() => vi.unstubAllGlobals());

const KEYS = '/api/app/developers/keys/';
const key = (id: number, name: string, active = true) => ({
  id,
  name,
  level: 'otpCreator',
  prefix: `abc${id}`,
  created_by: 'Ada Lovelace',
  created_at: '2026-12-01T00:00:00Z',
  last_used_at: null,
  revoked_at: active ? null : '2026-12-02T00:00:00Z',
  is_active: active,
});

describe('Developers page', () => {
  it('creates a key, shows the secret until dismissed, and revokes it', async () => {
    const user = userEvent.setup();
    let rows = [key(1, 'Old server', false)];
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      [`GET ${KEYS}`]: () => ({ body: rows }),
      [`POST ${KEYS}`]: () => {
        rows = [key(2, 'Website'), ...rows];
        return { status: 201, body: { key: rows[0], secret: 'vsk_abc2_topsecret' } };
      },
      [`DELETE ${KEYS}2/`]: () => {
        rows = [key(2, 'Website', false), key(1, 'Old server', false)];
        return { status: 204 };
      },
    });
    renderApp('/developers');
    expect(await screen.findByText('Old server')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke Old server' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Create API key' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create an API key' });
    expect(within(dialog).getByRole('button', { name: 'Create key' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Name'), ' Website ');
    await user.click(within(dialog).getByRole('button', { name: 'Create key' }));

    expect(await screen.findByText('vsk_abc2_topsecret')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === KEYS)?.body).toEqual({
      name: 'Website',
      level: 'otpCreator',
    });
    await user.click(await screen.findByRole('button', { name: 'I’ve saved it' }));
    expect(screen.queryByText('vsk_abc2_topsecret')).toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Revoke Website' }));
    const confirm = await screen.findByRole('dialog', { name: 'Revoke Website?' });
    await user.click(within(confirm).getByRole('button', { name: 'Revoke key' }));
    await waitFor(() => expect(screen.getAllByText('Revoked')).toHaveLength(2));
  });

  it('explains itself to people who can’t manage keys, without calling the API', async () => {
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me({ role: 'uploader', capabilities: ['view_content'] }) },
    });
    renderApp('/developers');
    expect(await screen.findByText('You don’t have access to API keys')).toBeInTheDocument();
    expect(calls.some((c) => c.path === KEYS)).toBe(false);
  });
});
