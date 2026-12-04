import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import { BentoTile, LogoMarquee, Reveal, StatTile } from '@vaultstream/ui';
import NextLink from 'next/link';

import { Icon } from '@/components/icons';
import { ButtonLink } from '@/components/links';
import { PlayerMock } from '@/components/mocks/PlayerMock';
import {
  CtaBand,
  FaqSection,
  PrimaryCtas,
  StandardsRow,
  TestimonialsSection,
} from '@/components/sections/Blocks';
import { InkBackdrop, SampleLabel, Section, SectionHeading } from '@/components/sections/Section';
import { faqCategories, testimonials } from '@/content';
import { JsonLd, ld } from '@/lib/seo';
import { home } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/');

export default function HomePage() {
  const faqs = home.faqCategories.flatMap(
    (id) => faqCategories.find((c) => c.id === id)?.items.slice(0, 2) ?? [],
  );

  return (
    <>
      <JsonLd data={[ld.organization(), ld.website()]} />

      {/* Hero */}
      <section className="relative overflow-hidden bg-ink text-white" aria-labelledby="home-title">
        <InkBackdrop />
        <div className="content-width relative flex flex-col items-center pb-16 pt-16 text-center md:pb-24 md:pt-24">
          <p className="mb-4 text-sm font-semibold uppercase tracking-[0.14em] text-[#5EEAD4]">
            {home.hero.eyebrow}
          </p>
          <h1 id="home-title" className="max-w-4xl font-heading text-display font-bold text-white">
            {home.hero.title}
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-300 md:text-xl">
            {home.hero.lede}
          </p>
          <div className="mt-9">
            <PrimaryCtas onInk center />
          </div>
          <div className="mt-14 w-full max-w-4xl">
            <PlayerMock />
          </div>
          <div className="mt-14">
            <StandardsRow onInk />
          </div>
        </div>
      </section>

      {/* Customer logos (placeholders) */}
      <section aria-label="Customers" className="border-b border-border py-10">
        <div className="content-width flex flex-col items-center gap-5">
          <p className="flex items-center gap-3 text-sm text-text-muted">
            Trusted by course creators, schools and media teams <SampleLabel />
          </p>
          <LogoMarquee logos={home.logos.map((n) => ({ name: n }))} label="Customer logos" />
        </div>
      </section>

      {/* Bento feature grid */}
      <Section labelledBy="bento-title">
        <SectionHeading
          id="bento-title"
          eyebrow="Platform"
          title={home.bento.title}
          lede={home.bento.lede}
        />
        <div className="grid auto-rows-[minmax(190px,auto)] grid-cols-1 gap-4 md:grid-cols-4">
          {home.bento.tiles.map((t, i) => (
            <BentoTile
              key={`${t.slug}-${i}`}
              size={t.size}
              surface={t.surface}
              icon={<Icon name={t.icon} />}
              title={t.title}
              description={t.body}
              href={`/features/${t.slug}/`}
            >
              {t.size === 'lg' ? <LicenceFlow /> : null}
            </BentoTile>
          ))}
          <NextLink
            href="/features/"
            className="hover-lift flex flex-col justify-between rounded-card border border-dashed border-primary/40 bg-primary-soft p-6 md:col-span-2"
          >
            <span className="font-heading text-h4 font-bold text-text">See every feature</span>
            <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
              Take the tour <ArrowForwardRounded fontSize="inherit" aria-hidden />
            </span>
          </NextLink>
        </div>
      </Section>

      {/* Metric band */}
      <section
        aria-labelledby="metrics-title"
        className="relative overflow-hidden bg-ink py-16 text-white"
      >
        <InkBackdrop />
        <div className="content-width relative">
          <div className="mb-10 flex flex-wrap items-center justify-center gap-3 text-center">
            <h2 id="metrics-title" className="font-heading text-h3 font-bold text-white">
              Protection at scale
            </h2>
            <SampleLabel onInk />
          </div>
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {home.metrics.map((m) => (
              <StatTile key={m.label} onInk align="center" {...m} />
            ))}
          </div>
        </div>
      </section>

      {/* Download challenge */}
      <Section labelledBy="challenge-title">
        <Reveal>
          <div className="grid items-center gap-10 rounded-[28px] border border-border bg-card p-8 shadow-card md:grid-cols-[1.2fr_1fr] md:p-12">
            <div>
              <p className="mb-3 inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.12em] text-primary">
                <Icon name="download-off" fontSize="small" /> Download challenge
              </p>
              <h2 id="challenge-title" className="font-heading text-h2 font-bold text-text">
                {home.challenge.title}
              </h2>
              <p className="mt-4 text-lg text-text-muted">{home.challenge.body}</p>
              <div className="mt-7">
                <ButtonLink href="/download-challenge/" size="lg">
                  Take the challenge
                </ButtonLink>
              </div>
            </div>
            <PlayerMock compact />
          </div>
        </Reveal>
      </Section>

      <TestimonialsSection ids={testimonials.slice(0, 6).map((t) => t.id)} />

      {/* Comparison score block */}
      <Section labelledBy="score-title">
        <div className="mb-10 flex flex-col items-center gap-3 text-center">
          <SectionHeading
            id="score-title"
            title={home.scorecard.title}
            lede={home.scorecard.lede}
            className="mb-0"
          />
          <SampleLabel />
        </div>
        {/* Scrolls sideways on phones, so it takes focus for the arrow keys. */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="score-title"
          className="overflow-x-auto rounded-card border border-border bg-card shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full min-w-[640px] text-left">
            <caption className="sr-only">Scores out of 10 by approach</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="p-4 text-sm font-medium text-text-muted">
                  Score out of 10
                </th>
                {home.scorecard.columns.map((c, i) => (
                  <th
                    key={c}
                    scope="col"
                    className={`p-4 text-sm font-semibold ${i === 0 ? 'bg-primary-soft text-primary' : 'text-text'}`}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {home.scorecard.rows.map((r) => (
                <tr key={r.label} className="border-b border-border last:border-0">
                  <th scope="row" className="p-4 text-sm font-medium text-text">
                    {r.label}
                  </th>
                  {r.scores.map((s, i) => (
                    <td key={i} className={`p-4 ${i === 0 ? 'bg-primary-soft' : ''}`}>
                      <div className="flex items-center gap-3">
                        <span className="w-8 text-sm font-semibold tabular-nums text-text">
                          {s}
                        </span>
                        <span
                          className="h-1.5 w-24 overflow-hidden rounded-full bg-border"
                          aria-hidden
                        >
                          <span
                            className={`block h-full rounded-full ${i === 0 ? 'bg-primary' : 'bg-text-muted/50'}`}
                            style={{ width: `${s * 10}%` }}
                          />
                        </span>
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-center text-sm">
          <NextLink href="/compare/" className="font-semibold text-primary hover:underline">
            Read the detailed comparisons
          </NextLink>
        </p>
      </Section>

      <FaqSection
        items={faqs}
        lede="Short answers to what teams ask before they move their videos."
      />
      <CtaBand />
    </>
  );
}

/** Decorative licence timeline for the DRM tile (the tile itself is the link). */
function LicenceFlow() {
  const steps = [
    { label: 'Session opened', detail: 'OTP checked · domain allowed', tone: 'bg-[#5EEAD4]' },
    { label: 'Licence issued', detail: 'Widevine L1 · expires in 5:00', tone: 'bg-[#5EEAD4]' },
    { label: 'Segments decrypted', detail: 'in the browser’s secure module', tone: 'bg-[#5EEAD4]' },
    { label: 'Copied URL replayed', detail: 'no licence · playback refused', tone: 'bg-[#FB7185]' },
  ];
  return (
    <ol aria-hidden className="mt-4 flex flex-col gap-3 border-l border-white/15 pl-5">
      {steps.map((s) => (
        <li key={s.label} className="relative">
          <span className={`absolute -left-[25px] top-1.5 size-2.5 rounded-full ${s.tone}`} />
          <p className="text-sm font-semibold text-white">{s.label}</p>
          <p className="font-mono text-xs text-slate-400">{s.detail}</p>
        </li>
      ))}
    </ol>
  );
}
