/** Labels, form state and validation for the Piracy tracker. */
import type { Tone } from '@vaultstream/ui';

import type {
  BlockedEntity,
  PiracySettings,
  PiracySettingsInput,
  Priority,
} from '../../lib/analytics';
import { ApiError } from '../../lib/api';

export const PRIORITY: Record<Priority, { label: string; tone: Tone }> = {
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'primary' },
  none: { label: 'None', tone: 'neutral' },
};

export const SOURCE_LABEL: Record<NonNullable<BlockedEntity['source']>, string> = {
  manual: 'By a team member',
  auto: 'Auto-block',
  watch_rule: 'Watch-time rule',
};

/** Block lengths offered in the block dialog; null blocks until someone unblocks. */
export const DURATIONS: { value: string; label: string; hours: number | null }[] = [
  { value: '1', label: '1 hour', hours: 1 },
  { value: '24', label: '24 hours', hours: 24 },
  { value: '168', label: '7 days', hours: 168 },
  { value: '720', label: '30 days', hours: 720 },
  { value: 'forever', label: 'Until unblocked', hours: null },
];

/** "ip:203.0.113.7" -> "203.0.113.7"; userIds as they are. */
export function viewerLabel(viewer: string): string {
  return viewer.startsWith('ip:') ? viewer.slice(3) : viewer;
}

// ----------------------------------------------------------------------------- settings form

export const NUMBER_FIELDS = {
  low_threshold: { label: 'Low from', min: 1, max: 100_000 },
  medium_threshold: { label: 'Medium from', min: 1, max: 100_000 },
  high_threshold: { label: 'High from', min: 1, max: 100_000 },
  sharing_sessions: { label: 'Concurrent sessions per userId', min: 1, max: 100 },
  sharing_ips: { label: 'IP addresses per userId in 24 h', min: 1, max: 1000 },
  sharing_countries: { label: 'Countries per userId in 24 h', min: 1, max: 250 },
  license_failures: { label: 'Refused key requests per session', min: 1, max: 1000 },
  auto_block_hours: { label: 'Block for (hours)', min: 0, max: 24 * 365 },
} as const;
export type NumberField = keyof typeof NUMBER_FIELDS;

export interface SettingsForm {
  numbers: Record<NumberField, string>;
  weights: Record<string, string>;
  auto_block: boolean;
  auto_block_priority: 'medium' | 'high';
  auto_block_ip: boolean;
  /** Empty: no limit. */
  concurrent_limit: string;
}

/** Field name -> message; weights are `weight.<rule>`. */
export type SettingsErrors = Record<string, string>;

export function toForm(s: PiracySettings): SettingsForm {
  const numbers = Object.fromEntries(
    (Object.keys(NUMBER_FIELDS) as NumberField[]).map((k) => [k, String(s[k] ?? '')]),
  ) as Record<NumberField, string>;
  return {
    numbers,
    weights: Object.fromEntries(s.rules.map((r) => [r.code, String(r.weight)])),
    auto_block: !!s.auto_block,
    auto_block_priority: s.auto_block_priority ?? 'high',
    auto_block_ip: !!s.auto_block_ip,
    concurrent_limit: s.concurrent_limit == null ? '' : String(s.concurrent_limit),
  };
}

function wholeNumber(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  return Number(t);
}

/** Which threshold to blame when they are out of order (also used for `invalid_thresholds`). */
export function thresholdField(numbers: Record<NumberField, string>): NumberField {
  const low = Number(numbers.low_threshold);
  const medium = Number(numbers.medium_threshold);
  const high = Number(numbers.high_threshold);
  if (!(low > 0)) return 'low_threshold';
  if (medium < low) return 'medium_threshold';
  if (high < medium) return 'high_threshold';
  return 'medium_threshold';
}

export const THRESHOLD_MESSAGE = 'Thresholds go up: Low ≤ Medium ≤ High, all above zero.';

export function validateSettings(form: SettingsForm): SettingsErrors {
  const errors: SettingsErrors = {};
  for (const [key, field] of Object.entries(NUMBER_FIELDS) as [
    NumberField,
    (typeof NUMBER_FIELDS)[NumberField],
  ][]) {
    if (key === 'auto_block_hours' && !form.auto_block) continue;
    const n = wholeNumber(form.numbers[key]);
    if (n === null || n < field.min || n > field.max)
      errors[key] = `Enter a whole number from ${field.min} to ${field.max.toLocaleString()}.`;
  }
  if (!errors.low_threshold && !errors.medium_threshold && !errors.high_threshold) {
    const low = Number(form.numbers.low_threshold);
    const medium = Number(form.numbers.medium_threshold);
    const high = Number(form.numbers.high_threshold);
    if (!(low <= medium && medium <= high)) {
      errors[thresholdField(form.numbers)] = THRESHOLD_MESSAGE;
    }
  }
  for (const [code, text] of Object.entries(form.weights)) {
    const n = wholeNumber(text);
    if (n === null || n > 1000) errors[`weight.${code}`] = 'From 0 to 1,000.';
  }
  if (form.concurrent_limit.trim()) {
    const n = wholeNumber(form.concurrent_limit);
    if (n === null || n < 1 || n > 100)
      errors.concurrent_limit = 'Enter 1 to 100, or leave it empty for no limit.';
  }
  return errors;
}

export function toInput(form: SettingsForm): PiracySettingsInput {
  const n = (k: NumberField) => Number(form.numbers[k]);
  return {
    low_threshold: n('low_threshold'),
    medium_threshold: n('medium_threshold'),
    high_threshold: n('high_threshold'),
    weights: Object.fromEntries(Object.entries(form.weights).map(([k, v]) => [k, Number(v)])),
    sharing_sessions: n('sharing_sessions'),
    sharing_ips: n('sharing_ips'),
    sharing_countries: n('sharing_countries'),
    license_failures: n('license_failures'),
    auto_block: form.auto_block,
    auto_block_priority: form.auto_block_priority,
    auto_block_ip: form.auto_block_ip,
    ...(form.auto_block ? { auto_block_hours: n('auto_block_hours') } : {}),
    concurrent_limit: form.concurrent_limit.trim() ? Number(form.concurrent_limit) : null,
  };
}

/** Server refusals -> field errors (plus a message for anything that has no field). */
export function serverErrors(
  error: unknown,
  form: SettingsForm,
): { fields: SettingsErrors; general: string | null } {
  if (!(error instanceof ApiError)) return { fields: {}, general: null };
  if (error.code === 'invalid_thresholds')
    return { fields: { [thresholdField(form.numbers)]: error.message }, general: null };
  const fields: SettingsErrors = {};
  for (const [key, message] of Object.entries(error.fieldErrors())) {
    if (key === 'weights') fields.weights = message;
    else fields[key] = message;
  }
  const mapped = Object.keys(fields).some((k) => k !== 'weights');
  return { fields, general: mapped ? null : error.message };
}
