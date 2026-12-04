import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './IntegrationsPage';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
};

describe('Integrations', () => {
  it('shows the WordPress install steps, settings and shortcode examples', async () => {
    mockServer(BASE);
    renderApp('/integrations');

    expect(await screen.findByRole('heading', { name: 'Integrations' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Install the plugin' })).toBeInTheDocument();
    expect(screen.getByText('[vaultstream id="VIDEO_ID"]')).toBeInTheDocument();
    expect(screen.getByText(/OTPs are never cached/)).toBeInTheDocument();
    const guide = screen.getByRole('link', { name: /WordPress guide/ });
    expect(guide).toHaveAttribute('href', expect.stringMatching(/\/wordpress$/));
    expect(guide).toHaveAttribute('target', '_blank');
    // The secret only ever appears as a placeholder.
    expect(document.body.textContent).not.toMatch(/sk_live/);
  });

  it('switches to Moodle and the mobile SDK previews', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer(BASE);
    const { router } = renderApp('/integrations');

    await user.click(await screen.findByRole('tab', { name: 'Moodle and LMS' }));
    expect(router.state.location.search).toBe('?tab=lms');
    expect(await screen.findByRole('heading', { name: 'Moodle' })).toBeInTheDocument();
    expect(screen.getByText(/encrypted code proves/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /React Native/ }));
    const rn = await screen.findByRole('tabpanel');
    expect(within(rn).getByText(/Preview: the React Native SDK/)).toBeInTheDocument();
    expect(within(rn).getByRole('link', { name: /Mobile SDK guide/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/mobile-sdks$/),
    );
  });

  it('opens the Flutter tab from the URL', async () => {
    mockServer(BASE);
    renderApp('/integrations?tab=flutter');
    expect(await screen.findByText(/Preview: the Flutter SDK/)).toBeInTheDocument();
    expect(screen.getByText(/not implemented yet/)).toBeInTheDocument();
  });
});
