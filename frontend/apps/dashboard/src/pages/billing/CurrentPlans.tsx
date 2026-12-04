/** The plans in force: validity, usage meters at 80 % / 100 %, and the overage estimate. */
import Alert from '@mui/material/Alert';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  SkeletonCard,
  UsageMeter,
  formatBytes,
} from '@vaultstream/ui';

import {
  formatMoney,
  type BillingSubscription,
  type BillingSummary,
  type Meter,
  type OrderRequest,
} from '../../lib/billing';
import { longDate } from '../../lib/format';

const HOUR = 3600;

function formatHoursValue(seconds: number): string {
  const hours = seconds / HOUR;
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: hours < 10 ? 1 : 0 }).format(hours)} h`;
}

function meterCaption(meter: Meter): string {
  const parts: string[] = [];
  if (meter.period_end) parts.push(`Resets ${longDate(meter.period_end)}`);
  if (meter.topup > 0) parts.push(`includes ${formatBytes(meter.topup)} from top-up packs`);
  if (meter.level === 'exceeded')
    parts.push(meter.key === 'storage' ? 'uploads are paused' : 'over the allowance');
  else if (meter.level === 'warning') parts.push(`${Math.round(meter.percent ?? 0)}% used`);
  return parts.join(' · ');
}

function PlanMeter({ meter }: { meter: Meter }) {
  const format = meter.unit === 'seconds' ? formatHoursValue : formatBytes;
  if (meter.limit === null) {
    return (
      <p className="text-sm text-text-muted">
        {meter.label}: {format(meter.used)} (no limit)
      </p>
    );
  }
  return (
    <UsageMeter
      label={meter.label}
      used={meter.used}
      total={meter.limit}
      format={format}
      caption={meterCaption(meter)}
    />
  );
}

function OverageNote({ sub }: { sub: BillingSubscription }) {
  const overage = sub.overage;
  if (!overage) return null;
  const now = overage.amount;
  const projected = overage.projected_amount;
  if (now <= 0 && projected <= 0) {
    return (
      <p className="text-xs text-text-muted">
        Overage estimate: {formatMoney(0, overage.currency)}. You are inside your allowance.
      </p>
    );
  }
  return (
    <Alert severity={now > 0 ? 'warning' : 'info'} className="text-sm">
      <span className="font-semibold">
        Overage estimate: {formatMoney(now, overage.currency)} so far
        {projected > now ? `, about ${formatMoney(projected, overage.currency)} by month end` : ''}.
      </span>{' '}
      {overage.note}
      <ul className="mt-1 list-disc pl-5">
        {overage.lines
          .filter((l) => l.projected_over > 0 || l.over > 0)
          .map((l) => (
            <li key={l.key}>
              {l.label}: {l.over} {l.key === 'live_hours' ? 'h' : 'GB'} over
              {l.rate !== null ? ` at ${formatMoney(l.rate, overage.currency)}` : ''}
            </li>
          ))}
      </ul>
    </Alert>
  );
}

function statusBadge(sub: BillingSubscription) {
  if (!sub.is_current) return <Badge tone="danger" label="Ended" />;
  if (sub.is_trial) return <Badge tone="accent" label="Trial" />;
  if (sub.days_left <= 7) return <Badge tone="warning" label="Ends soon" />;
  return <Badge tone="success" label="Active" />;
}

function PlanCard({
  sub,
  onRenew,
  onChange,
}: {
  sub: BillingSubscription;
  onRenew: (request: OrderRequest, label: string) => void;
  onChange: () => void;
}) {
  const kind = sub.kind === 'live' ? 'Live streaming' : 'Video hosting';
  const until = longDate(sub.expires_at.slice(0, 10));
  const renewable =
    !sub.is_trial &&
    sub.plan_id !== 'lite' &&
    (sub.billing_period === 'quarterly' || sub.billing_period === 'yearly');
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {sub.plan_name}
            {statusBadge(sub)}
          </span>
        }
        description={
          sub.is_current
            ? `${kind} · valid until ${until} (${sub.days_left} ${sub.days_left === 1 ? 'day' : 'days'} left)`
            : `${kind} · ended on ${until}`
        }
        action={
          <div className="flex gap-2">
            {renewable ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  onRenew(
                    {
                      type: 'plan',
                      catalog: sub.kind,
                      plan_id: sub.plan_id,
                      period: sub.billing_period as 'quarterly' | 'yearly',
                    },
                    `Renew ${sub.plan_name}`,
                  )
                }
              >
                Renew
              </Button>
            ) : null}
            <Button size="sm" variant={sub.is_current ? 'ghost' : 'primary'} onClick={onChange}>
              {sub.is_trial || !sub.is_current ? 'Choose a plan' : 'Change plan'}
            </Button>
          </div>
        }
      />
      {sub.meters.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {sub.meters.map((m) => (
            <PlanMeter key={m.key} meter={m} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-text-muted">
          {sub.is_current ? 'No usage yet.' : 'Choose a plan to start playback again.'}
        </p>
      )}
      <div className="mt-4">
        <OverageNote sub={sub} />
      </div>
    </Card>
  );
}

export function CurrentPlans({
  query,
  onRenew,
  onChange,
  onShowInvoices,
}: {
  query: { data?: BillingSummary; isPending: boolean; isError: boolean; refetch: () => unknown };
  onRenew: (request: OrderRequest, label: string) => void;
  onChange: (kind: 'vod' | 'live') => void;
  onShowInvoices: () => void;
}) {
  if (query.isPending) return <SkeletonCard height={220} />;
  if (query.isError || !query.data) return <ErrorState onRetry={() => void query.refetch()} />;
  const { subscriptions, warnings, open_invoices: open } = query.data;
  return (
    <section aria-label="Current plans" className="grid gap-4">
      {warnings.map((w) => (
        <Alert key={w.metric} severity={w.level === 'exceeded' ? 'error' : 'warning'}>
          {w.message}
        </Alert>
      ))}
      {open > 0 ? (
        <Alert
          severity="info"
          action={
            <Button size="sm" variant="ghost" onClick={onShowInvoices}>
              See invoices
            </Button>
          }
        >
          {open === 1 ? 'One invoice is' : `${open} invoices are`} awaiting payment. Orders activate
          when the payment arrives.
        </Alert>
      ) : null}
      {subscriptions.length ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {subscriptions.map((s) => (
            <PlanCard
              key={s.id}
              sub={s}
              onRenew={onRenew}
              onChange={() => onChange(s.kind === 'live' ? 'live' : 'vod')}
            />
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            compact
            title="No plan yet"
            description="Choose a plan below. Videos play and uploads work while a plan is in force."
          />
        </Card>
      )}
    </section>
  );
}
