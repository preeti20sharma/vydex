/**
 * Made-up numbers for an account with no playback yet, so the Overview shows what its charts
 * will look like. Always rendered with a "Sample" label. Deterministic, so screenshots and tests
 * are stable.
 */
import type { Overview } from './analytics';
import { utcDaysBefore, utcToday } from './format';

export function sampleOverview(today = utcToday()): Overview {
  const series = Array.from({ length: 30 }, (_, i) => {
    const wave = 1 + 0.25 * Math.sin(i / 2.2) + i / 60;
    const views = Math.round(380 * wave + ((i * 37) % 50));
    return {
      date: utcDaysBefore(today, 29 - i),
      views,
      watch_hours: Math.round(views * 0.15 * 10) / 10,
      bandwidth_bytes: Math.round(views * 42 * 1024 ** 2),
      blocked: (i * 7) % 5,
    };
  });
  const sum = (pick: (p: (typeof series)[number]) => number) =>
    series.reduce((total, p) => total + pick(p), 0);
  return {
    range: { start: series[0]!.date, end: today, clamped: false },
    empty: true,
    totals: {
      views: sum((p) => p.views),
      viewers: Math.round(sum((p) => p.views) / 3.4),
      watch_hours: Math.round(sum((p) => p.watch_hours)),
      bandwidth_bytes: sum((p) => p.bandwidth_bytes),
      storage_bytes: 18.4 * 1024 ** 3,
      blocked: sum((p) => p.blocked),
    },
    series,
  };
}
