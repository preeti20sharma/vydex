'use client';

import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded';
import InboxRounded from '@mui/icons-material/InboxRounded';
import MuiSkeleton, { type SkeletonProps } from '@mui/material/Skeleton';
import type { ReactNode } from 'react';

import { Button } from './Button';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Primary action, e.g. an Upload button. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  compact?: boolean;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  secondaryAction,
  compact,
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${compact ? 'px-4 py-8' : 'px-6 py-16'}`}
    >
      <span
        aria-hidden
        className="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary"
      >
        {icon ?? <InboxRounded />}
      </span>
      <h3 className="font-heading text-lg font-bold text-text">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-text-muted">{description}</p> : null}
      {action || secondaryAction ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  description?: ReactNode;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Something went wrong',
  description = 'We could not load this. Check your connection and try again.',
  onRetry,
}: ErrorStateProps) {
  return (
    <div role="alert">
      <EmptyState
        compact
        icon={<ErrorOutlineRounded className="text-danger-strong" />}
        title={title}
        description={description}
        action={
          onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

export function Skeleton(props: SkeletonProps) {
  return <MuiSkeleton {...props} />;
}

export function SkeletonText({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <MuiSkeleton key={i} variant="text" width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </div>
  );
}

export function SkeletonCard({ height = 180 }: { height?: number }) {
  return (
    <div aria-hidden className="rounded-[20px] border border-border bg-card p-4">
      <MuiSkeleton variant="rounded" height={height} sx={{ borderRadius: 3 }} />
      <MuiSkeleton variant="text" width="70%" sx={{ mt: 1.5 }} />
      <MuiSkeleton variant="text" width="40%" />
    </div>
  );
}
