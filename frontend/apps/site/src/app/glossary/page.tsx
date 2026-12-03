import { GlossaryIndex } from '@/components/GlossaryIndex';
import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { Section } from '@/components/sections/Section';
import { glossaryCategories, glossaryTerms } from '@/content';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/glossary/');

export default function GlossaryPage() {
  return (
    <>
      <SimpleHero
        eyebrow="Glossary"
        title="Video security, explained"
        lede="Short, accurate definitions of the terms you meet when you protect and stream video."
        crumbs={[{ name: 'Glossary', path: '/glossary/' }]}
      />
      <Section label="Terms">
        <GlossaryIndex
          categories={glossaryCategories}
          terms={glossaryTerms.map(({ slug, term, category, short }) => ({
            slug,
            term,
            category,
            short,
          }))}
        />
      </Section>
      <CtaBand />
    </>
  );
}
