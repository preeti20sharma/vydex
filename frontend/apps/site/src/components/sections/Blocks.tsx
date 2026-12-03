import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import { Accordion, Badge, Card, TestimonialRail } from '@vaultstream/ui';
import NextLink from 'next/link';
import type { ReactNode } from 'react';

import { getFeature, getTestimonial } from '@/content';
import type { FaqItem } from '@/content/schema';
import { pricing } from '@/lib/pricing';
import { JsonLd, ld } from '@/lib/seo';

import { IconBadge } from '../icons';
import { BookDemoButton } from '../layout/BookDemo';
import { ButtonLink } from '../links';
import { site } from '@/content/site';

import { InkBackdrop, SampleLabel, Section, SectionHeading } from './Section';

export const TRIAL_MICROCOPY = `${pricing.trial.days}-day free trial, no card required`;

/** Primary and secondary calls to action used across the site. */
export function PrimaryCtas({
  onInk = false,
  center = false,
}: {
  onInk?: boolean;
  center?: boolean;
}) {
  return (
    <div className={`flex flex-col gap-3 ${center ? 'items-center' : 'items-start'}`}>
      <div className={`flex flex-wrap gap-3 ${center ? 'justify-center' : ''}`}>
        <ButtonLink href={site.signupUrl} size="lg">
          Start free trial
        </ButtonLink>
        <BookDemoButton
          size="lg"
          variant="outline"
          sx={onInk ? { color: '#fff', borderColor: 'rgba(255,255,255,0.35)' } : undefined}
        />
      </div>
      <p className={`text-sm ${onInk ? 'text-slate-400' : 'text-text-muted'}`}>{TRIAL_MICROCOPY}</p>
    </div>
  );
}

export interface Crumb {
  name: string;
  path: string;
}

/** Visible breadcrumb trail plus BreadcrumbList structured data. The last item is the current page. */
export function Breadcrumbs({ items, onInk = false }: { items: Crumb[]; onInk?: boolean }) {
  const all = [{ name: 'Home', path: '/' }, ...items];
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-6">
        <ol
          className={`flex flex-wrap items-center gap-1.5 text-sm ${onInk ? 'text-slate-400' : 'text-text-muted'}`}
        >
          {all.map((c, i) => {
            const last = i === all.length - 1;
            return (
              <li key={c.path} className="flex items-center gap-1.5">
                {last ? (
                  <span aria-current="page" className={onInk ? 'text-slate-200' : 'text-text'}>
                    {c.name}
                  </span>
                ) : (
                  <>
                    <NextLink href={c.path} className="hover:underline">
                      {c.name}
                    </NextLink>
                    <span aria-hidden>/</span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <JsonLd data={ld.breadcrumbs(all)} />
    </>
  );
}

/** Dark hero for inner pages with optional media on the right. */
export function PageHero({
  eyebrow,
  title,
  lede,
  crumbs,
  media,
  badge,
  actions = <PrimaryCtas onInk />,
}: {
  eyebrow: string;
  title: string;
  lede: string;
  crumbs?: Crumb[];
  media?: ReactNode;
  badge?: string;
  actions?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden bg-ink text-white" aria-labelledby="page-title">
      <InkBackdrop />
      <div
        className={`content-width relative grid items-center gap-12 py-16 md:py-24 ${media ? 'lg:grid-cols-[1.05fr_1fr]' : ''}`}
      >
        <div className={media ? '' : 'mx-auto max-w-3xl text-center'}>
          {crumbs ? <Breadcrumbs items={crumbs} onInk /> : null}
          <p className="mb-4 text-sm font-semibold uppercase tracking-[0.12em] text-[#5EEAD4]">
            {eyebrow}
          </p>
          <h1 id="page-title" className="font-heading text-h1 font-bold text-white">
            {title}
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-slate-300">{lede}</p>
          {badge ? (
            <p className="mt-5">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200">
                <span aria-hidden className="size-1.5 rounded-full bg-accent" />
                {badge}
              </span>
            </p>
          ) : null}
          {actions ? (
            <div className={`mt-8 ${media ? '' : 'flex justify-center'}`}>{actions}</div>
          ) : null}
        </div>
        {media ? <div className="min-w-0">{media}</div> : null}
      </div>
    </section>
  );
}

/** Light hero for reference pages (FAQ, glossary, legal). */
export function SimpleHero({
  eyebrow,
  title,
  lede,
  crumbs,
  children,
}: {
  eyebrow?: string;
  title: string;
  lede?: string;
  crumbs?: Crumb[];
  children?: ReactNode;
}) {
  return (
    <section className="border-b border-border bg-[radial-gradient(ellipse_at_top,var(--primary-soft),transparent_70%)]">
      <div className="content-width py-14 md:py-20">
        {crumbs ? <Breadcrumbs items={crumbs} /> : null}
        <div className="max-w-3xl">
          {eyebrow ? (
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.12em] text-primary">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="font-heading text-h1 font-bold text-text">{title}</h1>
          {lede ? <p className="mt-4 text-lg leading-relaxed text-text-muted">{lede}</p> : null}
        </div>
        {children ? <div className="mt-8">{children}</div> : null}
      </div>
    </section>
  );
}

/** Closing call-to-action band on an ink card. */
export function CtaBand({
  title = 'Protect your next upload in minutes',
  lede = 'Upload a video, paste the embed code and see DRM, watermarking and piracy tracking working on your own site.',
}: {
  title?: string;
  lede?: string;
}) {
  return (
    <Section label="Get started">
      <div className="relative overflow-hidden rounded-[28px] bg-ink px-6 py-14 text-center text-white sm:px-12">
        <InkBackdrop />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="font-heading text-h2 font-bold text-white">{title}</h2>
          <p className="mt-4 text-lg text-slate-300">{lede}</p>
          <div className="mt-8 flex justify-center">
            <PrimaryCtas onInk center />
          </div>
        </div>
      </div>
    </Section>
  );
}

/** FAQ accordion plus FAQPage structured data. */
export function FaqSection({
  items,
  title = 'Frequently asked questions',
  lede,
  id = 'faq',
}: {
  items: FaqItem[];
  title?: string;
  lede?: string;
  id?: string;
}) {
  return (
    <Section labelledBy={`${id}-title`}>
      <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
        <div>
          <SectionHeading
            id={`${id}-title`}
            title={title}
            lede={lede}
            align="start"
            className="mb-6"
          />
          <NextLink
            href="/faq/"
            className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
          >
            Browse all questions <ArrowForwardRounded fontSize="inherit" aria-hidden />
          </NextLink>
        </div>
        <Accordion
          items={items.map((item, i) => ({ id: `${id}-${i}`, title: item.q, content: item.a }))}
        />
      </div>
      <JsonLd data={ld.faq(items)} />
    </Section>
  );
}

/** Testimonial rail; carries a "Sample content" label while testimonials are placeholders. */
export function TestimonialsSection({
  ids,
  title = 'Teams that stopped worrying about leaks',
}: {
  ids: string[];
  title?: string;
}) {
  const items = ids.map(getTestimonial);
  return (
    <Section labelledBy="testimonials-title" tone="muted">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <h2 id="testimonials-title" className="font-heading text-h2 font-bold text-text">
          {title}
        </h2>
        <SampleLabel />
      </div>
      <TestimonialRail items={items} />
    </Section>
  );
}

/** Grid of feature cards linking to their pages. */
export function FeatureGrid({ slugs, columns = 3 }: { slugs: string[]; columns?: 2 | 3 }) {
  return (
    <ul className={`grid gap-5 sm:grid-cols-2 ${columns === 3 ? 'lg:grid-cols-3' : ''}`}>
      {slugs.map((slug) => {
        const f = getFeature(slug);
        return (
          <li key={slug}>
            <Card interactive padding="lg" className="relative h-full">
              <IconBadge name={f.icon} />
              <h3 className="mt-4 font-heading text-h4 font-bold text-text">
                <NextLink
                  href={`/features/${f.slug}/`}
                  className="after:absolute after:inset-0 after:content-['']"
                >
                  {f.name}
                </NextLink>
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{f.summary}</p>
              <span
                aria-hidden
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary"
              >
                Learn more <ArrowForwardRounded fontSize="inherit" />
              </span>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

/** Row of technology standards the product works with (not endorsements or awards). */
export function StandardsRow({ onInk = false }: { onInk?: boolean }) {
  const items = ['Widevine', 'FairPlay', 'PlayReady', 'HLS', 'MPEG-DASH', 'AES-128', 'RTMP', 'SRT'];
  return (
    <div className="flex flex-col items-center gap-3">
      <p
        className={`text-xs font-medium uppercase tracking-[0.14em] ${onInk ? 'text-slate-400' : 'text-text-muted'}`}
      >
        Built on the standards your viewers' devices already support
      </p>
      <ul className="flex flex-wrap justify-center gap-2">
        {items.map((name) => (
          <li key={name}>
            <Badge
              tone="neutral"
              appearance="outline"
              label={name}
              sx={onInk ? { color: '#CBD5E1', borderColor: 'rgba(255,255,255,0.18)' } : undefined}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
