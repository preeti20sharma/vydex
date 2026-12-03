import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../test/render';
import { CONFIG, me, mockServer, SESSION_ANON, SESSION_OK } from '../test/server';

afterEach(() => vi.unstubAllGlobals());

const AUTH = '/api/auth/browser/v1';

describe('route guards', () => {
  it('sends signed-out visitors to sign-in, keeping where they were going', async () => {
    mockServer({ [`GET ${AUTH}/auth/session`]: SESSION_ANON, [`GET ${AUTH}/config`]: CONFIG });
    const { router } = renderApp('/team');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/auth/login');
    expect(router.state.location.search).toBe('?next=%2Fteam');
  });

  it('bounces signed-in users away from the sign-in page', async () => {
    mockServer({
      [`GET ${AUTH}/auth/session`]: SESSION_OK,
      [`GET ${AUTH}/config`]: CONFIG,
      'GET /api/app/me/': { body: me() },
    });
    const { router } = renderApp('/auth/login');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('sign in', () => {
  it('keeps submit disabled until the form is valid, then follows the verify-email flow', async () => {
    const user = userEvent.setup();
    mockServer({
      [`GET ${AUTH}/auth/session`]: SESSION_ANON,
      [`GET ${AUTH}/config`]: CONFIG,
      [`POST ${AUTH}/auth/login`]: {
        status: 401,
        body: { status: 401, data: { flows: [{ id: 'verify_email', is_pending: true }] } },
      },
    });
    const { router } = renderApp('/auth/login');
    const submit = await screen.findByRole('button', { name: 'Sign in' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/work email/i), 'ada@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'secret-password');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/verify-email'));
    expect(await screen.findByText('ada@example.com')).toBeInTheDocument();
  });

  it('shows a wrong-password message from the server', async () => {
    const user = userEvent.setup();
    mockServer({
      [`GET ${AUTH}/auth/session`]: SESSION_ANON,
      [`GET ${AUTH}/config`]: CONFIG,
      [`POST ${AUTH}/auth/login`]: {
        status: 400,
        body: {
          status: 400,
          errors: [
            {
              code: 'email_password_mismatch',
              message: 'The email address and/or password you specified are not correct.',
              param: 'password',
            },
          ],
        },
      },
    });
    renderApp('/auth/login');
    await user.type(await screen.findByLabelText(/work email/i), 'ada@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/are not correct/)).toBeInTheDocument();
  });

  it('shows OAuth providers as unavailable when the server has none configured', async () => {
    mockServer({ [`GET ${AUTH}/auth/session`]: SESSION_ANON, [`GET ${AUTH}/config`]: CONFIG });
    renderApp('/auth/login');
    expect(await screen.findByRole('button', { name: /continue with google/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /continue with microsoft/i })).toBeDisabled();
  });
});

describe('sign up', () => {
  it('posts name, email, password and terms, then asks for the code', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      [`GET ${AUTH}/auth/session`]: SESSION_ANON,
      [`GET ${AUTH}/config`]: CONFIG,
      [`POST ${AUTH}/auth/signup`]: {
        status: 401,
        body: { status: 401, data: { flows: [{ id: 'verify_email', is_pending: true }] } },
      },
    });
    const { router } = renderApp('/auth/signup');
    await user.type(await screen.findByLabelText(/full name/i), 'Ada Lovelace');
    await user.type(screen.getByLabelText(/work email/i), 'ada@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'long-enough-pw');
    await user.type(screen.getByLabelText(/confirm password/i), 'long-enough-pX');
    expect(await screen.findByText('The passwords do not match.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/confirm password/i));
    await user.type(screen.getByLabelText(/confirm password/i), 'long-enough-pw');
    const submit = screen.getByRole('button', { name: 'Create account' });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/verify-email'));
    expect(calls.find((c) => c.path.endsWith('/signup'))?.body).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'long-enough-pw',
      terms: true,
    });
  });
});

describe('signed-in shell', () => {
  it('shows the organization, the trial banner and grouped navigation', async () => {
    mockServer({
      [`GET ${AUTH}/auth/session`]: SESSION_OK,
      'GET /api/app/me/': { body: me() },
    });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Welcome, Ada' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /organization: ada’s account/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/free trial: 28 days left/i)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /overview/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: /team/i })).toBeInTheDocument();
  });
});
