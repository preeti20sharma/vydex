import type { ReactNode } from 'react';

import { site } from '@/content/site';

type Tone = 'default' | 'muted' | 'ink';

const toneClass: Record<Tone, string> = {
  default: '',
  muted: 'bg-card/60 border-y border-border',
  ink: 'bg-ink text-white',
};

/** Page section: vertical rhythm (96 px desktop, 64 px mobile) and the 1200 px content width. */
export function Section({
  id,
  tone = 'default',
  className = '',
  innerClassName = '',
  labelledBy,
  label,
  children,
}: {
  id?: string;
  tone?: Tone;
  className?: string;
  innerClassName?: string;
  labelledBy?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : label}
      className={`section-pad ${toneClass[tone]} ${className}`}
    >
      <div className={`content-width ${innerClassName}`}>{children}</div>
    </section>
  );
}

/** Eyebrow, heading and lede above a section's content. */
export function SectionHeading({
  id,
  eyebrow,
  title,
  lede,
  align = 'center',
  onInk = false,
  as: Heading = 'h2',
  className = '',
}: {
  id?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  align?: 'center' | 'start';
  onInk?: boolean;
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
}) {
  const centered = align === 'center';
  return (
    <div
      className={`${centered ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl'} mb-12 ${className}`}
    >
      {eyebrow ? (
        <p
          className={`mb-3 text-sm font-semibold uppercase tracking-[0.12em] ${
            onInk ? 'text-[#5EEAD4]' : 'text-primary'
          }`}
        >
          {eyebrow}
        </p>
      ) : null}
      <Heading
        id={id}
        className={`font-heading font-bold ${Heading === 'h1' ? 'text-h1' : 'text-h2'} ${
          onInk ? 'text-white' : 'text-text'
        }`}
      >
        {title}
      </Heading>
      {lede ? (
        <p
          className={`mt-4 text-lg leading-relaxed ${onInk ? 'text-slate-300' : 'text-text-muted'}`}
        >
          {lede}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Marks testimonials, stories and headline numbers as placeholders while `site.sampleContent` is on,
 * so nobody mistakes them for real customer evidence.
 */
export function SampleLabel({
  onInk = false,
  className = '',
}: {
  onInk?: boolean;
  className?: string;
}) {
  if (!site.sampleContent) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        onInk ? 'border-white/25 text-slate-300' : 'border-border text-text-muted'
      } ${className}`}
      title="Placeholder content shown until real customer evidence is approved"
    >
      Sample content
    </span>
  );
}

/** Subtle grid and glow behind dark hero surfaces. Pure CSS, decorative. */
export function InkBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.07)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
      <div className="absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(20,184,166,0.28),transparent)]" />
      <div className="absolute -bottom-48 right-[-10%] h-[420px] w-[620px] rounded-full bg-[radial-gradient(closest-side,rgba(245,158,11,0.12),transparent)]" />
    </div>
  );
}
