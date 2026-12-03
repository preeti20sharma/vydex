/**
 * Plan engine. Prices, quotas and features live in the repository-root `plans.json` (the backend's
 * billing module reads the same file). It is parsed here at build time, so pricing pages are
 * rendered with real numbers in the HTML: there is no client-side loading state.
 */
import type { ComparisonSection } from '@vaultstream/ui';
import { z } from 'zod';

import plansJson from '../../../../../plans.json';

import { pickPlan } from './recommend';

export const PERIODS = ['quarterly', 'yearly'] as const;
export type Period = (typeof PERIODS)[number];

const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/);
const money = z.number().nonnegative();
const featureValue = z.union([z.boolean(), z.string().min(1)]);
const rowDef = z.object({
  key,
  label: z.string().min(1),
  unit: z.string().min(1),
  tooltip: z.string().min(1),
});

const planSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  tagline: z.string().min(1),
  highlighted: z.boolean().optional(),
  /** `null` prices mean "custom" (talk to sales). */
  prices: z.object({ quarterly: money.nullable(), yearly: money.nullable() }),
  limits: z.record(key, z.number().nonnegative().nullable()),
  overage: z.record(key, money.nullable()),
  features: z.record(key, featureValue),
});

const liteSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  price: money,
  days: z.number().int().positive(),
  limits: z.record(key, z.number().nonnegative()),
  note: z.string(),
});

const catalogSchema = z.object({
  path: z.string().regex(/^\/.*\/$/),
  navLabel: z.string(),
  title: z.string(),
  subtitle: z.string(),
  recommend: z.object({
    limit: key,
    label: z.string(),
    min: z.number().positive(),
    max: z.number().positive(),
    step: z.number().positive(),
    help: z.string(),
  }),
  limits: z.array(rowDef).min(1),
  overage: z.array(rowDef),
  featureSections: z.array(
    z.object({ title: z.string(), rows: z.array(rowDef.omit({ unit: true })).min(1) }),
  ),
  plans: z.array(planSchema).min(2),
  lite: liteSchema.nullable(),
});

export const pricingSchema = z
  .object({
    currency: z.string().length(3),
    periods: z.object({
      quarterly: z.object({ label: z.string(), months: z.literal(3), hint: z.string().optional() }),
      yearly: z.object({ label: z.string(), months: z.literal(12), hint: z.string().optional() }),
    }),
    trial: z.object({
      days: z.number().int().positive(),
      cardRequired: z.boolean(),
      summary: z.string(),
      limits: z.record(key, z.number()),
      /** Features the trial leaves out (the backend reads this too). */
      excludes: z.array(z.string()).default([]),
    }),
    catalogs: z.object({ vod: catalogSchema, live: catalogSchema, streaming: catalogSchema }),
  })
  .superRefine((data, ctx) => {
    // Every plan must define every limit, overage and feature row its catalog shows.
    for (const [catalogId, catalog] of Object.entries(data.catalogs)) {
      const featureKeys = catalog.featureSections.flatMap((s) => s.rows.map((r) => r.key));
      for (const plan of catalog.plans) {
        const where = `${catalogId}.${plan.id}`;
        for (const l of catalog.limits)
          if (!(l.key in plan.limits))
            ctx.addIssue({ code: 'custom', message: `${where}: missing limit ${l.key}` });
        for (const o of catalog.overage)
          if (!(o.key in plan.overage))
            ctx.addIssue({ code: 'custom', message: `${where}: missing overage ${o.key}` });
        for (const f of featureKeys)
          if (!(f in plan.features))
            ctx.addIssue({ code: 'custom', message: `${where}: missing feature ${f}` });
      }
      if (!catalog.limits.some((l) => l.key === catalog.recommend.limit))
        ctx.addIssue({ code: 'custom', message: `${catalogId}: recommend.limit is not a limit` });
    }
  });

export type Pricing = z.infer<typeof pricingSchema>;
export type CatalogId = keyof Pricing['catalogs'];
export type Catalog = Pricing['catalogs'][CatalogId];
export type Plan = Catalog['plans'][number];
export type LitePlan = NonNullable<Catalog['lite']>;

export const pricing: Pricing = pricingSchema.parse(plansJson);
export const CATALOG_IDS = Object.keys(pricing.catalogs) as CatalogId[];

// ----------------------------------------------------------------------------- formatting

export function formatMoney(amount: number, currency = pricing.currency): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** Human value for a limit: GB above 1,000 become TB; `null` is "Custom". */
export function formatLimit(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined) return 'Custom';
  if (unit === 'GB')
    return value >= 1000 ? `${number.format(value / 1000)} TB` : `${number.format(value)} GB`;
  if (unit === 'hours') return `${number.format(value)} h`;
  return number.format(value);
}

// ----------------------------------------------------------------------------- prices

export interface PlanPrice {
  /** Price for the whole period, or null when custom. */
  amount: number | null;
  /** Effective monthly price, rounded to cents. */
  perMonth: number | null;
  /** Suffix such as "/year". */
  per: string;
}

export function planPrice(plan: Plan, period: Period): PlanPrice {
  const amount = plan.prices[period];
  const months = pricing.periods[period].months;
  return {
    amount,
    perMonth: amount === null ? null : Math.round((amount / months) * 100) / 100,
    per: period === 'yearly' ? '/year' : '/quarter',
  };
}

/** Whole-percent saving of yearly billing over four quarters; 0 when not comparable. */
export function yearlySavingPercent(plan: Plan): number {
  const { quarterly, yearly } = plan.prices;
  if (!quarterly || yearly === null) return 0;
  return Math.max(0, Math.round((1 - yearly / (quarterly * 4)) * 100));
}

export function maxYearlySaving(catalog: Catalog): number {
  return Math.max(0, ...catalog.plans.map(yearlySavingPercent));
}

// ----------------------------------------------------------------------------- recommendation

/**
 * The cheapest priced plan whose limit covers `value` (plans are listed from smallest to largest).
 * Falls back to the custom-priced plan when no listed plan is big enough.
 */
export function recommendPlan(catalog: Catalog, value: number): Plan {
  const limitKey = catalog.recommend.limit;
  return pickPlan(
    catalog.plans.map((p) => ({
      ...p,
      limit: p.limits[limitKey] ?? null,
      custom: p.prices.yearly === null,
    })),
    value,
  );
}

// ----------------------------------------------------------------------------- comparison table

/** Sections for the full comparison table: usage limits, every feature row, then overage prices. */
export function comparisonSections(catalog: Catalog): ComparisonSection[] {
  const usage: ComparisonSection = {
    title: 'Usage',
    rows: catalog.limits.map((l) => ({
      key: `limit-${l.key}`,
      label: l.label,
      tooltip: l.tooltip,
      values: Object.fromEntries(
        catalog.plans.map((p) => [p.id, formatLimit(p.limits[l.key], l.unit)]),
      ),
    })),
  };
  const features: ComparisonSection[] = catalog.featureSections.map((s) => ({
    title: s.title,
    rows: s.rows.map((r) => ({
      key: `feature-${r.key}`,
      label: r.label,
      tooltip: r.tooltip,
      values: Object.fromEntries(catalog.plans.map((p) => [p.id, p.features[r.key] ?? false])),
    })),
  }));
  const overage: ComparisonSection = {
    title: 'Overage (top-up packs)',
    rows: catalog.overage.map((o) => ({
      key: `overage-${o.key}`,
      label: o.label,
      tooltip: o.tooltip,
      values: Object.fromEntries(
        catalog.plans.map((p) => {
          const v = p.overage[o.key];
          return [p.id, v === null || v === undefined ? 'Custom' : `${formatMoney(v)} ${o.unit}`];
        }),
      ),
    })),
  };
  return [usage, ...features, ...(overage.rows.length ? [overage] : [])];
}

/** Short bullet list for a plan card: its limits, then what it adds over the previous plan. */
export function planHighlights(catalog: Catalog, plan: Plan, max = 6): string[] {
  const limits = catalog.limits.map((l) => limitLine(l, plan.limits[l.key]));
  const index = catalog.plans.indexOf(plan);
  const previous = index > 0 ? catalog.plans[index - 1] : undefined;
  const rows = catalog.featureSections.flatMap((s) => s.rows);
  const added = rows
    .filter((r) => {
      const v = plan.features[r.key];
      if (!v) return false;
      return previous ? previous.features[r.key] !== v : true;
    })
    .map((r) =>
      typeof plan.features[r.key] === 'string' ? `${r.label}: ${plan.features[r.key]}` : r.label,
    );
  const lead = previous ? [`Everything in ${previous.name}`] : [];
  return [...limits, ...lead, ...added].slice(0, max);
}

/** One limit as a bullet, e.g. "300 GB bandwidth per month", "1 team seat", "Custom storage". */
export function limitLine(
  l: { key: string; label: string; unit: string },
  v: number | null | undefined,
): string {
  if (v === null || v === undefined) return `Custom ${l.label.toLowerCase()}`;
  const amount = l.unit === 'hours' ? number.format(v) : formatLimit(v, l.unit);
  return `${amount} ${shortLabel(l, v)}`;
}

function shortLabel(l: { key: string; label: string; unit: string }, v: number): string {
  if (l.unit === 'GB') return l.label.toLowerCase().replace('maximum ', '');
  if (l.unit === 'seats') return v === 1 ? 'team seat' : 'team seats';
  if (l.unit === 'hours') return `hours of ${l.label.toLowerCase().replace(' hours', '')}`;
  return l.label.toLowerCase();
}
