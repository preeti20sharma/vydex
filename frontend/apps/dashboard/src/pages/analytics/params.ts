/** The Analytics page's state lives in the query string, so links and reloads keep it. */
import { useSearchParams } from 'react-router';

import type { AnalyticsFilters } from '../../lib/analytics';
import { utcDaysBefore, utcToday } from '../../lib/format';

export const TABS = [
  { value: 'bandwidth', label: 'Bandwidth and storage' },
  { value: 'videos', label: 'Video usage' },
  { value: 'views', label: 'Views' },
  { value: 'video', label: 'Per-video views' },
  { value: 'watch-time', label: 'Watch time' },
  { value: 'devices', label: 'Devices and browsers' },
  { value: 'blocked', label: 'Blocked playback' },
] as const;
export type AnalyticsTab = (typeof TABS)[number]['value'];

/** Preset periods in days; anything else is a custom range. */
export const PERIODS = [7, 30, 90, 365] as const;

/** The preset a start/end pair matches ("30" with no dates: the API's default). */
export function periodOf(filters: Pick<AnalyticsFilters, 'start' | 'end'>): string {
  if (!filters.start && !filters.end) return '30';
  const today = utcToday();
  if (filters.end && filters.end !== today) return 'custom';
  for (const days of PERIODS) {
    if (filters.start === utcDaysBefore(today, days - 1)) return String(days);
  }
  return 'custom';
}

export function rangeForPeriod(days: number): { start: string; end: string } {
  const end = utcToday();
  return { start: utcDaysBefore(end, days - 1), end };
}

const FILTER_KEYS = ['start', 'end', 'folder', 'video', 'user_id'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

export function useAnalyticsParams() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: AnalyticsTab = TABS.some((t) => t.value === requested)
    ? (requested as AnalyticsTab)
    : 'bandwidth';
  const folder = Number(params.get('folder'));
  const filters: AnalyticsFilters = {
    start: params.get('start') ?? undefined,
    end: params.get('end') ?? undefined,
    folder: Number.isInteger(folder) && folder > 0 ? folder : undefined,
    video: params.get('video') ?? undefined,
    user_id: params.get('user_id') ?? undefined,
  };

  const update = (changes: Partial<Record<FilterKey | 'tab', string | null | undefined>>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const active = FILTER_KEYS.filter((k) => k !== 'start' && k !== 'end' && params.get(k)).length;
  const clear = () => update({ folder: null, video: null, user_id: null, start: null, end: null });

  return { tab, filters, update, clear, active };
}
