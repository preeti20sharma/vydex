'use client';

import type { ReactNode } from 'react';

import { useCountUp, useInView } from '../hooks';

export interface StatTileProps {
  label: ReactNode;
  value: number;
  prefix?: string;
  suffix?: string;
  /** Decimal places shown while and after counting. */
  decimals?: number;
  /** Compact notation (1.2M) for large numbers. */
  compact?: boolean;
  /** Animate from 0 when scrolled into view. */
  countUp?: boolean;
  description?: ReactNode;
  align?: 'start' | 'center';
  /** Light text for dark (ink) bands. */
  onInk?: boolean;
}

export function formatStat(value: number, { decimals = 0, compact = false } = {}): string {
  return new Intl.NumberFormat('en-US', {
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? Math.max(decimals, 1) : decimals,
    minimumFractionDigits: compact ? 0 : decimals,
  }).format(value);
}

/** Big number with a label, counting up once it scrolls into view (instant with reduced motion). */
export function StatTile({
  label,
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  compact = false,
  countUp = true,
  description,
  align = 'start',
  onInk = false,
}: StatTileProps) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const animated = useCountUp(value, { start: inView, durationMs: countUp ? 1200 : 0 });
  const shown = countUp ? animated : value;
  const final = `${prefix}${formatStat(value, { decimals, compact })}${suffix}`;

  return (
    <div ref={ref} className={align === 'center' ? 'text-center' : ''}>
      <div className={`font-heading text-h1 tabular-nums ${onInk ? 'text-white' : 'text-text'}`}>
        {/* Screen readers get the final figure once, not every frame of the count-up. */}
        <span className="sr-only">{final}</span>
        <span aria-hidden>
          {prefix}
          {formatStat(shown, { decimals, compact })}
          {suffix}
        </span>
      </div>
      <div className={`mt-1 text-sm font-medium ${onInk ? 'text-white/70' : 'text-text-muted'}`}>
        {label}
      </div>
      {description ? (
        <p className={`mt-1 text-xs ${onInk ? 'text-white/60' : 'text-text-muted'}`}>
          {description}
        </p>
      ) : null}
    </div>
  );
}
