import { Card } from '@vaultstream/ui';
import NextLink from 'next/link';

import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { Section } from '@/components/sections/Section';
import { comparisons } from '@/content';
import { site } from '@/content/site';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/compare/');

export default function ComparePage() {
  return (
    <>
      <SimpleHero
        eyebrow="Compare"
        title={`${site.name} compared with the alternatives`}
        lede="Each comparison is written to help you choose, including the cases where the alternative is the better fit."
        crumbs={[{ name: 'Compare', path: '/compare/' }]}
      />
      <Section label="Comparisons">
        <ul className="grid gap-6 md:grid-cols-3">
          {comparisons.map((c) => (
            <li key={c.slug}>
              <Card interactive padding="lg" className="relative h-full">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  vs {c.alternative}
                </p>
                <h2 className="mt-2 font-heading text-h4 font-bold text-text">
                  <NextLink
                    href={`/compare/${c.slug}/`}
                    className="after:absolute after:inset-0 after:content-['']"
                  >
                    {c.hero.title}
                  </NextLink>
                </h2>
                <p className="mt-2 text-sm text-text-muted">{c.hero.lede}</p>
              </Card>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand />
    </>
  );
}
