'use client';

import SearchRounded from '@mui/icons-material/SearchRounded';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import { Accordion, EmptyState } from '@vaultstream/ui';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';

import { filterFaq } from '@/lib/faq';

export interface FaqHubCategory {
  id: string;
  title: string;
  description: string;
  icon: ReactNode;
  items: { q: string; a: string }[];
}

/** Category cards, a search box and one accordion per category. */
export function FaqHub({ categories }: { categories: FaqHubCategory[] }) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const results = useMemo(() => filterFaq(categories, deferred), [categories, deferred]);
  const count = results.reduce((n, c) => n + c.items.length, 0);

  return (
    <div className="flex flex-col gap-12">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((c) => (
          <li key={c.id}>
            <a
              href={`#${c.id}`}
              className="hover-lift flex h-full gap-4 rounded-card border border-border bg-card p-5 shadow-card"
            >
              <span
                aria-hidden
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"
              >
                {c.icon}
              </span>
              <span>
                <span className="block font-heading font-bold text-text">{c.title}</span>
                <span className="mt-1 block text-sm text-text-muted">{c.description}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <div className="mx-auto w-full max-w-2xl">
        <TextField
          fullWidth
          type="search"
          label="Search questions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRounded aria-hidden />
                </InputAdornment>
              ),
            },
          }}
        />
        <p className="mt-2 text-sm text-text-muted" role="status" aria-live="polite">
          {query
            ? `${count} ${count === 1 ? 'question' : 'questions'} match “${query}”`
            : `${count} questions`}
        </p>
      </div>

      {results.length ? (
        results.map((c) => (
          <section key={c.id} id={c.id} aria-labelledby={`${c.id}-title`} className="scroll-mt-24">
            <h2 id={`${c.id}-title`} className="mb-4 font-heading text-h3 font-bold text-text">
              {c.title}
            </h2>
            <Accordion
              multiple
              defaultOpen={query ? c.items.map((_, i) => `${c.id}-${i}`) : []}
              key={query ? 'search' : 'browse'}
              items={c.items.map((item, i) => ({
                id: `${c.id}-${i}`,
                title: item.q,
                content: item.a,
              }))}
            />
          </section>
        ))
      ) : (
        <EmptyState
          title="No questions match your search"
          description="Try fewer words, or ask us directly: we reply within one business day."
        />
      )}
    </div>
  );
}
