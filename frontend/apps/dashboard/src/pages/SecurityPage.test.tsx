import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { splitSites } from '../lib/security';
import { renderApp } from '../test/render';
import { me, mockServer, SESSION_OK } from '../test/server';

afterEach(() => vi.unstubAllGlobals());

const SITES = '/api/app/security/sites/';

describe('Security page', () => {
  it('warns while the list is empty and saves registered websites', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      [`GET ${SITES}`]: { body: { domains: [] } },
      [`PUT ${SITES}`]: { body: { domains: ['*.lms.example', 'school.example'] } },
    });
    renderApp('/security');
    expect(await screen.findByText(/No website is registered/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save websites' })).toBeDisabled();

    await user.type(
      screen.getByLabelText('Websites'),
      'https://school.example/courses{enter}*.lms.example',
    );
    await user.click(screen.getByRole('button', { name: 'Save websites' }));
    expect(await screen.findByText(/play only on the websites below/)).toBeInTheDocument();
    expect(screen.getByLabelText('Websites')).toHaveValue('*.lms.example\nschool.example');
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      domains: ['https://school.example/courses', '*.lms.example'],
    });
  });

  it('shows the server’s message for a bad entry', async () => {
    const user = userEvent.setup();
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      [`GET ${SITES}`]: { body: { domains: ['school.example'] } },
      [`PUT ${SITES}`]: {
        status: 400,
        body: { code: 'invalid_rules', message: '“a b” is not a domain.', details: {} },
      },
    });
    renderApp('/security');
    await user.type(await screen.findByLabelText('Websites'), '{enter}a b');
    await user.click(screen.getByRole('button', { name: 'Save websites' }));
    expect(await screen.findByText('“a b” is not a domain.')).toBeInTheDocument();
  });

  it('is read-only without the security capability', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me({ role: 'uploader', capabilities: ['view_content'] }) },
      [`GET ${SITES}`]: { body: { domains: ['school.example'] } },
    });
    renderApp('/security');
    expect(await screen.findByLabelText('Websites')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save websites' })).toBeNull();
  });

  it('splits lines and commas', () => {
    expect(splitSites(' a.com, b.com\n\na.com ')).toEqual(['a.com', 'b.com']);
  });
});
