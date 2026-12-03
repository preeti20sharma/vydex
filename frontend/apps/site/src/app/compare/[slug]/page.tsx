import { ComparisonTable } from '@vaultstream/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { comparisons, findComparison } from '@/content';
import { site } from '@/content/site';
import { metadataFor } from '@/lib/routes';

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => comparisons.map((c) => ({ slug: c.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = findComparison((await params).slug);
  return c ? metadataFor(`/compare/${c.slug}/`) : {};
}

export default async function ComparisonPage({ params }: Props) {
  const c = findComparison((await params).slug);
  if (!c) notFound();
  const path = `/compare/${c.slug}/`;

  return (
    <>
      <PageHero
        eyebrow={c.hero.eyebrow}
        title={c.hero.title}
        lede={c.hero.lede}
        crumbs={[
          { name: 'Compare', path: '/compare/' },
          { name: `vs ${c.alternative}`, path },
        ]}
      />
      <Section label="Comparison">
        <ComparisonTable
          caption={`${site.name} compared with ${c.alternative}`}
          columns={[
            { key: 'us', label: site.name, highlighted: true },
            { key: 'them', label: c.alternative },
          ]}
          sections={c.sections.map((s) => ({
            title: s.title,
            rows: s.rows.map((r, i) => ({
              key: `${s.title}-${i}`,
              label: r.label,
              tooltip: r.tooltip,
              values: { us: r.us, them: r.them },
            })),
          }))}
        />
      </Section>
      <Section tone="muted" labelledBy="fit">
        <SectionHeading
          id="fit"
          title={`When ${c.alternative.toLowerCase()} may suit you better`}
          lede="We would rather you pick the right tool than the wrong plan."
        />
        <ul className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
          {c.whenAlternativeFits.map((w) => (
            <li
              key={w}
              className="rounded-card border border-border bg-card p-5 text-text shadow-card"
            >
              {w}
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand />
    </>
  );
}
