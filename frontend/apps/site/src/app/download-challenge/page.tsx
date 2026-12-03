import { IconBadge } from '@/components/icons';
import { ButtonLink } from '@/components/links';
import { PlayerMock } from '@/components/mocks/PlayerMock';
import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { downloadChallenge } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/download-challenge/');

export default function DownloadChallengePage() {
  return (
    <>
      <PageHero
        eyebrow={downloadChallenge.hero.eyebrow}
        title={downloadChallenge.hero.title}
        lede={downloadChallenge.hero.lede}
        crumbs={[{ name: 'Download challenge', path: '/download-challenge/' }]}
        media={<PlayerMock />}
        actions={
          <ButtonLink href="/contact/?topic=other" size="lg">
            Report your result
          </ButtonLink>
        }
      />
      <Section labelledBy="tries">
        <SectionHeading
          id="tries"
          eyebrow="What happens when you try"
          title="Every common method, and why it fails"
        />
        <ul className="grid gap-6 md:grid-cols-2">
          {downloadChallenge.tries.map((t, i) => (
            <li
              key={t.title}
              className="flex gap-5 rounded-card border border-border bg-card p-6 shadow-card"
            >
              <IconBadge
                name={i === 3 ? 'watermark' : i === 2 ? 'timer' : i === 1 ? 'code' : 'download-off'}
              />
              <div>
                <h3 className="font-heading text-h4 font-bold text-text">{t.title}</h3>
                <p className="mt-2 text-text-muted">{t.body}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-text-muted">
          Found a way through? Tell us. We fix what you find and credit you if you want us to.
        </p>
      </Section>
      <CtaBand title="Protect your own videos this way" />
    </>
  );
}
