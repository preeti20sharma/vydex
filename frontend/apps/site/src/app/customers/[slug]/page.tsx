import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { SampleLabel } from '@/components/sections/Section';
import { findSolution, findStory, stories } from '@/content';
import { JsonLd, ld } from '@/lib/seo';
import { metadataFor } from '@/lib/routes';

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => stories.map((s) => ({ slug: s.meta.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = findStory((await params).slug);
  return s ? metadataFor(`/customers/${s.meta.slug}/`) : {};
}

export default async function StoryPage({ params }: Props) {
  const story = findStory((await params).slug);
  if (!story) notFound();
  const { meta, Body } = story;
  const path = `/customers/${meta.slug}/`;
  const segment = findSolution(meta.segment);

  return (
    <>
      <JsonLd
        data={ld.article({
          title: meta.title,
          description: meta.summary,
          path,
          published: meta.publishedAt,
        })}
      />
      <PageHero
        eyebrow={`${segment?.name ?? 'Customer'} · ${meta.company}`}
        title={meta.title}
        lede={meta.summary}
        crumbs={[
          { name: 'Customer stories', path: '/customers/' },
          { name: meta.company, path },
        ]}
        actions={null}
      />
      <div className="content-width section-pad grid gap-12 lg:grid-cols-[1fr_280px]">
        <article className="prose-site max-w-[68ch]">
          <Body />
        </article>
        <aside className="flex flex-col gap-4 self-start lg:sticky lg:top-24">
          <SampleLabel className="self-start" />
          <dl className="flex flex-col gap-4 rounded-card border border-border bg-card p-6 shadow-card">
            {meta.metrics.map((m) => (
              <div key={m.label} className="flex flex-col-reverse">
                <dt className="text-sm text-text-muted">{m.label}</dt>
                <dd className="m-0 font-heading text-h3 font-bold text-primary">{m.value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-text-muted">
            Published{' '}
            <time dateTime={meta.publishedAt}>
              {new Date(`${meta.publishedAt}T00:00:00Z`).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </time>
          </p>
        </aside>
      </div>
      <CtaBand />
    </>
  );
}
