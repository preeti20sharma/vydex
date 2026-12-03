import type { ReactNode } from 'react';

export function PageHeader({
  title,
  lede,
  action,
}: {
  title: string;
  lede?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-heading text-h2 text-text">{title}</h1>
        {lede ? <p className="mt-1 text-sm text-text-muted">{lede}</p> : null}
      </div>
      {action}
    </div>
  );
}
