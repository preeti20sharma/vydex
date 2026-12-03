import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import { Card } from '@vaultstream/ui';
import NextLink from 'next/link';

import { IconBadge } from '@/components/icons';
import { ButtonLink } from '@/components/links';
import { CodeMock } from '@/components/mocks/CodeMock';
import { CtaBand, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { site } from '@/content/site';
import { developers } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/developers/');

export default function DevelopersPage() {
  return (
    <>
      <PageHero
        eyebrow={developers.hero.eyebrow}
        title={developers.hero.title}
        lede={developers.hero.lede}
        crumbs={[{ name: 'Developers', path: '/developers/' }]}
        media={<CodeMock />}
        actions={
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap gap-3">
              <ButtonLink href={site.docsUrl} size="lg">
                Read the docs
              </ButtonLink>
              <ButtonLink
                href={site.signupUrl}
                size="lg"
                variant="outline"
                sx={{ color: '#fff', borderColor: 'rgba(255,255,255,0.35)' }}
              >
                Get an API key
              </ButtonLink>
            </div>
            <ul className="flex flex-wrap gap-2" aria-label="SDKs">
              {developers.sdks.map((s) => (
                <li
                  key={s}
                  className="rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-xs text-slate-200"
                >
                  {s}
                </li>
              ))}
            </ul>
          </div>
        }
      />

      <Section labelledBy="flow-title">
        <SectionHeading
          id="flow-title"
          eyebrow="Architecture"
          title="How a protected play works"
          lede="Your API secret stays on your server, licence keys only reach a live session and every segment URL is signed."
        />
        <ol className="relative grid gap-4 lg:grid-cols-5">
          <span
            aria-hidden
            className="absolute left-[10%] right-[10%] top-9 hidden h-px bg-[repeating-linear-gradient(90deg,var(--primary)_0_8px,transparent_8px_14px)] lg:block"
          />
          {developers.flow.map((step, i) => (
            <li key={step.title} className="relative flex flex-col items-center text-center">
              <span className="relative z-[1] inline-flex size-[72px] items-center justify-center rounded-2xl border border-border bg-card font-heading text-h3 font-bold text-primary shadow-card">
                {i + 1}
              </span>
              <h3 className="mt-4 font-heading text-base font-bold text-text">{step.title}</h3>
              <p className="mt-1 text-sm text-text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 grid gap-4 rounded-card border border-border bg-card p-6 text-sm md:grid-cols-3">
          <p>
            <span className="font-semibold text-text">Your server</span>
            <span className="block text-text-muted">
              Holds the API secret and decides who may watch.
            </span>
          </p>
          <p>
            <span className="font-semibold text-text">Player and licence service</span>
            <span className="block text-text-muted">
              Bind keys to one session, domain and expiry.
            </span>
          </p>
          <p>
            <span className="font-semibold text-text">CDN</span>
            <span className="block text-text-muted">
              Serves encrypted segments over signed, short-lived URLs.
            </span>
          </p>
        </div>
      </Section>

      <Section tone="muted" labelledBy="integrations-title">
        <SectionHeading
          id="integrations-title"
          eyebrow="Integrations"
          title="Fits the stack you already run"
        />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {developers.integrations.map((it) => (
            <li key={it.title}>
              <Card interactive padding="lg" className="relative h-full">
                <IconBadge name={it.icon} />
                <h3 className="mt-4 font-heading text-h4 font-bold text-text">
                  <NextLink
                    href={it.href}
                    className="after:absolute after:inset-0 after:content-['']"
                  >
                    {it.title}
                  </NextLink>
                </h3>
                <p className="mt-2 text-sm text-text-muted">{it.body}</p>
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="docs-title">
        <div className="flex flex-col items-start justify-between gap-6 rounded-card bg-ink p-10 text-white md:flex-row md:items-center">
          <div>
            <h2 id="docs-title" className="font-heading text-h3 font-bold">
              Guides, API reference and SDK docs
            </h2>
            <p className="mt-2 max-w-xl text-slate-300">
              Quick starts for every platform, the full OpenAPI reference, webhook payloads and a
              playback security checklist.
            </p>
          </div>
          <a
            href={site.docsUrl}
            className="inline-flex shrink-0 items-center gap-1 rounded-button bg-primary px-5 py-3 font-semibold text-on-primary hover:bg-primary-hover"
          >
            Open the docs <ArrowForwardRounded fontSize="small" aria-hidden />
          </a>
        </div>
      </Section>
      <CtaBand />
    </>
  );
}
