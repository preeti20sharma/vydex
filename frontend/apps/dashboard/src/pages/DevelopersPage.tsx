/**
 * Developers: API keys, webhooks (with the delivery log), security policies and API usage, one
 * tab each. The tab lives in `?tab=` so links and reloads land on it.
 */
import Alert from '@mui/material/Alert';
import { Tabs, TabPanel } from '@vaultstream/ui';
import { useSearchParams } from 'react-router';

import { PageHeader } from '../components/PageHeader';
import { can } from '../lib/permissions';
import { useMe } from '../lib/queries';
import { ApiKeysTab } from './developers/ApiKeysTab';
import { PoliciesTab } from './developers/PoliciesTab';
import { DocsLink } from './developers/shared';
import { UsageTab } from './developers/UsageTab';
import { WebhooksTab } from './developers/WebhooksTab';

const TABS = [
  { value: 'keys', label: 'API keys' },
  { value: 'webhooks', label: 'Webhooks' },
  { value: 'policies', label: 'Policies' },
  { value: 'usage', label: 'Usage' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'developers';

function NoAccess() {
  return <Alert severity="info">Ask an owner or admin to manage API keys and webhooks.</Alert>;
}

export function DevelopersPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const manage = can(me, 'manage_developers');
  const viewPolicies = can(me, 'view_content') || can(me, 'manage_security');
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested)
    ? (requested as Tab)
    : !manage && viewPolicies
      ? 'policies'
      : 'keys';

  return (
    <div>
      <PageHeader
        title="Developers"
        lede="API keys, webhooks and reusable playback policies for your own servers."
        action={<DocsLink page="quickstart">Developer docs</DocsLink>}
      />
      <Tabs
        aria-label="Developers sections"
        idPrefix={ID}
        items={TABS.map((t) => ({ value: t.value, label: t.label }))}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
      />
      <TabPanel idPrefix={ID} value="keys" current={tab}>
        {manage ? <ApiKeysTab /> : <NoAccess />}
      </TabPanel>
      <TabPanel idPrefix={ID} value="webhooks" current={tab}>
        {manage ? <WebhooksTab /> : <NoAccess />}
      </TabPanel>
      <TabPanel idPrefix={ID} value="policies" current={tab}>
        {viewPolicies ? (
          <PoliciesTab canEdit={can(me, 'manage_security')} />
        ) : (
          <Alert severity="info">Ask an owner or admin for access to policies.</Alert>
        )}
      </TabPanel>
      <TabPanel idPrefix={ID} value="usage" current={tab}>
        {manage ? <UsageTab /> : <NoAccess />}
      </TabPanel>
    </div>
  );
}
