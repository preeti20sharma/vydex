import type { Metadata } from 'next';
import NextLink from 'next/link';
import { notFound } from 'next/navigation';

import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { findFeature, findTerm, getTerm, glossaryCategories, glossaryTerms } from '@/content';
import { JsonLd, ld } from '@/lib/seo';
import { metadataFor } from '@/lib/routes';

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = () => glossaryTerms.map((t) => ({ slug: t.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = findTerm((await params).slug);
  return t ? metadataFor(`/glossary/${t.slug}/`) : {};
}

export default async function TermPage({ params }: Props) {
  const t = findTerm((await params).slug);
  if (!t) notFound();
  const path = `/glossary/${t.slug}/`;
  const category = glossaryCategories.find((c) => c.id === t.category);
  const feature = t.feature ? findFeature(t.feature) : undefined;

  return (
    <>
      <JsonLd data={ld.definedTerm({ term: t.term, description: t.short, path })} />
      <SimpleHero
        eyebrow={category?.title ?? 'Glossary'}
        title={`What is ${t.term}?`}
        lede={t.short}
        crumbs={[
          { name: 'Glossary', path: '/glossary/' },
          { name: t.term, path },
        ]}
      />
      <div className="content-width section-pad grid gap-12 lg:grid-cols-[1fr_300px]">
        <article className="prose-site max-w-[68ch]">
          {t.body.map((p) => (
            <p key={p.slice(0, 40)}>{p}</p>
          ))}
        </article>
        <aside className="flex flex-col gap-6 self-start">
          {feature ? (
            <div className="rounded-card bg-ink p-6 text-white">
              <p className="text-sm text-slate-400">See it in practice</p>
              <NextLink
                href={`/features/${feature.slug}/`}
                className="mt-1 block font-heading text-lg font-bold hover:underline"
              >
                {feature.name} →
              </NextLink>
              <p className="mt-2 text-sm text-slate-300">{feature.summary}</p>
            </div>
          ) : null}
          {t.related.length ? (
            <nav
              aria-label="Related terms"
              className="rounded-card border border-border bg-card p-6"
            >
              <p className="mb-3 font-semibold text-text">Related terms</p>
              <ul className="flex flex-col gap-2">
                {t.related.map((slug) => (
                  <li key={slug}>
                    <NextLink href={`/glossary/${slug}/`} className="text-primary hover:underline">
                      {getTerm(slug).term}
                    </NextLink>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>
      </div>
      <CtaBand />
    </>
  );
}
