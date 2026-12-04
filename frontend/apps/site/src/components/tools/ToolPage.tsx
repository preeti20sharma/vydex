import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import NextLink from 'next/link';
import type { ReactNode } from 'react';

import { getTool, tools } from '@/content';
import type { ToolSlug } from '@/content/schema';
import { site } from '@/content/site';
import { toolPath } from '@/lib/routes';
import { JsonLd, ld } from '@/lib/seo';

import { Icon, IconBadge } from '../icons';
import { ButtonLink } from '../links';
import { InkBackdrop } from '../sections/Section';
import { SimpleHero, TRIAL_MICROCOPY } from '../sections/Blocks';

/**
 * Layout shared by every free tool: a light hero, the tool itself, "how it works" notes, and a right
 * rail with a free-trial card and links to the other tools. The tool is a client component passed
 * as children; this wrapper stays on the server.
 */
export function ToolPage({ slug, children }: { slug: ToolSlug; children: ReactNode }) {
  const tool = getTool(slug);
  const path = toolPath(slug);
  return (
    <>
      <JsonLd
        data={ld.webApplication({ name: tool.name, description: tool.seo.description, path })}
      />
      <SimpleHero
        eyebrow="Free tool"
        title={tool.hero.title}
        lede={tool.hero.lede}
        crumbs={[
          { name: 'Free tools', path: '/tools/' },
          { name: tool.name, path },
        ]}
      >
        <ul className="flex flex-wrap gap-2" aria-label="About this tool">
          {tool.chips.map((chip) => (
            <li
              key={chip}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-text"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-primary" />
              {chip}
            </li>
          ))}
        </ul>
      </SimpleHero>

      <div className="content-width grid gap-10 py-12 md:py-16 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-12">
          <section aria-label={tool.name}>{children}</section>
          <section aria-labelledby="tool-notes">
            <h2 id="tool-notes" className="font-heading text-h3 font-bold text-text">
              How it works
            </h2>
            <dl className="mt-6 grid gap-6 md:grid-cols-2">
              {tool.notes.map((note) => (
                <div key={note.title}>
                  <dt className="font-semibold text-text">{note.title}</dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-text-muted">{note.body}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
        <ToolRail slug={slug} />
      </div>
    </>
  );
}

/** Right rail: the sales card, then the other tools. Sticky on wide screens. */
export function ToolRail({ slug }: { slug: ToolSlug }) {
  const tool = getTool(slug);
  const others = tools.filter((t) => t.slug !== slug);
  return (
    <aside aria-label="Free trial and more tools" className="min-w-0">
      <div className="flex flex-col gap-6 lg:sticky lg:top-24">
        <div className="relative overflow-hidden rounded-card bg-ink p-6 text-white">
          <InkBackdrop />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#5EEAD4]">
              {site.name}
            </p>
            <h2 className="mt-2 font-heading text-h4 font-bold text-white">{tool.pitch.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{tool.pitch.body}</p>
            <ButtonLink href={site.signupUrl} fullWidth sx={{ mt: 2.5 }}>
              Start free trial
            </ButtonLink>
            <p className="mt-2 text-center text-xs text-slate-400">{TRIAL_MICROCOPY}</p>
          </div>
        </div>

        <nav aria-labelledby="more-tools" className="rounded-card border border-border bg-card p-5">
          <h2 id="more-tools" className="font-heading text-base font-bold text-text">
            More tools
          </h2>
          <ul className="mt-3 flex flex-col gap-1">
            {others.map((t) => (
              <li key={t.slug}>
                <NextLink
                  href={toolPath(t.slug)}
                  className="flex items-center gap-3 rounded-xl p-2 text-sm text-text transition-colors hover:bg-primary-soft"
                >
                  <span
                    aria-hidden
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
                  >
                    <Icon name={t.icon} fontSize="small" />
                  </span>
                  <span className="font-medium">{t.name}</span>
                </NextLink>
              </li>
            ))}
          </ul>
          <NextLink
            href="/tools/"
            className="mt-3 inline-flex items-center gap-1 px-2 text-sm font-semibold text-primary hover:underline"
          >
            All free tools <ArrowForwardRounded fontSize="inherit" aria-hidden />
          </NextLink>
        </nav>
      </div>
    </aside>
  );
}

/** Card grid of every tool, for the tools index. */
export function ToolGrid() {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((t) => (
        <li
          key={t.slug}
          className="hover-lift relative flex h-full flex-col rounded-card border border-border bg-card p-7 shadow-card"
        >
          <IconBadge name={t.icon} />
          <h2 className="mt-4 font-heading text-h4 font-bold text-text">
            <NextLink
              href={toolPath(t.slug)}
              className="after:absolute after:inset-0 after:rounded-card after:content-['']"
            >
              {t.name}
            </NextLink>
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-text-muted">{t.summary}</p>
          <span
            aria-hidden
            className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary"
          >
            Open tool <ArrowForwardRounded fontSize="inherit" />
          </span>
        </li>
      ))}
    </ul>
  );
}
