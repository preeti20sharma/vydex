'use client';

import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import {
  Button,
  ComparisonTable,
  PricingCard,
  SegmentedControl,
  SliderNumberInput,
  type ComparisonSection,
} from '@vaultstream/ui';
import { useId, useState } from 'react';

import { pickPlan } from '@/lib/recommend';

import { BookDemoButton } from '../layout/BookDemo';
import { ButtonLink } from '../links';

type Period = 'quarterly' | 'yearly';
interface PriceVM {
  amount: string | null;
  perMonth: string | null;
  per: string;
}

export interface PricingVM {
  periods: { quarterly: { label: string }; yearly: { label: string; hint: string } };
  plans: {
    id: string;
    name: string;
    tagline: string;
    highlighted: boolean;
    custom: boolean;
    limit: number | null;
    prices: Record<Period, PriceVM>;
    saving: number;
    highlights: string[];
  }[];
  lite: {
    name: string;
    tagline: string;
    price: string;
    days: number;
    note: string;
    limits: string[];
  } | null;
  recommend: { label: string; min: number; max: number; step: number; help: string; unit: string };
  sections: ComparisonSection[];
  signupUrl: string;
}

/** Period toggle, plan cards, the plan recommender and the collapsible comparison table. */
export function PricingClient({ vm }: { vm: PricingVM }) {
  const id = useId();
  const [period, setPeriod] = useState<Period>('yearly');
  const [usage, setUsage] = useState(() => vm.plans[1]?.limit ?? vm.recommend.min);
  const [tableOpen, setTableOpen] = useState(false);
  const recommended = pickPlan(vm.plans, usage);

  return (
    <>
      <section aria-label="Plans" className="section-pad pt-12">
        <div className="content-width">
          <div className="mb-10 flex flex-col items-center gap-3">
            <SegmentedControl
              aria-label="Billing period"
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'quarterly', label: vm.periods.quarterly.label },
                { value: 'yearly', label: vm.periods.yearly.label, hint: vm.periods.yearly.hint },
              ]}
            />
          </div>

          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {vm.plans.map((p) => {
              const price = p.prices[period];
              const isRecommended = p.id === recommended.id;
              return (
                <li key={p.id} className="pt-3">
                  <PricingCard
                    name={p.name}
                    description={p.tagline}
                    price={price.amount}
                    period={price.per}
                    highlighted={p.highlighted || isRecommended}
                    highlightLabel={isRecommended ? 'Recommended for you' : 'Most popular'}
                    features={p.highlights}
                    cta={
                      p.custom ? (
                        <BookDemoButton fullWidth variant="outline">
                          Talk to sales
                        </BookDemoButton>
                      ) : (
                        <ButtonLink
                          href={`${vm.signupUrl}?plan=${p.id}&period=${period}`}
                          fullWidth
                          variant={p.highlighted || isRecommended ? 'primary' : 'outline'}
                        >
                          Start free trial
                        </ButtonLink>
                      )
                    }
                    footnote={
                      price.perMonth
                        ? `${price.perMonth}/month billed ${period}${period === 'yearly' && p.saving ? `, save ${p.saving}%` : ''}. Taxes extra.`
                        : 'Volume pricing, invoicing and custom contracts.'
                    }
                  />
                </li>
              );
            })}
          </ul>

          {vm.lite ? (
            <div className="mt-8 flex flex-col gap-4 rounded-card border border-border bg-card p-6 shadow-card md:flex-row md:items-center md:justify-between">
              <div>
                <p className="font-heading text-h4 font-bold text-text">
                  {vm.lite.name}{' '}
                  <span className="ml-1 rounded-full bg-accent/20 px-2 py-0.5 align-middle text-xs font-semibold text-text">
                    {vm.lite.days}-day pass
                  </span>
                </p>
                <p className="mt-1 text-sm text-text-muted">
                  {vm.lite.tagline}. {vm.lite.limits.join(', ')}. {vm.lite.note}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <p className="whitespace-nowrap font-heading text-h3 font-bold tabular-nums text-text">
                  {vm.lite.price}
                  <span className="ml-1 text-sm font-normal text-text-muted">one-off</span>
                </p>
                <ButtonLink
                  href={`${vm.signupUrl}?plan=lite`}
                  variant="outline"
                  className="whitespace-nowrap"
                >
                  Buy {vm.lite.name}
                </ButtonLink>
              </div>
            </div>
          ) : null}
          <p className="mt-6 text-center text-sm text-text-muted">
            All prices in USD, excluding taxes. Overage is never charged automatically: we warn you
            at 80% and 100%, and you choose whether to add a top-up pack.
          </p>
        </div>
      </section>

      <section aria-labelledby={`${id}-rec`} className="border-y border-border bg-card/60 py-16">
        <div className="content-width grid items-center gap-10 lg:grid-cols-2">
          <div>
            <h2 id={`${id}-rec`} className="font-heading text-h3 font-bold text-text">
              Which plan do I need?
            </h2>
            <p className="mt-3 text-text-muted">{vm.recommend.help}</p>
            <div className="mt-6">
              <SliderNumberInput
                label={vm.recommend.label}
                unit={vm.recommend.unit}
                min={vm.recommend.min}
                max={vm.recommend.max}
                step={vm.recommend.step}
                value={usage}
                onChange={setUsage}
              />
            </div>
          </div>
          <div className="rounded-card bg-ink p-8 text-white" aria-live="polite">
            <p className="text-sm text-slate-400">We recommend</p>
            <p className="mt-1 font-heading text-h2 font-bold">{recommended.name}</p>
            <p className="mt-2 text-slate-300">
              {recommended.custom
                ? 'Your volume is above our listed plans. We will size a plan and price with you.'
                : `${recommended.prices[period].amount}${recommended.prices[period].per}, which covers up to ${recommended.limit?.toLocaleString('en-US')} ${vm.recommend.unit}.`}
            </p>
            <div className="mt-6">
              {recommended.custom ? (
                <BookDemoButton>Talk to sales</BookDemoButton>
              ) : (
                <ButtonLink href={`${vm.signupUrl}?plan=${recommended.id}&period=${period}`}>
                  Start with {recommended.name}
                </ButtonLink>
              )}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby={`${id}-compare`} className="section-pad">
        <div className="content-width">
          <div className="flex flex-col items-center gap-4 text-center">
            <h2 id={`${id}-compare`} className="font-heading text-h2 font-bold text-text">
              Compare every plan
            </h2>
            <Button
              variant="outline"
              onClick={() => setTableOpen((o) => !o)}
              aria-expanded={tableOpen}
              aria-controls={`${id}-table`}
              endIcon={
                <ExpandMoreRounded
                  className={`transition-transform ${tableOpen ? 'rotate-180' : ''}`}
                />
              }
            >
              {tableOpen ? 'Hide full comparison' : 'Show full comparison'}
            </Button>
          </div>
          <div id={`${id}-table`} hidden={!tableOpen} className="mt-8">
            <ComparisonTable
              caption="Plan comparison"
              columns={vm.plans.map((p) => ({
                key: p.id,
                label: p.name,
                sublabel: p.prices[period].amount
                  ? `${p.prices[period].amount}${p.prices[period].per}`
                  : 'Custom',
                highlighted: p.id === recommended.id,
              }))}
              sections={vm.sections}
            />
          </div>
        </div>
      </section>
    </>
  );
}
