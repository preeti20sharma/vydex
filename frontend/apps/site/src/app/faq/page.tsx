import { Icon } from '@/components/icons';
import { FaqHub } from '@/components/FaqHub';
import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { Section } from '@/components/sections/Section';
import { faqCategories } from '@/content';
import { JsonLd, ld } from '@/lib/seo';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/faq/');

export default function FaqPage() {
  return (
    <>
      <JsonLd data={ld.faq(faqCategories.flatMap((c) => c.items))} />
      <SimpleHero
        eyebrow="FAQ"
        title="Questions, answered"
        lede="Search, or pick a topic. If your question is not here, we reply to every message within one business day."
        crumbs={[{ name: 'FAQ', path: '/faq/' }]}
      />
      <Section label="Questions">
        <FaqHub
          categories={faqCategories.map((c) => ({
            ...c,
            icon: <Icon name={c.icon} fontSize="small" />,
          }))}
        />
      </Section>
      <CtaBand
        title="Still have a question?"
        lede="Book a demo or start a free trial and ask us from inside the dashboard."
      />
    </>
  );
}
