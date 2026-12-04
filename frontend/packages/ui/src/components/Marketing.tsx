'use client';

import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import IconButton from '@mui/material/IconButton';
import { useRef, type CSSProperties, type ReactNode } from 'react';

import { useInView } from '../hooks';
import { Badge } from './Badge';
import { Card } from './Card';

// ----------------------------------------------------------------------------- Reveal

/** Fade-up (12 px, 300 ms) the first time the content scrolls into view. Static with reduced motion. */
export function Reveal({
  children,
  delayMs = 0,
  className = '',
}: {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.15 });
  return (
    <div
      ref={ref}
      data-visible={inView}
      className={`reveal ${className}`}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
    >
      {children}
    </div>
  );
}

// ----------------------------------------------------------------------------- LogoMarquee

export interface MarqueeLogo {
  name: string;
  /** Image URL; when absent the name renders as a wordmark placeholder. */
  src?: string;
}

/** Infinite logo strip. Pauses on hover/focus; a static wrapped row with reduced motion. */
export function LogoMarquee({
  logos,
  durationSec = 40,
  label = 'Customers',
}: {
  logos: MarqueeLogo[];
  durationSec?: number;
  label?: string;
}) {
  const item = (logo: MarqueeLogo, i: number, hidden: boolean) => (
    <li
      key={`${logo.name}-${i}`}
      aria-hidden={hidden || undefined}
      className="flex h-12 shrink-0 items-center px-8"
    >
      {logo.src ? (
        <img
          src={logo.src}
          alt={hidden ? '' : logo.name}
          className="h-8 w-auto opacity-70 grayscale"
          loading="lazy"
        />
      ) : (
        <span className="font-heading text-lg font-bold tracking-tight text-text-muted">
          {logo.name}
        </span>
      )}
    </li>
  );
  return (
    <section
      aria-label={label}
      className="group relative w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]"
    >
      <ul
        className="animate-marquee flex w-max group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] motion-reduce:w-full motion-reduce:flex-wrap motion-reduce:justify-center"
        style={{ '--marquee-duration': `${durationSec}s` } as CSSProperties}
      >
        {logos.map((l, i) => item(l, i, false))}
        {logos.map((l, i) => item(l, i + logos.length, true))}
      </ul>
    </section>
  );
}

// ----------------------------------------------------------------------------- TestimonialRail

export interface Testimonial {
  quote: string;
  name: string;
  role: string;
  company: string;
  avatarSrc?: string;
}

/** Horizontal, scroll-snapping rail of quote cards with previous/next buttons. */
export function TestimonialRail({
  items,
  label = 'What customers say',
}: {
  items: Testimonial[];
  label?: string;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduced ? 'auto' : 'smooth' });
  };
  return (
    <section aria-label={label}>
      {/* Focusable so keyboard users can scroll the rail with the arrow keys. */}
      <ul
        ref={rail}
        tabIndex={0}
        aria-label={label}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto rounded-card pb-4 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring"
      >
        {items.map((t) => (
          <li key={`${t.name}-${t.company}`} className="w-[85%] shrink-0 snap-start sm:w-[420px]">
            <Card className="flex h-full flex-col justify-between gap-6">
              <blockquote className="m-0 text-base leading-relaxed text-text">
                “{t.quote}”
              </blockquote>
              <figcaption className="flex items-center gap-3">
                {t.avatarSrc ? (
                  <img src={t.avatarSrc} alt="" className="size-10 rounded-full object-cover" />
                ) : (
                  <span
                    aria-hidden
                    className="inline-flex size-10 items-center justify-center rounded-full bg-primary-soft font-semibold text-primary"
                  >
                    {t.name.slice(0, 1)}
                  </span>
                )}
                <span>
                  <span className="block text-sm font-semibold text-text">{t.name}</span>
                  <span className="block text-xs text-text-muted">
                    {t.role}, {t.company}
                  </span>
                </span>
              </figcaption>
            </Card>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <IconButton
          aria-label="Previous testimonials"
          onClick={() => scroll(-1)}
          className="border border-border"
        >
          <ArrowBackRounded />
        </IconButton>
        <IconButton
          aria-label="Next testimonials"
          onClick={() => scroll(1)}
          className="border border-border"
        >
          <ArrowForwardRounded />
        </IconButton>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------- PricingCard

export interface PricingCardProps {
  name: string;
  /** Pre-formatted price, e.g. "$399". `null` renders "Custom". */
  price: string | null;
  period?: string;
  description?: ReactNode;
  features: ReactNode[];
  cta: ReactNode;
  highlighted?: boolean;
  highlightLabel?: string;
  footnote?: ReactNode;
}

export function PricingCard({
  name,
  price,
  period = '/year',
  description,
  features,
  cta,
  highlighted,
  highlightLabel = 'Most popular',
  footnote,
}: PricingCardProps) {
  return (
    <Card
      padding="lg"
      className={`relative flex h-full flex-col gap-5 ${highlighted ? 'border-2 border-primary' : ''}`}
      aria-label={`${name} plan`}
      // The highlight badge sits on the top border.
      sx={{ overflow: 'visible' }}
    >
      {highlighted ? (
        <Badge
          tone="accent"
          appearance="solid"
          label={highlightLabel}
          sx={{ position: 'absolute', top: -11, left: 24 }}
        />
      ) : null}
      <div>
        <h3 className="font-heading text-h4 text-text">{name}</h3>
        {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
      </div>
      <p className="m-0 flex items-baseline gap-1">
        <span className="font-heading text-h2 text-text tabular-nums">{price ?? 'Custom'}</span>
        {price ? <span className="text-sm text-text-muted">{period}</span> : null}
      </p>
      <div>{cta}</div>
      <ul className="flex flex-col gap-2.5">
        {features.map((f, i) => (
          <li key={i} className="flex gap-2 text-sm text-text">
            <CheckRounded fontSize="small" className="mt-0.5 shrink-0 text-primary" aria-hidden />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      {footnote ? <p className="mt-auto text-xs text-text-muted">{footnote}</p> : null}
    </Card>
  );
}
