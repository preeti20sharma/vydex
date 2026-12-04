import type { PlanHint } from '@/components/tools/BandwidthCalculator';
import { pricing, type CatalogId } from '@/lib/pricing';

/**
 * The plans of a catalog with the limit its plan recommender uses (monthly bandwidth for VOD,
 * concurrent viewers for live), as plain data for the calculators' "smallest plan that fits" hint.
 */
export function planHints(catalogId: CatalogId): PlanHint[] {
  const catalog = pricing.catalogs[catalogId];
  return catalog.plans.map((p) => ({
    id: p.id,
    name: p.name,
    limit: p.limits[catalog.recommend.limit] ?? null,
    custom: p.prices.yearly === null,
  }));
}
