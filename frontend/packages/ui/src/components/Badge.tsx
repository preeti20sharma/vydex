'use client';

import Chip, { type ChipProps } from '@mui/material/Chip';

export type Tone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger';

const TONE_VAR: Record<Tone, string> = {
  neutral: 'var(--text-muted)',
  primary: 'var(--primary)',
  accent: 'var(--accent)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
};

/**
 * Text on the soft and outline badges: the status fills are too light for 4.5:1 text on their own
 * tint in light mode, so the label uses the strong shade (and the darker primary for `primary`).
 */
const TONE_TEXT: Record<Tone, string> = {
  neutral: 'var(--text-muted)',
  primary: 'var(--primary-hover)',
  accent: 'var(--warning-strong)',
  success: 'var(--success-strong)',
  warning: 'var(--warning-strong)',
  danger: 'var(--danger-strong)',
};

export interface BadgeProps extends Omit<ChipProps, 'color' | 'variant' | 'size'> {
  tone?: Tone;
  /** `soft` = tinted background (default), `solid` = filled, `outline` = border only. */
  appearance?: 'soft' | 'solid' | 'outline';
  /** Small leading dot, e.g. for live / processing states. */
  dot?: boolean;
}

/**
 * Compact status label: plan badges, priority (Low / Medium / High), video status pills.
 * Colour is never the only signal: the label text always carries the meaning.
 */
export function Badge({
  tone = 'neutral',
  appearance = 'soft',
  dot,
  label,
  sx,
  ...rest
}: BadgeProps) {
  const c = TONE_VAR[tone];
  const text = TONE_TEXT[tone];
  const styles =
    appearance === 'solid'
      ? {
          backgroundColor: c,
          color:
            tone === 'primary'
              ? 'var(--on-primary)'
              : tone === 'danger'
                ? '#fff'
                : 'var(--on-accent)',
        }
      : appearance === 'outline'
        ? { backgroundColor: 'transparent', color: text, border: `1px solid ${c}` }
        : { backgroundColor: `color-mix(in srgb, ${c} 14%, transparent)`, color: text };

  return (
    <Chip
      size="small"
      label={
        dot ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-1.5 rounded-full"
              style={{ backgroundColor: 'currentColor' }}
            />
            {label}
          </span>
        ) : (
          label
        )
      }
      sx={[{ fontWeight: 600, ...styles }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
      {...rest}
    />
  );
}
