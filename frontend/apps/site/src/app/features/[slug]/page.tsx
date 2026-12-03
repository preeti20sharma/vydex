import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { IconBadge } from '@/components/icons';
import { Mock } from '@/components/mocks/Mock';
import { CtaBand, FaqSection, FeatureGrid, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { features, findFeature, solutions } from '@/content';
import { JsonLd, ld } from '@/lib/seo';
import { metadataFor } from '@/lib/routes';

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => features.map((f) => ({ slug: f.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = findFeature((await params).slug);
  return f ? metadataFor(`/features/${f.slug}/`) : {};
}

export default async function FeaturePage({ params }: Props) {
  const f = findFeature((await params).slug);
  if (!f) notFound();
  const path = `/features/${f.slug}/`;
  const usedBy = solutions.filter((s) => s.features.includes(f.slug)).slice(0, 4);

  return (
    <>
      <JsonLd data={ld.software({ name: f.name, description: f.seo.description, path })} />
      <PageHero
        eyebrow={f.hero.eyebrow}
        title={f.hero.title}
        lede={f.hero.lede}
        crumbs={[
          { name: 'Features', path: '/features/' },
          { name: f.name, path },
        ]}
        media={<Mock name={f.mock} />}
      />

      <Section labelledBy="highlights">
        <SectionHeading id="highlights" eyebrow={f.name} title="What you get" />
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {f.highlights.map((h) => (
            <li key={h.title} className="rounded-card border border-border bg-card p-6 shadow-card">
              <IconBadge name={h.icon} />
              <h3 className="mt-4 font-heading text-h4 font-bold text-text">{h.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{h.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section tone="muted" labelledBy="how">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <SectionHeading
              id="how"
              eyebrow="How it works"
              title={`${f.name} in ${f.steps.length} steps`}
              align="start"
            />
            <ol className="flex flex-col gap-6">
              {f.steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span
                    aria-hidden
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-heading font-bold text-on-primary"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-heading text-lg font-bold text-text">{s.title}</h3>
                    <p className="mt-1 text-text-muted">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          {f.specs.length ? (
            <div className="self-start rounded-card border border-border bg-card p-6 shadow-card">
              <h3 className="mb-4 font-heading text-h4 font-bold text-text">Specifications</h3>
              <dl className="divide-y divide-border">
                {f.specs.map((s) => (
                  <div key={s.label} className="grid grid-cols-[1fr_1.4fr] gap-4 py-3 text-sm">
                    <dt className="text-text-muted">{s.label}</dt>
                    <dd className="m-0 font-medium text-text">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </Section>

      <Section labelledBy="related">
        <SectionHeading id="related" title="Works well with" />
        <FeatureGrid slugs={f.related} />
        {usedBy.length ? (
          <p className="mt-10 text-center text-sm text-text-muted">
            Popular with{' '}
            {usedBy.map((s, i) => (
              <span key={s.slug}>
                <a
                  href={`/solutions/${s.slug}/`}
                  className="font-semibold text-primary hover:underline"
                >
                  {s.name}
                </a>
                {i < usedBy.length - 2 ? ', ' : i === usedBy.length - 2 ? ' and ' : ''}
              </span>
            ))}{' '}
            teams.
          </p>
        ) : null}
      </Section>

      <FaqSection items={f.faqs} title={`${f.name}: common questions`} />
      <CtaBand />
    </>
  );
}
