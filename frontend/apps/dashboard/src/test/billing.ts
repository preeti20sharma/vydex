/** Billing and support fixtures for component tests, typed against the API schema. */
import type { Schemas } from '@vaultstream/api-client';

import { me } from './server';

const GB = 1024 ** 3;

const VOD_LIMITS = [
  { key: 'bandwidthGB', label: 'Bandwidth per month', unit: 'GB', tooltip: '' },
  { key: 'storageGB', label: 'Storage', unit: 'GB', tooltip: '' },
  { key: 'seats', label: 'Team seats', unit: 'seats', tooltip: '' },
];

export function catalog(): Schemas['Catalog'] {
  return {
    currency: 'USD',
    periods: [
      { id: 'quarterly', label: 'Quarterly', months: 3 },
      { id: 'yearly', label: 'Yearly', months: 12 },
    ],
    provider: { name: 'manual', label: 'Bank transfer', instant: false },
    usage_policy: {
      warn_at: [80, 100],
      bandwidth_grace_percent: 20,
      summary: 'We warn at 80% and 100%.',
    },
    vod: {
      title: 'Video hosting plans',
      limits: VOD_LIMITS,
      plans: [
        {
          id: 'starter',
          name: 'Starter',
          tagline: 'For a first course',
          highlighted: false,
          prices: { quarterly: 99, yearly: 348 },
          limits: { bandwidthGB: 100, storageGB: 50, seats: 2 },
          overage: { bandwidthGB: 0.08, storageGB: 0.05 },
          current: false,
        },
        {
          id: 'growth',
          name: 'Growth',
          tagline: 'For a growing academy',
          highlighted: true,
          prices: { quarterly: 249, yearly: 888 },
          limits: { bandwidthGB: 400, storageGB: 200, seats: 5 },
          overage: { bandwidthGB: 0.06, storageGB: 0.04 },
          current: true,
        },
        {
          id: 'enterprise',
          name: 'Enterprise',
          tagline: 'Custom volumes',
          highlighted: false,
          prices: { quarterly: null, yearly: null },
          limits: { bandwidthGB: null, storageGB: null, seats: null },
          overage: {},
          current: false,
        },
      ],
      lite: {
        id: 'lite',
        name: 'Lite',
        tagline: 'Try a small catalogue',
        price: 29,
        days: 60,
        limits: { bandwidthGB: 20, storageGB: 10, seats: 1 },
        note: 'Does not renew',
        available: false,
      },
    },
    live: {
      title: 'Live streaming plans',
      limits: [{ key: 'liveHours', label: 'Live hours per month', unit: 'hours', tooltip: '' }],
      plans: [
        {
          id: 'live-growth',
          name: 'Live Growth',
          tagline: 'Weekly classes',
          highlighted: false,
          prices: { quarterly: 199, yearly: 699 },
          limits: { liveHours: 100, seats: 5 },
          overage: {},
          current: false,
        },
      ],
      lite: null,
    },
    topups: {
      summary: 'Bandwidth packs add to this month; storage packs last until your plan ends.',
      packs: [
        {
          id: 'bandwidth-100',
          kind: 'bandwidth',
          gb: 100,
          price: 12,
          description: '100 GB more this month',
          available: true,
          reason: '',
        },
      ],
    },
  };
}

export function billingSummary(
  overrides: Partial<Schemas['BillingSummary']> = {},
): Schemas['BillingSummary'] {
  return {
    currency: 'USD',
    subscriptions: [
      {
        id: 11,
        kind: 'vod',
        plan_id: 'growth',
        plan_name: 'Growth',
        status: 'active',
        is_trial: false,
        is_current: true,
        starts_at: '2026-11-09T00:00:00Z',
        expires_at: '2027-11-09T00:00:00Z',
        days_left: 340,
        billing_period: 'yearly',
        seats: 5,
        meters: [
          {
            key: 'bandwidth',
            label: 'VOD bandwidth',
            unit: 'bytes',
            used: 410 * GB,
            limit: 500 * GB,
            included: 400 * GB,
            topup: 100 * GB,
            percent: 82,
            level: 'warning',
            projected: 560 * GB,
            period_start: '2026-11-09',
            period_end: '2026-12-09',
          },
        ],
        overage: {
          currency: 'USD',
          amount: 0,
          projected_amount: 3.6,
          note: 'Overage is never charged automatically.',
          lines: [
            {
              key: 'bandwidth',
              label: 'Bandwidth',
              over: 0,
              projected_over: 60,
              rate: 0.06,
              amount: 0,
              projected_amount: 3.6,
            },
          ],
        },
        topups: [],
      },
    ],
    warnings: [],
    seats: { used: 3, limit: 5 },
    open_invoices: 0,
    ...overrides,
  };
}

export function quote(): Schemas['Quote'] {
  return {
    kind: 'plan',
    action: 'new',
    catalog: 'vod',
    plan_id: 'starter',
    plan_name: 'Starter',
    period: 'yearly',
    pack_id: '',
    currency: 'USD',
    summary: 'Starter, yearly. Starts when the invoice is paid.',
    lines: [
      {
        kind: 'plan',
        description: 'Starter plan, 12 months',
        quantity: 1,
        unit_price: 348,
        amount: 348,
      },
    ],
    subtotal: 348,
    tax_label: 'Tax',
    tax: 0,
    total: 348,
  };
}

export function invoice(
  id: number,
  overrides: Partial<Schemas['InvoiceDetail']> = {},
): Schemas['InvoiceDetail'] {
  return {
    id,
    number: `INV-2026-0000${id}`,
    status: 'open',
    currency: 'USD',
    subtotal: 348,
    tax: 0,
    total: 348,
    description: 'Starter plan, 12 months',
    action: 'new',
    issued_at: '2026-12-04T10:00:00Z',
    due_at: '2026-12-18T10:00:00Z',
    paid_at: null,
    voided_at: null,
    provider: 'manual',
    print_url: `/api/app/billing/invoices/${id}/print/`,
    tax_label: 'Tax',
    tax_rate: 0,
    bill_to_name: 'Ada’s account',
    bill_to_email: 'ada@example.com',
    notes: '',
    lines: [
      {
        id: 1,
        kind: 'plan',
        description: 'Starter plan, 12 months',
        quantity: 1,
        unit_price: 348,
        amount: 348,
      },
    ],
    payments: [],
    order: null,
    instructions: ['Bank: Test Bank', 'Reference: INV-2026-00001'],
    ...overrides,
  };
}

export function paymentMethods(): Schemas['PaymentMethods'] {
  return {
    provider: { name: 'manual', label: 'Bank transfer', instant: false },
    methods: [
      {
        kind: 'bank_transfer',
        label: 'Bank transfer',
        details: [{ label: 'Bank', value: 'Test Bank' }],
        instructions: 'Quote the invoice number as the reference.',
        is_default: true,
      },
    ],
    note: 'We never store card details.',
  };
}

/** `me()` with this month's metered usage and banner warnings. */
export function meWithUsage(usage: Partial<Schemas['Usage']> = {}, overrides = {}) {
  const base = me({ trial: false, ...overrides });
  return {
    ...base,
    active: {
      ...base.active,
      usage: {
        storage_bytes: 0,
        videos: 0,
        bandwidth_bytes: 0,
        bandwidth_limit_bytes: 5 * GB,
        storage_limit_bytes: 10 * GB,
        period_end: '2026-12-31',
        warnings: [],
        ...usage,
      },
    },
  };
}

// ----------------------------------------------------------------------------- support

export function supportInfo(): Schemas['SupportInfo'] {
  return {
    support_email: 'support@example.com',
    demo_calendar_url: '',
    contact_url: 'https://example.com/contact/',
    categories: [
      { value: 'playback', label: 'Playback' },
      { value: 'upload', label: 'Uploads' },
      { value: 'live', label: 'Live streaming' },
      { value: 'billing', label: 'Billing' },
      { value: 'api', label: 'API and SDKs' },
      { value: 'account', label: 'Account' },
      { value: 'other', label: 'Something else' },
    ],
    priorities: [
      { value: 'low', label: 'Low' },
      { value: 'normal', label: 'Normal' },
      { value: 'high', label: 'High' },
      { value: 'urgent', label: 'Urgent' },
    ],
  };
}

export function ticket(
  id: number,
  overrides: Partial<Schemas['TicketDetail']> = {},
): Schemas['TicketDetail'] {
  return {
    id,
    subject: 'Videos buffer in the evening',
    category: 'playback',
    priority: 'normal',
    status: 'answered',
    requester: 'Ada Lovelace',
    video_id: '',
    page_url: '',
    replies: 1,
    created_at: '2026-12-01T10:00:00Z',
    last_activity_at: '2026-12-02T10:00:00Z',
    messages: [
      {
        id: 1,
        author: 'Ada Lovelace',
        is_staff: false,
        body: 'Students say videos buffer after 8 pm.',
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 2,
        author: 'Support',
        is_staff: true,
        body: 'Which country are they in?',
        created_at: '2026-12-02T10:00:00Z',
      },
    ],
    ...overrides,
  };
}
