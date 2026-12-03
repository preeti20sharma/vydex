'use client';

import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import type { ReactNode } from 'react';

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
  /** Small trailing note, e.g. "Save 20%". */
  hint?: ReactNode;
}

export interface SegmentedControlProps<V extends string> {
  options: SegmentOption<V>[];
  value: V;
  onChange: (value: V) => void;
  'aria-label': string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

/** Pill-shaped single choice (billing period, grid/list view, presets). Never deselects. */
export function SegmentedControl<V extends string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth,
  ...aria
}: SegmentedControlProps<V>) {
  return (
    <ToggleButtonGroup
      exclusive
      value={value}
      onChange={(_e, next: V | null) => {
        if (next !== null) onChange(next);
      }}
      aria-label={aria['aria-label']}
      fullWidth={fullWidth}
      size={size === 'sm' ? 'small' : 'medium'}
      sx={{
        p: '4px',
        gap: '4px',
        borderRadius: 999,
        border: '1px solid var(--border)',
        backgroundColor: 'var(--card)',
        '& .MuiToggleButtonGroup-grouped': {
          border: 0,
          borderRadius: '999px !important',
          px: size === 'sm' ? 1.5 : 2.25,
          py: size === 'sm' ? 0.5 : 0.75,
          color: 'var(--text-muted)',
          '&.Mui-selected, &.Mui-selected:hover': {
            backgroundColor: 'var(--primary)',
            color: 'var(--on-primary)',
          },
        },
      }}
    >
      {options.map((o) => (
        <ToggleButton key={o.value} value={o.value}>
          <span className="inline-flex items-center gap-2">
            {o.label}
            {o.hint ? (
              <span className="rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold leading-none text-on-accent">
                {o.hint}
              </span>
            ) : null}
          </span>
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
