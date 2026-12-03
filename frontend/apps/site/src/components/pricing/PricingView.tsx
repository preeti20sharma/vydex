import CheckRounded from '@mui/icons-material/CheckRounded';
import NextLink from 'next/link';

import { faqCategories } from '@/content';
import { abs, site } from '@/content/site';
import {
  CATALOG_IDS,
  comparisonSections,
  limitLine,
  formatMoney,
  maxYearlySaving,
  planHighlights,
  planPrice,
  pricing,
  yearlySavingPercent,
  type CatalogId,
  type Period,
} from '@/lib/pricing';
import { JsonLd, ld } from '@/lib/seo';

import { ButtonLink } from '../links';
import { CtaBand, FaqSection, SimpleHero } from '../sections/Blocks';
import { Section } from '../sections/Section';
import { PricingClient, type PricingVM } from './PricingClient';

function priceVM(amount: number | null, perMonth: number | null, per: string) {
  return {
    amount: amount === null ? null : formatMoney(amount),
    perMonth: perMonth === null ? null : formatMoney(perMonth),
    per,
  };
}

/** Builds plain, already-formatted data for the client so no schema or JSON ships to the browser. */
function buildVM(id: CatalogId): PricingVM {
  const catalog = pricing.catalogs[id];
  const limitDef = catalog.limits.find((l) => l.key === catalog.recommend.limit)!;
  const prices = (p: (typeof catalog.plans)[number]) =>
    Object.fromEntries(
      (['quarterly', 'yearly'] as Period[]).map((period) => {
        const pp = planPrice(p, period);
        return [period, priceVM(pp.amount, pp.perMonth, pp.per)];
      }),
    ) as PricingVM['plans'][number]['prices'];

  return {
    periods: {
      quarterly: { label: pricing.periods.quarterly.label },
      yearly: {
        label: pricing.periods.yearly.label,
        hint: `Save up to ${maxYearlySaving(catalog)}%`,
      },
    },
    plans: catalog.plans.map((p) => ({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      highlighted: Boolean(p.highlighted),
      custom: p.prices.yearly === null,
      limit: p.limits[catalog.recommend.limit] ?? null,
      prices: prices(p),
      saving: yearlySavingPercent(p),
      highlights: planHighlights(catalog, p, 7),
    })),
    lite: catalog.lite
      ? {
          name: catalog.lite.name,
          tagline: catalog.lite.tagline,
          price: formatMoney(catalog.lite.price),
          days: catalog.lite.days,
          note: catalog.lite.note,
          limits: catalog.limits
            .filter((l) => catalog.lite!.limits[l.key] !== undefined)
            .map((l) => limitLine(l, catalog.lite!.limits[l.key]).replace(' per month', '')),
        }
      : null,
    recommend: { ...catalog.recommend, unit: limitDef.unit === 'GB' ? 'GB' : limitDef.unit },
    sections: comparisonSections(catalog),
    signupUrl: site.signupUrl,
  };
}

/** One pricing page (VOD with DRM, live, or streaming without DRM) from the shared plan engine. */
export function PricingView({ id }: { id: CatalogId }) {
  const catalog = pricing.catalogs[id];
  const vm = buildVM(id);
  const faqs = faqCategories.find((c) => c.id === 'pricing-billing')?.items ?? [];
  const offers = catalog.plans
    .filter((p) => p.prices.yearly !== null)
    .map((p) => ({
      '@type': 'Offer',
      name: p.name,
      price: p.prices.yearly,
      priceCurrency: pricing.currency,
      url: abs(catalog.path),
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: p.prices.yearly,
        priceCurrency: pricing.currency,
        unitText: 'YEAR',
      },
    }));

  return (
    <>
      <JsonLd
        data={ld.software({
          name: `${site.name} ${catalog.navLabel}`,
          description: catalog.subtitle,
          path: catalog.path,
          offers,
        })}
      />
      <SimpleHero
        eyebrow="Pricing"
        title={catalog.title}
        lede={catalog.subtitle}
        crumbs={[
          { name: 'Pricing', path: '/pricing/' },
          ...(id === 'vod' ? [] : [{ name: catalog.navLabel, path: catalog.path }]),
        ]}
      >
        <nav
          aria-label="Pricing for"
          className="inline-flex flex-wrap gap-1 rounded-full border border-border bg-card p-1"
        >
          {CATALOG_IDS.map((cid) => {
            const c = pricing.catalogs[cid];
            const current = cid === id;
            return (
              <NextLink
                key={cid}
                href={c.path}
                aria-current={current ? 'page' : undefined}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${current ? 'bg-primary text-on-primary' : 'text-text hover:bg-primary-soft'}`}
              >
                {c.navLabel}
              </NextLink>
            );
          })}
        </nav>
      </SimpleHero>

      <PricingClient vm={vm} />

      <Section labelledBy="trial-title">
        <div className="grid items-center gap-8 rounded-card border-2 border-dashed border-primary/40 bg-primary-soft p-8 md:grid-cols-[1.4fr_1fr] md:p-10">
          <div>
            <h2 id="trial-title" className="font-heading text-h3 font-bold text-text">
              Try it free for {pricing.trial.days} days
            </h2>
            <p className="mt-3 text-text-muted">{pricing.trial.summary}</p>
            <ul className="mt-5 grid gap-2 sm:grid-cols-2">
              {[
                'No card required',
                'Every security feature',
                'Your own domain and player',
                'Cancel by doing nothing',
              ].map((t) => (
                <li key={t} className="flex items-center gap-2 text-sm text-text">
                  <CheckRounded fontSize="small" className="text-primary" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col items-start gap-3 md:items-end">
            <ButtonLink href={site.signupUrl} size="lg">
              Start free trial
            </ButtonLink>
            <p className="text-sm text-text-muted">Upgrade to any plan whenever you are ready.</p>
          </div>
        </div>
      </Section>

      <FaqSection items={faqs} title="Pricing and billing questions" />
      <CtaBand
        title="Not sure which plan fits?"
        lede="Tell us how many viewers you expect and we will size a plan with you, including volume pricing."
      />
    </>
  );
}
