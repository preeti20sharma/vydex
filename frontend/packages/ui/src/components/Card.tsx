'use client';

import MuiCard, { type CardProps as MuiCardProps } from '@mui/material/Card';
import type { ReactNode } from 'react';

export interface CardProps extends MuiCardProps {
  /** Lifts 2 px and deepens the shadow on hover (links, selectable tiles). */
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PADDING = { none: '', sm: 'p-4', md: 'p-6', lg: 'p-8' } as const;

export function Card({ interactive, padding = 'md', className, ...rest }: CardProps) {
  return (
    <MuiCard
      className={[PADDING[padding], interactive ? 'hover-lift cursor-pointer' : '', className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

export function CardHeader({ title, description, action }: CardHeaderProps) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h3 className="font-heading text-h4 text-text">{title}</h3>
        {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
