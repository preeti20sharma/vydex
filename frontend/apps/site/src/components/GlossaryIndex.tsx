'use client';

import NextLink from 'next/link';
import { useState } from 'react';

export interface GlossaryIndexProps {
  categories: { id: string; title: string; description: string }[];
  terms: { slug: string; term: string; category: string; short: string }[];
}

/** Category filter chips and an alphabetical list of terms. All terms render in the HTML. */
export function GlossaryIndex({ categories, terms }: GlossaryIndexProps) {
  const [category, setCategory] = useState<string | null>(null);
  const visible = terms
    .filter((t) => !category || t.category === category)
    .sort((a, b) => a.term.localeCompare(b.term));
  const current = categories.find((c) => c.id === category);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {[{ id: null, title: 'All terms' }, ...categories].map((c) => (
          <button
            key={c.id ?? 'all'}
            type="button"
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${
              category === c.id
                ? 'border-primary bg-primary text-on-primary'
                : 'border-border bg-card text-text hover:border-primary'
            }`}
          >
            {c.title}
          </button>
        ))}
      </div>
      {current ? <p className="-mt-4 text-text-muted">{current.description}</p> : null}
      <ul className="grid gap-4 md:grid-cols-2">
        {visible.map((t) => (
          <li key={t.slug}>
            <NextLink
              href={`/glossary/${t.slug}/`}
              className="hover-lift block h-full rounded-card border border-border bg-card p-5 shadow-card"
            >
              <span className="block font-heading text-lg font-bold text-text">{t.term}</span>
              <span className="mt-1 block text-sm text-text-muted">{t.short}</span>
            </NextLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
