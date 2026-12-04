import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  billingSummary,
  catalog,
  invoice,
  meWithUsage,
  paymentMethods,
  quote,
} from '../../test/billing';
import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';

afterEach(() => vi.unstubAllGlobals());

const BASE = {
  'GET /api/auth/browser/v1/auth/session': SESSION_OK,
  'GET /api/app/me/': { body: me({ trial: false }) },
  'GET /api/app/billing/summary/': { body: billingSummary() },
  'GET /api/app/billing/catalog/': { body: catalog() },
};

describe('Billing page', () => {
  it('shows the plan in force with its meter and overage estimate, and the plan table', async () => {
    const user = userEvent.setup();
    mockServer(BASE);
    renderApp('/billing');

    const current = await screen.findByRole(
      'region',
      { name: 'Current plans' },
      // The first test also pays for loading the lazy page module.
      { timeout: 10_000 },
    );
    expect(within(current).getByText('Growth')).toBeInTheDocument();
    expect(within(current).getByText(/410 GB of 500 GB/)).toBeInTheDocument();
    expect(
      within(current).getByText(/Overage estimate: \$0 so far, about \$3\.60/),
    ).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Video hosting plans' });
    expect(within(table).getByText('$348')).toBeInTheDocument();
    expect(
      within(table).getByRole('button', { name: 'Renew Growth (yearly)' }),
    ).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Contact sales' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^quarterly/i }));
    expect(within(table).getByText('$99')).toBeInTheDocument();
    expect(within(table).getByText('Price per quarter')).toBeInTheDocument();
  });

  it('places an order and shows how to pay the invoice by bank transfer', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      ...BASE,
      'POST /api/app/billing/quote/': { body: quote() },
      'POST /api/app/billing/orders/': {
        status: 201,
        body: {
          order: {
            id: 5,
            kind: 'plan',
            action: 'new',
            status: 'pending',
            catalog: 'vod',
            plan_id: 'starter',
            period: 'yearly',
            pack_id: '',
            created_at: '2026-12-04T10:00:00Z',
            fulfilled_at: null,
          },
          invoice: invoice(1),
          checkout: {
            status: 'awaiting_payment',
            instructions: ['Bank: Test Bank', 'Reference: INV-2026-00001'],
            redirect_url: '',
          },
        },
      },
    });
    renderApp('/billing');

    await user.click(await screen.findByRole('button', { name: 'Buy Starter (yearly)' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Starter plan, 12 months')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Place order' }));

    expect(await within(dialog).findByText(/is awaiting payment/)).toBeInTheDocument();
    expect(within(dialog).getByText('Reference: INV-2026-00001')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Print invoice' })).toHaveAttribute(
      'target',
      '_blank',
    );
    const order = calls.find((c) => c.method === 'POST' && c.path === '/api/app/billing/orders/');
    expect(order?.body).toEqual({
      type: 'plan',
      catalog: 'vod',
      plan_id: 'starter',
      period: 'yearly',
    });
  });

  it('shows empty invoice and payment lists', async () => {
    mockServer({
      ...BASE,
      'GET /api/app/billing/invoices/': { body: [] },
      'GET /api/app/billing/transactions/': { body: [] },
      'GET /api/app/billing/payment-methods/': { body: paymentMethods() },
    });
    renderApp('/billing?tab=history');
    expect(await screen.findByText('No invoices yet')).toBeInTheDocument();
    expect(await screen.findByText('No payments yet')).toBeInTheDocument();
    expect(
      await screen.findByText('Quote the invoice number as the reference.'),
    ).toBeInTheDocument();
  });

  it('lists invoices and opens one with its payment instructions', async () => {
    const user = userEvent.setup();
    const open = invoice(1);
    const paid = invoice(2, { status: 'paid', paid_at: '2026-11-09T10:00:00Z', instructions: [] });
    mockServer({
      ...BASE,
      'GET /api/app/billing/summary/': { body: billingSummary({ open_invoices: 1 }) },
      'GET /api/app/billing/invoices/': { body: [open, paid] },
      'GET /api/app/billing/invoices/1/': { body: open },
      'GET /api/app/billing/transactions/': {
        body: [
          {
            id: 3,
            kind: 'payment',
            status: 'succeeded',
            amount: 348,
            currency: 'USD',
            provider: 'manual',
            method: 'Bank transfer',
            reference: 'TX-1',
            invoice_id: 2,
            invoice_number: 'INV-2026-00002',
            description: 'Starter plan, 12 months',
            created_at: '2026-11-09T10:00:00Z',
          },
        ],
      },
      'GET /api/app/billing/payment-methods/': { body: paymentMethods() },
    });
    renderApp('/billing?tab=history');

    expect(await screen.findByText(/One invoice is awaiting payment/)).toBeInTheDocument();
    const invoices = await screen.findByRole('table', { name: 'Invoices' });
    expect(await within(invoices).findByText('INV-2026-00001')).toBeInTheDocument();
    expect(within(invoices).getByText('Awaiting payment')).toBeInTheDocument();
    expect(within(invoices).getByText('Paid')).toBeInTheDocument();
    expect(await screen.findByText(/TX-1/)).toBeInTheDocument();

    await user.click(within(invoices).getByRole('button', { name: 'View INV-2026-00001' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('How to pay')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel invoice' })).toBeInTheDocument();
  });

  it('tells members without billing access who can manage it', async () => {
    const { calls } = mockServer({
      ...BASE,
      'GET /api/app/me/': {
        body: me({ role: 'uploader', capabilities: ['view_content', 'upload'] }),
      },
    });
    renderApp('/billing');
    expect(await screen.findByText(/Ask an owner or a billing member/)).toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith('/api/app/billing/'))).toBe(false);
  });
});

describe('Usage in the shell', () => {
  it('shows this month’s bandwidth in the sidebar and usage warnings in the banner', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': {
        body: meWithUsage({
          bandwidth_bytes: 4.2 * 1024 ** 3,
          warnings: [
            {
              metric: 'bandwidth',
              threshold: 80,
              level: 'warning',
              message: 'You have used 80% of this month’s bandwidth.',
            },
          ],
        }),
      },
    });
    renderApp('/');
    expect(
      await screen.findByText('You have used 80% of this month’s bandwidth.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a top-up' })).toHaveAttribute('href', '/billing');
    const meter = screen.getByRole('progressbar', { name: 'VOD bandwidth' });
    expect(meter).toHaveAttribute('aria-valuetext', '4.2 GB of 5.0 GB used');
  });

  it('warns a week before a paid plan ends', async () => {
    const soon = meWithUsage();
    soon.active.subscription = { ...soon.active.subscription, days_left: 3 };
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: soon },
    });
    renderApp('/');
    expect(await screen.findByText(/Your plan ends in 3 days/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Renew' })).toBeInTheDocument());
  });
});
