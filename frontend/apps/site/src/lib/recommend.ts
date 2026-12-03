/** Dependency-free so the pricing page's client code can use it without the plans schema. */
export interface RecommendCandidate {
  id: string;
  /** The plan's value for the recommendation limit; null when custom. */
  limit: number | null;
  /** True for "talk to sales" plans without a list price. */
  custom: boolean;
}

/**
 * The first (cheapest) priced plan whose limit covers `value`. Plans must be ordered from smallest
 * to largest. Falls back to the custom plan, then to the largest plan.
 */
export function pickPlan<T extends RecommendCandidate>(plans: T[], value: number): T {
  const fits = plans.find((p) => !p.custom && p.limit !== null && p.limit >= value);
  const fallback = plans.find((p) => p.custom) ?? plans[plans.length - 1];
  const chosen = fits ?? fallback;
  if (!chosen) throw new Error('pickPlan needs at least one plan');
  return chosen;
}
