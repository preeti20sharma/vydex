import { IconBadge } from '@/components/icons';
import { ButtonLink } from '@/components/links';
import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { about } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/about/');

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow={about.hero.eyebrow}
        title={about.hero.title}
        lede={about.hero.lede}
        crumbs={[{ name: 'About', path: '/about/' }]}
        actions={null}
      />
      <Section labelledBy="principles">
        <SectionHeading
          id="principles"
          eyebrow="How we work"
          title="Four things we will not compromise on"
        />
        <ul className="grid gap-6 md:grid-cols-2">
          {about.principles.map((p) => (
            <li
              key={p.title}
              className="flex gap-5 rounded-card border border-border bg-card p-7 shadow-card"
            >
              <IconBadge name={p.icon} />
              <div>
                <h3 className="font-heading text-h4 font-bold text-text">{p.title}</h3>
                <p className="mt-2 text-text-muted">{p.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section tone="muted" labelledBy="join">
        <div className="flex flex-col items-center gap-5 text-center">
          <h2 id="join" className="font-heading text-h2 font-bold text-text">
            Work with us
          </h2>
          <p className="max-w-2xl text-lg text-text-muted">
            Partnerships, press or a role on the team: write to us and a person will answer.
          </p>
          <ButtonLink href="/contact/?topic=partnership" size="lg">
            Get in touch
          </ButtonLink>
        </div>
      </Section>
      <CtaBand />
    </>
  );
}
