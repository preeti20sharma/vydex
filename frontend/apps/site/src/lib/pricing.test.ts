import { describe, expect, it } from 'vitest';

import {
  CATALOG_IDS,
  comparisonSections,
  formatLimit,
  formatMoney,
  limitLine,
  planHighlights,
  planPrice,
  pricing,
  pricingSchema,
  recommendPlan,
  yearlySavingPercent,
} from './pricing';

const vod = pricing.catalogs.vod;
const plan = (id: string) => vod.plans.find((p) => p.id === id)!;

describe('plans.json', () => {
  it('defines the VOD plans in order, with a short-term Lite plan', () => {
    expect(vod.plans.map((p) => p.name)).toEqual([
      'Starter',
      'Growth',
      'Scale',
      'Pro',
      'Premium',
      'Enterprise',
    ]);
    expect(vod.lite?.name).toBe('Lite');
  });

  it('lists every catalog plan from smallest to largest', () => {
    for (const id of CATALOG_IDS) {
      const c = pricing.catalogs[id];
      const values = c.plans.map((p) => p.limits[c.recommend.limit] ?? Infinity);
      expect([...values].sort((a, b) => a - b)).toEqual(values);
    }
  });

  it('rejects a plan that is missing a feature row', () => {
    const broken = structuredClone(pricing);
    delete (broken.catalogs.vod.plans[0]!.features as Record<string, unknown>).drm;
    const result = pricingSchema.safeParse(broken);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('vod.starter: missing feature drm');
  });
});

describe('prices', () => {
  it('computes per-period and per-month prices', () => {
    expect(planPrice(plan('growth'), 'yearly')).toEqual({
      amount: 588,
      perMonth: 49,
      per: '/year',
    });
    expect(planPrice(plan('growth'), 'quarterly')).toEqual({
      amount: 177,
      perMonth: 59,
      per: '/quarter',
    });
    expect(planPrice(plan('enterprise'), 'yearly').amount).toBeNull();
  });

  it('shows yearly savings over quarterly billing', () => {
    expect(yearlySavingPercent(plan('growth'))).toBe(17); // 588 vs 4 x 177 = 708
    expect(yearlySavingPercent(plan('enterprise'))).toBe(0);
  });

  it('formats money and limits', () => {
    expect(formatMoney(1428)).toBe('$1,428');
    expect(formatMoney(0.07)).toBe('$0.07');
    expect(formatLimit(300, 'GB')).toBe('300 GB');
    expect(formatLimit(2000, 'GB')).toBe('2 TB');
    expect(formatLimit(1500, 'GB')).toBe('1.5 TB');
    expect(formatLimit(null, 'GB')).toBe('Custom');
    expect(formatLimit(40, 'hours')).toBe('40 h');
  });
});

describe('recommendPlan', () => {
  it('picks the smallest plan that covers the expected bandwidth', () => {
    expect(recommendPlan(vod, 20).id).toBe('starter');
    expect(recommendPlan(vod, 100).id).toBe('starter');
    expect(recommendPlan(vod, 101).id).toBe('growth');
    expect(recommendPlan(vod, 6000).id).toBe('premium');
  });

  it('recommends the custom plan beyond the largest listed plan', () => {
    expect(recommendPlan(vod, 6001).id).toBe('enterprise');
    expect(recommendPlan(pricing.catalogs.live, 10_000).id).toBe('live-enterprise');
  });
});

describe('comparison table', () => {
  it('has usage, every feature section and overage, with a tooltip on every row', () => {
    const sections = comparisonSections(vod);
    expect(sections.map((s) => s.title)).toEqual([
      'Usage',
      ...vod.featureSections.map((s) => s.title),
      'Overage (top-up packs)',
    ]);
    for (const row of sections.flatMap((s) => s.rows)) {
      expect(row.tooltip, row.label).toBeTruthy();
      expect(Object.keys(row.values)).toEqual(vod.plans.map((p) => p.id));
    }
  });

  it('shows seat counts and overage prices', () => {
    const rows = comparisonSections(vod).flatMap((s) => s.rows);
    expect(rows.find((r) => r.key === 'limit-seats')?.values).toMatchObject({
      starter: '2',
      enterprise: 'Custom',
    });
    expect(rows.find((r) => r.key === 'overage-bandwidthGB')?.values.growth).toBe('$0.07 per GB');
  });
});

describe('planHighlights', () => {
  it('starts with the limits and says what a plan adds over the previous one', () => {
    const items = planHighlights(vod, plan('growth'), 10);
    expect(items.slice(0, 3)).toEqual([
      '300 GB bandwidth per month',
      '300 GB storage',
      '5 team seats',
    ]);
    expect(items).toContain('Everything in Starter');
    expect(items).toContain('Piracy tracker');
    expect(items).not.toContain('Multi-DRM encryption');
  });

  it('words hour-based limits naturally', () => {
    const live = pricing.catalogs.live;
    expect(planHighlights(live, live.plans[0]!)[0]).toBe('40 hours of streaming per month');
  });
});

describe('limitLine', () => {
  const seats = { key: 'seats', label: 'Team seats', unit: 'seats' };
  it('uses the singular for one seat', () => {
    expect(limitLine(seats, 1)).toBe('1 team seat');
    expect(limitLine(seats, 5)).toBe('5 team seats');
    expect(limitLine(seats, null)).toBe('Custom team seats');
  });
});
