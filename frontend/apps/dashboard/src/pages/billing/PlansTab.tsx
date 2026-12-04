/** "Buy VOD plans" and "Buy Live plans": the plan table with a billing-period toggle, the Lite
 * pass and (VOD only) top-up packs. Prices and limits come from plans.json via the catalog API. */
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  SegmentedControl,
  type Column,
} from '@vaultstream/ui';

import {
  formatLimit,
  formatMoney,
  type Catalog,
  type CatalogPlan,
  type CatalogSection,
  type OrderRequest,
  type Period,
} from '../../lib/billing';
import { SITE_URL } from '../../lib/links';

type Buy = (request: OrderRequest, label: string) => void;

function yearlySaving(plan: CatalogPlan): number {
  const { quarterly, yearly } = plan.prices;
  if (!quarterly || yearly === null) return 0;
  return Math.max(0, Math.round((1 - yearly / (quarterly * 4)) * 100));
}

export function PeriodToggle({
  catalog,
  value,
  onChange,
}: {
  catalog: Catalog;
  value: Period;
  onChange: (p: Period) => void;
}) {
  const saving = Math.max(
    0,
    ...[...catalog.vod.plans, ...catalog.live.plans].map((p) => yearlySaving(p)),
  );
  return (
    <SegmentedControl<Period>
      aria-label="Billing period"
      size="sm"
      value={value}
      onChange={onChange}
      options={catalog.periods
        .filter((p): p is typeof p & { id: Period } => p.id === 'quarterly' || p.id === 'yearly')
        .map((p) => ({
          value: p.id,
          label: p.label,
          hint: p.id === 'yearly' && saving ? `Save up to ${saving}%` : undefined,
        }))}
    />
  );
}

function limitColumns(section: CatalogSection): Column<CatalogPlan>[] {
  const shown = section.limits.filter((l) => l.key !== 'seats');
  return shown.map((l) => ({
    key: l.key,
    header: l.key === 'storageGB' ? 'Max storage' : l.label.replace(' per month', ''),
    render: (p: CatalogPlan) => (
      <span className="tabular-nums">
        {formatLimit(p.limits[l.key], l.unit)}
        {l.key === 'bandwidthGB' || l.key === 'liveHours' ? (
          <span className="text-text-muted"> /mo</span>
        ) : null}
      </span>
    ),
  }));
}

export function PlansTab({
  catalog,
  kind,
  period,
  onPeriod,
  onBuy,
}: {
  catalog: Catalog;
  kind: 'vod' | 'live';
  period: Period;
  onPeriod: (p: Period) => void;
  onBuy: Buy;
}) {
  const section = catalog[kind];
  const currency = catalog.currency;
  const columns: Column<CatalogPlan>[] = [
    {
      key: 'plan',
      header: 'Plan',
      render: (p) => (
        <div>
          <span className="flex flex-wrap items-center gap-2 font-semibold text-text">
            {p.name}
            {p.current ? <Badge tone="primary" label="Current" /> : null}
            {p.highlighted && !p.current ? <Badge tone="accent" label="Popular" /> : null}
          </span>
          <span className="text-xs text-text-muted">{p.tagline}</span>
        </div>
      ),
    },
    ...limitColumns(section),
    {
      key: 'seats',
      header: 'Seats',
      width: 80,
      render: (p) => <span className="tabular-nums">{formatLimit(p.limits.seats, 'seats')}</span>,
    },
    {
      key: 'price',
      header: period === 'yearly' ? 'Price per year' : 'Price per quarter',
      align: 'right',
      render: (p) => {
        const amount = p.prices[period];
        return amount === null ? (
          <span className="text-text-muted">Custom</span>
        ) : (
          <span className="font-semibold tabular-nums text-text">
            {formatMoney(amount, currency)}
          </span>
        );
      },
    },
    {
      key: 'buy',
      header: <span className="sr-only">Buy</span>,
      align: 'right',
      width: 140,
      render: (p) =>
        p.prices[period] === null ? (
          <Button size="sm" variant="outline" href={`${SITE_URL}/contact/?topic=sales`}>
            Contact sales
          </Button>
        ) : (
          <Button
            size="sm"
            variant={p.current ? 'outline' : 'primary'}
            aria-label={`${p.current ? 'Renew' : 'Buy'} ${p.name} (${period})`}
            onClick={() =>
              onBuy(
                { type: 'plan', catalog: kind, plan_id: p.id, period },
                `${p.current ? 'Renew' : 'Buy'} ${p.name}`,
              )
            }
          >
            {p.current ? 'Renew' : 'Buy'}
          </Button>
        ),
    },
  ];

  return (
    <div className="grid gap-6">
      <Card padding="none" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-3">
          <div>
            <h2 className="font-heading text-h4 text-text">{section.title}</h2>
            <p className="text-sm text-text-muted">
              Plans start when the invoice is paid. Renewing adds time from your current end date.
            </p>
          </div>
          <PeriodToggle catalog={catalog} value={period} onChange={onPeriod} />
        </div>
        <DataTable
          caption={kind === 'live' ? 'Live plans' : 'Video hosting plans'}
          columns={columns}
          rows={section.plans}
          getRowId={(p) => p.id}
          empty={{ title: 'No plans to show', compact: true }}
        />
      </Card>

      {section.lite ? (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                {section.lite.name}
                <Badge tone="neutral" label={`${section.lite.days} days`} />
              </span>
            }
            description={`${section.lite.tagline}. ${section.lite.note}`}
            action={
              <Button
                size="sm"
                variant="outline"
                disabled={!section.lite.available}
                title={section.lite.available ? undefined : 'Only without a paid plan in force'}
                onClick={() =>
                  section.lite &&
                  onBuy(
                    { type: 'plan', catalog: kind, plan_id: section.lite.id, period: 'lite' },
                    `Buy the ${section.lite.name} pass`,
                  )
                }
              >
                Buy for {formatMoney(section.lite.price, currency)}
              </Button>
            }
          />
          <p className="text-sm text-text-muted">
            {formatLimit(section.lite.limits.bandwidthGB)} bandwidth a month,{' '}
            {formatLimit(section.lite.limits.storageGB)} storage, {section.lite.limits.seats} seat.
            {section.lite.available ? '' : ' Available when no paid plan is in force.'}
          </p>
        </Card>
      ) : null}

      {kind === 'vod' ? <TopUps catalog={catalog} onBuy={onBuy} /> : null}
    </div>
  );
}

function TopUps({ catalog, onBuy }: { catalog: Catalog; onBuy: Buy }) {
  const packs = catalog.topups.packs;
  return (
    <Card>
      <CardHeader title="Top-up packs" description={catalog.topups.summary} />
      {packs.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {packs.map((pack) => (
            <li
              key={pack.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-border p-4"
            >
              <div>
                <p className="font-semibold text-text">
                  {formatLimit(pack.gb)} {pack.kind === 'bandwidth' ? 'bandwidth' : 'storage'}
                </p>
                <p className="text-xs text-text-muted">
                  {pack.available ? pack.description : pack.reason}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold tabular-nums">
                  {pack.price !== null ? formatMoney(pack.price, catalog.currency) : '—'}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!pack.available}
                  aria-label={`Buy ${pack.gb} GB ${pack.kind} pack`}
                  onClick={() =>
                    onBuy(
                      { type: 'topup', catalog: 'vod', pack_id: pack.id },
                      `Buy ${formatLimit(pack.gb)} of ${pack.kind}`,
                    )
                  }
                >
                  Buy
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact title="No top-up packs" description="Contact sales to add capacity." />
      )}
      <p className="mt-4 text-xs text-text-muted">{catalog.usage_policy.summary}</p>
    </Card>
  );
}
