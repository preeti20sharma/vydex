import { Card } from '@vaultstream/ui';
import NextLink from 'next/link';

import { IconBadge } from '@/components/icons';
import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { Section } from '@/components/sections/Section';
import { solutions } from '@/content';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/solutions/');

export default function SolutionsPage() {
  return (
    <>
      <PageHero
        eyebrow="Solutions"
        title="Built for the people whose videos get copied most"
        lede="Every industry leaks video in its own way. Pick yours to see the problems we solve and the features that matter."
        crumbs={[{ name: 'Solutions', path: '/solutions/' }]}
      />
      <Section label="All solutions">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {solutions.map((s) => (
            <li key={s.slug}>
              <Card interactive padding="lg" className="relative h-full">
                <IconBadge name={s.icon} />
                <h2 className="mt-4 font-heading text-h4 font-bold text-text">
                  <NextLink
                    href={`/solutions/${s.slug}/`}
                    className="after:absolute after:inset-0 after:content-['']"
                  >
                    {s.name}
                  </NextLink>
                </h2>
                <p className="mt-2 text-sm text-text-muted">{s.summary}</p>
              </Card>
            </li>
          ))}
        </ul>
      </Section>
      <CtaBand />
    </>
  );
}
