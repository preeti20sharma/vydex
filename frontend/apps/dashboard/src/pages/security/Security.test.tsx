import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import { fairplay, me, mockServer, securitySettings, SESSION_OK } from '../../test/server';
// The route loads this page lazily; load it up front so the test isn't racing the import.
import './SecurityPage';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me() },
  'GET /api/app/security/settings/': { body: securitySettings() },
  'GET /api/app/security/fairplay/': { body: fairplay() },
};

const CERT = {
  filename: 'fairplay.cer',
  uploaded_at: '2026-12-04T10:00:00Z',
  subject: 'CN=Ada Media FPS',
  serial: '1A2B3C',
  expires_at: '2027-12-04T10:00:00Z',
  sha256: 'ab'.repeat(32),
};

describe('Security: domain whitelist', () => {
  it('saves domains and the override, and maps domains_required to the field', async () => {
    const user = userEvent.setup({ delay: null });
    let reply: { status?: number; body: unknown } = {
      status: 400,
      body: {
        code: 'domains_required',
        message: 'Add at least one domain before overriding video and API whitelists.',
      },
    };
    const { calls } = mockServer({
      ...BASE,
      'PUT /api/app/security/settings/': () => reply,
    });
    renderApp('/security');

    const domains = await screen.findByLabelText('Domains');
    // A bad entry never reaches the server.
    await user.type(domains, 'not a domain');
    await user.click(screen.getByRole('button', { name: 'Save whitelist' }));
    expect(await screen.findByText(/is not a domain like example.com/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await user.clear(domains);
    await user.type(domains, 'learn.example.com{enter}*.example.org');
    await user.click(screen.getByLabelText(/Override video and API whitelists/));
    await user.click(screen.getByRole('button', { name: 'Save whitelist' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        domains: ['learn.example.com', '*.example.org'],
        override_whitelists: true,
      }),
    );
    // The server's refusal lands on the domains field.
    expect(
      await screen.findByText(
        'Add at least one domain before overriding video and API whitelists.',
      ),
    ).toBeInTheDocument();
    expect(domains).toHaveAttribute('aria-invalid', 'true');

    reply = {
      body: securitySettings({
        domains: ['*.example.org', 'learn.example.com'],
        override_whitelists: true,
      }),
    };
    await user.click(screen.getByRole('button', { name: 'Save whitelist' }));
    expect(await screen.findByText('Domain whitelist saved.')).toBeInTheDocument();
  });

  it('saves country and IP rules', async () => {
    const user = userEvent.setup({ delay: null });
    const { calls } = mockServer({
      ...BASE,
      'PUT /api/app/security/settings/': (call) => ({
        body: securitySettings(call.body as Record<string, unknown>),
      }),
    });
    renderApp('/security?tab=geo');

    const countryGroup = await screen.findByRole('group', { name: 'Country rule' });
    await user.click(within(countryGroup).getByRole('button', { name: 'Allow only listed' }));
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    expect(
      await screen.findByText('Pick at least one country, or every viewer is refused.'),
    ).toBeInTheDocument();

    const picker = screen.getByLabelText('Allowed countries');
    await user.type(picker, 'Indi');
    await user.click(await screen.findByRole('option', { name: 'India (IN)' }));
    const ipGroup = screen.getByRole('group', { name: 'IP rule' });
    await user.click(within(ipGroup).getByRole('button', { name: 'Block listed' }));
    await user.type(screen.getByLabelText('Blocked addresses'), '203.0.113.0/24');
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        country_mode: 'allow',
        countries: ['IN'],
        ip_mode: 'block',
        ips: ['203.0.113.0/24'],
      }),
    );
  });

  it('asks people without Manage security to ask an admin', async () => {
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/me/': {
        body: me({ role: 'analyst', capabilities: ['view_content', 'view_analytics'] }),
      },
    });
    renderApp('/security');
    expect(
      await screen.findByText('Ask an owner or admin to manage security settings.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/api/app/security/settings/')).toBe(false);
  });
});

describe('Security: iOS/Safari playback', () => {
  it('explains FairPlay status, uploads a certificate and deletes it after confirming', async () => {
    const user = userEvent.setup({ delay: null });
    let status = fairplay();
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/security/fairplay/': () => ({ body: status }),
      'POST /api/app/security/fairplay/': () => {
        status = fairplay(CERT);
        return { body: status };
      },
      'DELETE /api/app/security/fairplay/': () => {
        status = fairplay();
        return { body: status };
      },
    });
    renderApp('/security?tab=ios');

    expect(await screen.findByText('Provider required')).toBeInTheDocument();
    expect(
      screen.getByText(/needs a multi-DRM provider, which is not configured yet/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Request the FairPlay Streaming deployment package'),
    ).toBeInTheDocument();

    const file = new File([new Uint8Array([48, 130, 1, 10])], 'fairplay.cer', {
      type: 'application/x-x509-ca-cert',
    });
    await user.upload(screen.getByTestId('file-input'), file);
    const details = await screen.findByLabelText('Certificate details');
    expect(details).toHaveTextContent('CN=Ada Media FPS');
    expect(details).toHaveTextContent('1A2B3C');
    expect(details).toHaveTextContent('fairplay.cer');
    const upload = calls.find((c) => c.method === 'POST');
    expect(upload?.body).toBeInstanceOf(FormData);
    expect((upload?.body as FormData).get('certificate')).toBeInstanceOf(File);

    await user.click(screen.getByRole('button', { name: 'Delete certificate' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the FairPlay certificate?' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Delete certificate' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(await screen.findByText('Certificate deleted.')).toBeInTheDocument();
  });

  it('shows an invalid certificate refusal', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      ...BASE,
      'POST /api/app/security/fairplay/': {
        status: 400,
        body: { code: 'invalid_certificate', message: 'This is not an X.509 certificate.' },
      },
    });
    renderApp('/security?tab=ios');
    await screen.findByText('Provider required');
    await user.upload(
      screen.getByTestId('file-input'),
      new File(['nope'], 'bad.cer', { type: 'application/x-x509-ca-cert' }),
    );
    expect(await screen.findByText('This is not an X.509 certificate.')).toBeInTheDocument();
  });
});

describe('Security: DRM provider status', () => {
  it('shows the configured provider and FairPlay as available', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/security/fairplay/': {
        body: fairplay(CERT, {
          available: true,
          status: 'ready',
          message: 'FairPlay is on.',
          provider: {
            name: 'mock',
            label: 'Mock DRM (testing only)',
            configured: true,
            systems: ['widevine', 'playready', 'fairplay'],
            persistent_licenses: true,
          },
        }),
      },
    });
    renderApp('/security?tab=ios');

    expect(await screen.findByText('Available')).toBeInTheDocument();
    const provider = screen.getByLabelText('DRM provider');
    expect(provider).toHaveTextContent('Mock DRM (testing only)');
    expect(provider).toHaveTextContent('Configured');
    expect(provider).toHaveTextContent('Widevine, PlayReady, FairPlay');
  });

  it('labels a plan without FairPlay and a provider with missing settings', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/security/fairplay/': {
        body: fairplay(null, {
          status: 'plan_excluded',
          message: 'Your plan doesn’t include FairPlay.',
          provider: {
            name: 'ezdrm',
            label: 'EZDRM',
            configured: false,
            systems: [],
            persistent_licenses: false,
          },
        }),
      },
    });
    renderApp('/security?tab=ios');

    expect(await screen.findByText('Not in your plan')).toBeInTheDocument();
    expect(screen.getByLabelText('DRM provider')).toHaveTextContent(
      'Not configured (settings missing)',
    );
  });
});

describe('Security: advanced', () => {
  it('turns original downloads on only after confirming, and counts down', async () => {
    const user = userEvent.setup({ delay: null });
    const expires = new Date(Date.now() + 24 * 3600 * 1000 - 60_000).toISOString();
    const { calls } = mockServer({
      ...BASE,
      'POST /api/app/security/original-download/': (call) => ({
        body: securitySettings({
          original_download: (call.body as { enabled: boolean }).enabled
            ? { enabled: true, expires_at: expires, enabled_by: 'Ada Lovelace' }
            : { enabled: false, expires_at: null, enabled_by: null },
        }),
      }),
    });
    renderApp('/security?tab=advanced');

    await user.click(await screen.findByLabelText('Allow original-file downloads'));
    const confirm = await screen.findByRole('dialog', {
      name: 'Allow original-file downloads for 24 hours?',
    });
    expect(confirm).toHaveTextContent('Every owner and admin gets an email');
    expect(confirm).toHaveTextContent('switches itself off after 24 hours');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Turn on for 24 hours' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ enabled: true }),
    );
    expect(await screen.findByRole('timer')).toHaveTextContent(
      /turned on by Ada Lovelace.*Turns off automatically in 23 h 5\d min/,
    );
    expect(screen.getByLabelText('Allow original-file downloads')).toBeChecked();

    // Turning it off needs no confirmation.
    await user.click(screen.getByLabelText('Allow original-file downloads'));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ enabled: false }),
    );
  });
});
