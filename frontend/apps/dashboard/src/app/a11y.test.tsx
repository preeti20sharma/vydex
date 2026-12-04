import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { axeViolations } from '../test/axe';
import { renderApp } from '../test/render';
import { CONFIG, mockServer, SESSION_ANON } from '../test/server';

afterEach(() => vi.unstubAllGlobals());

const AUTH = '/api/auth/browser/v1';

describe('accessibility (axe, WCAG 2.1 AA without contrast)', () => {
  it.each([
    ['/auth/login', 'Sign in'],
    ['/auth/signup', /Start your free trial|Create your account|Sign up/],
    ['/auth/forgot-password', /password/i],
  ])('%s has no violations', async (path, heading) => {
    mockServer({ [`GET ${AUTH}/auth/session`]: SESSION_ANON, [`GET ${AUTH}/config`]: CONFIG });
    const { container } = renderApp(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
