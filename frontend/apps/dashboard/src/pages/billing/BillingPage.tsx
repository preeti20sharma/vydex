/**
 * Billing: the plans in force with usage meters and the overage estimate, then the tabs Buy VOD
 * plans, Buy Live plans and Transaction history. Needs Manage billing (Owner, Admin, Billing).
 * The tab lives in `?tab=`. Overage is never charged automatically.
 */
import Alert from '@mui/material/Alert';
import { ErrorState, SkeletonCard, TabPanel, Tabs } from '@vaultstream/ui';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { PageHeader } from '../../components/PageHeader';
import { useBillingSummary, useCatalog, type Period } from '../../lib/billing';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { CurrentPlans } from './CurrentPlans';
import { HistoryTab } from './HistoryTab';
import { OrderDialog, type PendingOrder } from './OrderDialog';
import { PlansTab } from './PlansTab';

const TABS = [
  { value: 'vod', label: 'Buy VOD plans' },
  { value: 'live', label: 'Buy Live plans' },
  { value: 'history', label: 'Transaction history' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'billing';

export function BillingPage() {
  const { data: me } = useMe();
  const allowed = can(me, 'manage_billing');
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested) ? (requested as Tab) : 'vod';
  const summary = useBillingSummary(allowed);
  const catalog = useCatalog(allowed);
  const [period, setPeriod] = useState<Period>('yearly');
  const [pending, setPending] = useState<PendingOrder | null>(null);
  const setTab = (value: Tab) => setParams({ tab: value }, { replace: true });

  const plans = (kind: 'vod' | 'live') =>
    catalog.isPending ? (
      <SkeletonCard height={320} />
    ) : catalog.isError || !catalog.data ? (
      <ErrorState onRetry={() => void catalog.refetch()} />
    ) : (
      <PlansTab
        catalog={catalog.data}
        kind={kind}
        period={period}
        onPeriod={setPeriod}
        onBuy={(request, label) => setPending({ request, label })}
      />
    );

  return (
    <div>
      <PageHeader
        title="Billing"
        lede="Plans, usage, top-ups and invoices. We warn at 80% and 100% of your allowance and never charge overage automatically."
      />
      {me && !allowed ? (
        <Alert severity="info">
          Ask an owner or a billing member to manage plans, top-ups and invoices.
        </Alert>
      ) : (
        <>
          <CurrentPlans
            query={summary}
            onRenew={(request, label) => setPending({ request, label })}
            onChange={setTab}
            onShowInvoices={() => setTab('history')}
          />
          <div className="mt-8">
            <Tabs
              aria-label="Billing sections"
              idPrefix={ID}
              items={TABS.map((t) => ({ value: t.value, label: t.label }))}
              value={tab}
              onChange={setTab}
            />
            <TabPanel idPrefix={ID} value="vod" current={tab}>
              {plans('vod')}
            </TabPanel>
            <TabPanel idPrefix={ID} value="live" current={tab}>
              {plans('live')}
            </TabPanel>
            <TabPanel idPrefix={ID} value="history" current={tab}>
              <HistoryTab />
            </TabPanel>
          </div>
          <OrderDialog pending={pending} onClose={() => setPending(null)} />
        </>
      )}
    </div>
  );
}
