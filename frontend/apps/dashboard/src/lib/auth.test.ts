import { afterEach, describe, expect, it, vi } from 'vitest';

import { mockServer } from '../test/server';
import { authApi, nextAuthStep, splitErrors } from './auth';

afterEach(() => vi.unstubAllGlobals());

describe('nextAuthStep', () => {
  it('reads pending flows from a 401', () => {
    const flows = (id: string) => ({
      status: 401,
      data: { flows: [{ id: 'login' }, { id, is_pending: true }] },
    });
    expect(nextAuthStep({ status: 200, meta: { is_authenticated: true } })).toBe('done');
    expect(nextAuthStep(flows('verify_email'))).toBe('verify_email');
    expect(nextAuthStep(flows('mfa_authenticate'))).toBe('mfa');
    expect(nextAuthStep(flows('reauthenticate'))).toBe('reauthenticate');
    expect(nextAuthStep({ status: 400, errors: [] })).toBe('error');
    expect(nextAuthStep({ status: 401, data: { flows: [{ id: 'login' }] } })).toBe('error');
  });
});

describe('splitErrors', () => {
  it('keys field errors by param and keeps the rest general', () => {
    expect(
      splitErrors([
        { code: 'invalid', message: 'Bad email.', param: 'email' },
        { code: 'invalid', message: 'Second email error.', param: 'email' },
        { code: 'x', message: 'Wrong password.' },
      ]),
    ).toEqual({ fields: { email: 'Bad email.' }, general: ['Wrong password.'] });
  });
});

describe('authRequest', () => {
  it('sends JSON with the CSRF header', async () => {
    const { calls, fetchMock } = mockServer({
      'POST /api/auth/browser/v1/auth/login': { status: 200, body: { status: 200 } },
    });
    await authApi.login('a@example.com', 'pw');
    expect(calls[0]?.body).toEqual({ email: 'a@example.com', password: 'pw' });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-CSRFToken']).toBe('test-token');
  });

  it('folds the lockout answer into errors', async () => {
    mockServer({
      'POST /api/auth/browser/v1/auth/login': {
        status: 429,
        body: { code: 'locked_out', message: 'Too many failed sign-in attempts.' },
      },
    });
    const response = await authApi.login('a@example.com', 'pw');
    expect(response.status).toBe(429);
    expect(response.errors?.[0]).toMatchObject({ code: 'locked_out' });
  });

  it('reports network failures without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const response = await authApi.session();
    expect(response.status).toBe(0);
    expect(response.errors?.[0]?.code).toBe('network');
  });
});
