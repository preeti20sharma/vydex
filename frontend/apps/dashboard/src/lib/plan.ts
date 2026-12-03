import type { Subscription } from './api';

/** Short plan name for badges: Trial, Growth, No plan. */
export function planLabel(sub: Subscription | null | undefined): string {
  if (!sub) return 'No plan';
  if (sub.is_trial) return 'Trial';
  return sub.plan_id.charAt(0).toUpperCase() + sub.plan_id.slice(1);
}
