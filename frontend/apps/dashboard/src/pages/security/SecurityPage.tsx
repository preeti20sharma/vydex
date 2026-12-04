/**
 * Account security: the account-wide domain whitelist, country and IP rules, iOS/Safari playback
 * (FairPlay) and advanced switches. Needs Manage security. The tab lives in `?tab=`.
 */
import Alert from '@mui/material/Alert';
import { ErrorState, SkeletonText, Tabs, TabPanel } from '@vaultstream/ui';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { PageHeader } from '../../components/PageHeader';
import { useSecuritySettings, type SecuritySettings } from '../../lib/analytics';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { DocsLink } from '../developers/shared';
import { AdvancedTab, FairPlayTab } from './PlaybackTabs';
import { GeoTab, WhitelistTab } from './RulesTabs';

const TABS = [
  { value: 'domains', label: 'Domain whitelist' },
  { value: 'geo', label: 'Countries and IPs' },
  { value: 'ios', label: 'iOS/Safari playback' },
  { value: 'advanced', label: 'Advanced' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'security';

function WithSettings({
  query,
  children,
}: {
  query: ReturnType<typeof useSecuritySettings>;
  children: (settings: SecuritySettings) => ReactNode;
}) {
  if (query.isPending) return <SkeletonText lines={6} />;
  if (query.isError || !query.data)
    return <ErrorState description={query.error?.message} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

export function SecurityPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const allowed = can(me, 'manage_security');
  const settings = useSecuritySettings(allowed);
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested) ? (requested as Tab) : 'domains';
  const excluded: unknown = me?.active?.subscription?.excluded_features;
  const fairplayExcluded = Array.isArray(excluded) && excluded.includes('fairplay');

  return (
    <div>
      <PageHeader
        title="Security"
        lede="Rules that apply to every video in this account, on top of each OTP’s own rules."
        action={<DocsLink page="accountSecurity">Security guide</DocsLink>}
      />
      {me && !allowed ? (
        <Alert severity="info">Ask an owner or admin to manage security settings.</Alert>
      ) : (
        <>
          <Tabs
            aria-label="Security sections"
            idPrefix={ID}
            items={TABS.map((t) => ({ value: t.value, label: t.label }))}
            value={tab}
            onChange={(value) => setParams({ tab: value }, { replace: true })}
          />
          <TabPanel idPrefix={ID} value="domains" current={tab}>
            <WithSettings query={settings}>{(s) => <WhitelistTab settings={s} />}</WithSettings>
          </TabPanel>
          <TabPanel idPrefix={ID} value="geo" current={tab}>
            <WithSettings query={settings}>{(s) => <GeoTab settings={s} />}</WithSettings>
          </TabPanel>
          <TabPanel idPrefix={ID} value="ios" current={tab}>
            <FairPlayTab planExcludes={fairplayExcluded} />
          </TabPanel>
          <TabPanel idPrefix={ID} value="advanced" current={tab}>
            <WithSettings query={settings}>{(s) => <AdvancedTab settings={s} />}</WithSettings>
          </TabPanel>
        </>
      )}
    </div>
  );
}
