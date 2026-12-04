import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { notFound } from 'next/navigation';

import { IconBadge } from '@/components/icons';
import { CtaBand, FeatureGrid, PageHero, TestimonialsSection } from '@/components/sections/Blocks';
import { SampleLabel, Section, SectionHeading } from '@/components/sections/Section';
import { findSolution, solutions, stories } from '@/content';
import { metadataFor } from '@/lib/routes';

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => solutions.map((s) => ({ slug: s.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = findSolution((await params).slug);
  return s ? metadataFor(`/solutions/${s.slug}/`) : {};
}

export default async function SolutionPage({ params }: Props) {
  const s = findSolution((await params).slug);
  if (!s) notFound();
  const story = stories.find((st) => st.meta.segment === s.slug);

  return (
    <>
      <PageHero
        eyebrow={s.hero.eyebrow}
        title={s.hero.title}
        lede={s.hero.lede}
        badge={s.badge}
        crumbs={[
          { name: 'Solutions', path: '/solutions/' },
          { name: s.name, path: `/solutions/${s.slug}/` },
        ]}
      />

      <Section labelledBy="problems">
        <SectionHeading
          id="problems"
          eyebrow={s.name}
          title="What gets in the way, and how we fix it"
        />
        <ul className="flex flex-col gap-5">
          {s.problems.map((p) => (
            <li
              key={p.problem}
              className="grid overflow-hidden rounded-card border border-border bg-card shadow-card md:grid-cols-2"
            >
              <div className="flex gap-4 border-b border-border p-6 md:border-b-0 md:border-r">
                <IconBadge name={p.icon} />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-danger-strong">
                    The problem
                  </p>
                  <p className="mt-2 font-heading text-lg font-bold text-text">{p.problem}</p>
                </div>
              </div>
              <div className="bg-primary-soft/50 p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  How we solve it
                </p>
                <p className="mt-2 leading-relaxed text-text">{p.solution}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section tone="muted" labelledBy="solution-features">
        <SectionHeading
          id="solution-features"
          title={`Features ${s.name.toLowerCase()} teams use most`}
        />
        <FeatureGrid slugs={s.features} />
      </Section>

      <TestimonialsSection ids={s.testimonials} title="In their words" />

      {story ? (
        <Section labelledBy="story">
          <div className="flex flex-col items-start justify-between gap-6 rounded-card border border-border bg-card p-8 shadow-card md:flex-row md:items-center">
            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
                Customer story <SampleLabel />
              </p>
              <h2 id="story" className="font-heading text-h3 font-bold text-text">
                {story.meta.title}
              </h2>
              <p className="mt-2 max-w-2xl text-text-muted">{story.meta.summary}</p>
            </div>
            <NextLink
              href={`/customers/${story.meta.slug}/`}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline"
            >
              Read the story <ArrowForwardRounded fontSize="small" aria-hidden />
            </NextLink>
          </div>
        </Section>
      ) : null}

      <CtaBand />
    </>
  );
}
