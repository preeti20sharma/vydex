import { AffiliateForm } from '@/components/forms/AffiliateForm';
import { FaqSection, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { affiliate } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/affiliate/');

export default function AffiliatePage() {
  return (
    <>
      <PageHero
        eyebrow={affiliate.hero.eyebrow}
        title={affiliate.hero.title}
        lede={affiliate.hero.lede}
        crumbs={[{ name: 'Affiliate program', path: '/affiliate/' }]}
        actions={
          <a
            href="#apply"
            className="inline-flex rounded-button bg-primary px-6 py-3 font-semibold text-on-primary hover:bg-primary-hover"
          >
            Apply now
          </a>
        }
      />
      <Section label="Programme terms">
        <dl className="grid gap-6 md:grid-cols-3">
          {affiliate.terms.map((t) => (
            <div
              key={t.label}
              className="flex flex-col-reverse rounded-card border border-border bg-card p-6 text-center shadow-card"
            >
              <dt className="mt-1 text-sm text-text-muted">{t.label}</dt>
              <dd className="m-0 font-heading text-h2 font-bold text-primary">{t.value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section tone="muted" labelledBy="steps">
        <SectionHeading id="steps" title="How it works" />
        <ol className="grid gap-6 md:grid-cols-3">
          {affiliate.steps.map((s, i) => (
            <li key={s.title} className="rounded-card bg-card p-6 shadow-card">
              <span
                aria-hidden
                className="inline-flex size-9 items-center justify-center rounded-full bg-primary font-bold text-on-primary"
              >
                {i + 1}
              </span>
              <h3 className="mt-4 font-heading text-h4 font-bold text-text">{s.title}</h3>
              <p className="mt-2 text-text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section id="apply" labelledBy="apply-title" className="scroll-mt-16">
        <SectionHeading
          id="apply-title"
          title="Apply to the programme"
          lede="It takes two minutes. We reply within two business days."
        />
        <div className="mx-auto max-w-3xl">
          <AffiliateForm />
        </div>
      </Section>
      <FaqSection items={affiliate.faqs} title="Affiliate questions" id="affiliate-faq" />
    </>
  );
}
