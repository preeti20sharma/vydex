'use client';

import type { ReactNode } from 'react';

import { Card } from './Card';

export interface BentoTileProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Visual (UI mock, illustration) shown under the text. */
  children?: ReactNode;
  /** Grid footprint on md+ screens: sm = 1x1, md = 2x1, lg = 2x2. */
  size?: 'sm' | 'md' | 'lg';
  /** `ink` uses the dark hero surface (good for the large DRM tile). */
  surface?: 'card' | 'ink';
  href?: string;
  footer?: ReactNode;
}

const SPAN = {
  sm: '',
  md: 'md:col-span-2',
  lg: 'md:col-span-2 md:row-span-2',
} as const;

/** Tile for bento feature grids. Place inside `grid grid-cols-1 md:grid-cols-4 auto-rows-[minmax(220px,auto)] gap-4`. */
export function BentoTile({
  title,
  description,
  icon,
  children,
  size = 'sm',
  surface = 'card',
  href,
  footer,
}: BentoTileProps) {
  const ink = surface === 'ink';
  const body = (
    <Card
      padding="lg"
      interactive={Boolean(href)}
      className={`flex h-full flex-col gap-4 ${ink ? 'border-white/10 bg-ink text-white' : ''}`}
    >
      {icon ? (
        <span
          aria-hidden
          className={`inline-flex size-10 items-center justify-center rounded-xl ${
            ink ? 'bg-white/10 text-primary-hover' : 'bg-primary-soft text-primary'
          }`}
        >
          {icon}
        </span>
      ) : null}
      <div>
        <h3 className={`font-heading text-h4 ${ink ? 'text-white' : 'text-text'}`}>{title}</h3>
        {description ? (
          <p
            className={`mt-2 text-sm leading-relaxed ${ink ? 'text-white/70' : 'text-text-muted'}`}
          >
            {description}
          </p>
        ) : null}
      </div>
      {children ? <div className="mt-auto min-h-0 flex-1">{children}</div> : null}
      {footer ? <div className="mt-auto pt-2">{footer}</div> : null}
    </Card>
  );

  return (
    <div className={SPAN[size]}>
      {href ? (
        <a href={href} className="block h-full rounded-[20px] no-underline">
          {body}
        </a>
      ) : (
        body
      )}
    </div>
  );
}
