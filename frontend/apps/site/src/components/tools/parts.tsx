'use client';

import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import LinearProgress from '@mui/material/LinearProgress';
import type { ReactNode } from 'react';

/** White panel that holds a tool's controls or results. */
export function Panel({
  title,
  description,
  action,
  children,
  className = '',
  titleId,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  titleId?: string;
}) {
  return (
    <div
      className={`rounded-card border border-border bg-card p-5 shadow-card sm:p-6 ${className}`}
    >
      {title ? (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={titleId} className="font-heading text-h4 font-bold text-text">
              {title}
            </h3>
            {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** One computed number with its label. */
export function ResultTile({
  label,
  value,
  detail,
  emphasis = false,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        emphasis ? 'border-primary bg-primary-soft' : 'border-border bg-bg'
      }`}
    >
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd className="mt-1 font-heading text-h3 font-bold tabular-nums text-text">{value}</dd>
      {detail ? <dd className="mt-1 text-xs text-text-muted">{detail}</dd> : null}
    </div>
  );
}

type NoticeTone = 'info' | 'success' | 'warning' | 'danger';

const NOTICE: Record<NoticeTone, { icon: ReactNode; className: string }> = {
  info: {
    icon: <InfoOutlined fontSize="small" />,
    className: 'border-border bg-bg text-text',
  },
  success: {
    icon: <CheckCircleRounded fontSize="small" className="text-success-strong" />,
    className: 'border-success/40 bg-success/10 text-text',
  },
  warning: {
    icon: <WarningAmberRounded fontSize="small" className="text-warning-strong" />,
    className: 'border-warning/50 bg-warning/10 text-text',
  },
  danger: {
    icon: <ErrorOutlineRounded fontSize="small" className="text-danger-strong" />,
    className: 'border-danger/40 bg-danger/10 text-text',
  },
};

/** Inline message. Errors are announced (`role="alert"`), the rest are plain text. */
export function Notice({
  tone = 'info',
  title,
  children,
  className = '',
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const n = NOTICE[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : undefined}
      className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${n.className} ${className}`}
    >
      <span aria-hidden className="mt-0.5 shrink-0">
        {n.icon}
      </span>
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? 'mt-0.5 text-text-muted' : ''}>{children}</div> : null}
      </div>
    </div>
  );
}

/**
 * Labelled progress bar. `value` is 0–1, or null for an indeterminate bar. The label is announced
 * politely so screen-reader users hear stage changes, not every percent.
 */
export function Progress({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null;
  detail?: ReactNode;
}) {
  const pct = value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-text" aria-live="polite">
          {label}
        </span>
        {pct !== null ? <span className="tabular-nums text-text-muted">{pct}%</span> : null}
      </div>
      <LinearProgress
        variant={pct === null ? 'indeterminate' : 'determinate'}
        value={pct ?? undefined}
        aria-label={label}
        sx={{ height: 8, borderRadius: 999 }}
      />
      {detail ? <p className="mt-2 text-xs text-text-muted">{detail}</p> : null}
    </div>
  );
}

/** Link that saves a file (an object URL), styled like a secondary button. */
export function DownloadLink({
  href,
  fileName,
  children,
}: {
  href: string;
  fileName: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      download={fileName}
      className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-button bg-primary-soft px-[18px] py-2 text-sm font-semibold text-primary transition-[filter] hover:brightness-95"
    >
      <DownloadRounded fontSize="small" aria-hidden />
      <span className="truncate">{children}</span>
    </a>
  );
}

/** Starts a download of in-memory data. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** True when the browser has the WebCodecs encoders and decoders the media tools need. */
export function hasWebCodecs(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.VideoEncoder === 'function' &&
    typeof window.VideoDecoder === 'function'
  );
}
