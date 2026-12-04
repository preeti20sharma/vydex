/**
 * Number, time and date formatting for the analytics, piracy and security pages. Bytes use the
 * same `formatBytes` as the usage card; clock durations use the library's `formatDuration`.
 */
export { formatBytes } from '@vaultstream/ui';
export { formatDateTime, formatNumber } from '../pages/developers/helpers';
export { formatDate, formatDuration } from './videos';

/** Watch time for people: "45 s", "12 min", "3 h 05 min", "1,204 h". */
export function formatWatchTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h >= 100) return `${new Intl.NumberFormat().format(h)} h`;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

/** Hours with one decimal under 100: "4.2", "1,902". */
export function formatHours(hours: number): string {
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: hours < 100 ? 1 : 0,
  }).format(hours);
}

/** A 0 to 1 ratio as a percentage: "42%", "3.5%". */
export function formatPercent(ratio: number): string {
  const pct = ratio * 100;
  return `${pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%`;
}

/** "4 Dec" for a UTC day (YYYY-MM-DD), in the viewer's locale. */
export function shortDate(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

/** "4 Dec 2026" for a UTC day (YYYY-MM-DD). */
export function longDate(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Today's UTC date as YYYY-MM-DD; analytics days are UTC. */
export function utcToday(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The UTC day `days` before `day`. */
export function utcDaysBefore(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Country name for an ISO 3166-1 alpha-2 code, falling back to the code. */
export function countryName(code: string): string {
  if (!code || code.length !== 2) return code || 'Unknown';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
