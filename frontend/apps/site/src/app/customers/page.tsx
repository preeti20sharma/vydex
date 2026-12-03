import { Card } from '@vaultstream/ui';
import NextLink from 'next/link';

import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { SampleLabel, Section } from '@/components/sections/Section';
import { findSolution, stories } from '@/content';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/customers/');

export default function CustomersPage() {
  return (
    <>
      <SimpleHero
        eyebrow="Customer stories"
        title="Teams that took back control of their video"
        lede="What they were up against, what they set up and what changed."
        crumbs={[{ name: 'Customer stories', path: '/customers/' }]}
      >
        <SampleLabel />
      </SimpleHero>
      <Section label="Stories">
        <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {stories.map(({ meta }) => (
            <li key={meta.slug}>
              <Card interactive padding="lg" className="relative flex h-full flex-col gap-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {findSolution(meta.segment)?.name ?? meta.segment} · {meta.company}
                </p>
                <h2 className="font-heading text-h4 font-bold text-text">
                  <NextLink
                    href={`/customers/${meta.slug}/`}
                    className="after:absolute after:inset-0 after:content-['']"
                  >
                    {meta.title}
                  </NextLink>
                </h2>
                <p className="text-sm text-text-muted">{meta.summary}</p>
                <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-border pt-4">
                  {meta.metrics.slice(0, 2).map((m) => (
                    <div key={m.label} className="flex flex-col-reverse">
                      <dt className="text-xs text-text-muted">{m.label}</dt>
                      <dd className="m-0 font-heading text-h4 font-bold text-text">{m.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand />
    </>
  );
}
