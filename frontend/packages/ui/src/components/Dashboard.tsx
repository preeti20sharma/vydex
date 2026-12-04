'use client';

import TrendingDownRounded from '@mui/icons-material/TrendingDownRounded';
import TrendingUpRounded from '@mui/icons-material/TrendingUpRounded';
import LinearProgress from '@mui/material/LinearProgress';
import MuiStep from '@mui/material/Step';
import StepContent from '@mui/material/StepContent';
import StepLabel from '@mui/material/StepLabel';
import MuiStepper from '@mui/material/Stepper';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import { useId, type ReactNode } from 'react';

import { Card } from './Card';

// ----------------------------------------------------------------------------- Stepper

export interface StepItem {
  label: ReactNode;
  description?: ReactNode;
  /** Content shown under the active step in vertical mode. */
  content?: ReactNode;
  optional?: boolean;
}

export interface StepperProps {
  steps: StepItem[];
  activeStep: number;
  orientation?: 'horizontal' | 'vertical';
  /** Steps marked done regardless of order (getting-started checklist). */
  completed?: number[];
}

export function Stepper({
  steps,
  activeStep,
  orientation = 'horizontal',
  completed,
}: StepperProps) {
  return (
    <MuiStepper
      activeStep={activeStep}
      orientation={orientation}
      alternativeLabel={orientation === 'horizontal'}
    >
      {steps.map((s, i) => (
        <MuiStep key={i} completed={completed ? completed.includes(i) : undefined}>
          <StepLabel
            optional={
              s.description ? (
                <span className="text-xs text-text-muted">{s.description}</span>
              ) : undefined
            }
          >
            {s.label}
          </StepLabel>
          {orientation === 'vertical' && s.content ? <StepContent>{s.content}</StepContent> : null}
        </MuiStep>
      ))}
    </MuiStepper>
  );
}

// ----------------------------------------------------------------------------- KpiSparklineCard

export interface KpiSparklineCardProps {
  label: string;
  value: string;
  /** Percentage change versus the previous period, e.g. 12.5 or -3. */
  delta?: number;
  /** Whether a rise is good (views) or bad (piracy attempts). */
  higherIsBetter?: boolean;
  series: number[];
  /** "Sample" ribbon for empty accounts showing demo data. */
  sample?: boolean;
  footnote?: ReactNode;
}

export function KpiSparklineCard({
  label,
  value,
  delta,
  higherIsBetter = true,
  series,
  sample,
  footnote,
}: KpiSparklineCardProps) {
  const good =
    delta === undefined ? undefined : delta === 0 ? undefined : delta > 0 === higherIsBetter;
  const color =
    good === undefined ? 'var(--text-muted)' : good ? 'var(--success)' : 'var(--danger)';
  return (
    <Card padding="md" className="relative flex flex-col gap-2 overflow-hidden">
      {sample ? (
        <span className="absolute right-3 top-3 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
          Sample
        </span>
      ) : null}
      <span className="text-sm font-medium text-text-muted">{label}</span>
      <div className="flex items-end justify-between gap-3">
        <span className="font-heading text-h3 tabular-nums text-text">{value}</span>
        {delta !== undefined ? (
          <span
            className="inline-flex items-center gap-0.5 text-sm font-semibold"
            style={{ color }}
          >
            {delta >= 0 ? (
              <TrendingUpRounded fontSize="small" aria-hidden />
            ) : (
              <TrendingDownRounded fontSize="small" aria-hidden />
            )}
            {delta > 0 ? '+' : ''}
            {delta.toFixed(1)}%<span className="sr-only"> versus previous period</span>
          </span>
        ) : null}
      </div>
      <div aria-hidden className="h-12">
        <SparkLineChart data={series} height={48} curve="natural" area color="var(--primary)" />
      </div>
      {footnote ? <p className="text-xs text-text-muted">{footnote}</p> : null}
    </Card>
  );
}

// ----------------------------------------------------------------------------- UsageMeter

export type UsageLevel = 'ok' | 'warning' | 'exceeded';

/** 80% and above warns, 100% and above is exceeded (overage is never auto-charged). */
export function usageLevel(used: number, total: number): UsageLevel {
  if (total <= 0) return used > 0 ? 'exceeded' : 'ok';
  const ratio = used / total;
  if (ratio >= 1) return 'exceeded';
  if (ratio >= 0.8) return 'warning';
  return 'ok';
}

export interface UsageMeterProps {
  label: string;
  used: number;
  total: number;
  /** Formats a quantity, e.g. bytes to "4.2 GB". */
  format?: (n: number) => string;
  /** Text under the bar, e.g. "Valid until 12 Mar 2027". */
  caption?: ReactNode;
  compact?: boolean;
}

export function UsageMeter({
  label,
  used,
  total,
  format = (n) => n.toLocaleString(),
  caption,
  compact,
}: UsageMeterProps) {
  const id = useId();
  const level = usageLevel(used, total);
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : used > 0 ? 100 : 0;
  const color = level === 'exceeded' ? 'error' : level === 'warning' ? 'warning' : 'primary';
  const remaining = Math.max(0, total - used);

  return (
    <div className="flex flex-col gap-1.5" data-level={level}>
      <div className="flex items-baseline justify-between gap-2">
        <span
          id={`${id}-label`}
          className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-text`}
        >
          {label}
        </span>
        <span className={`${compact ? 'text-[11px]' : 'text-xs'} tabular-nums text-text-muted`}>
          {format(used)} of {format(total)}
        </span>
      </div>
      <LinearProgress
        variant="determinate"
        value={pct}
        color={color}
        aria-labelledby={`${id}-label`}
        aria-valuetext={`${format(used)} of ${format(total)} used`}
        // A neutral track, so an empty meter reads as empty rather than as a pale full bar.
        sx={{ backgroundColor: 'var(--border)', ...(compact ? { height: 6 } : {}) }}
      />
      <span className={`${compact ? 'text-[11px]' : 'text-xs'} text-text-muted`}>
        {level === 'exceeded' ? (
          <span className="font-semibold text-danger-strong">
            Limit reached. Top up to avoid interruptions.
          </span>
        ) : level === 'warning' ? (
          <span className="font-semibold text-warning-strong">{format(remaining)} left</span>
        ) : (
          `${format(remaining)} left`
        )}
        {caption ? <> · {caption}</> : null}
      </span>
    </div>
  );
}
