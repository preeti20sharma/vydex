import { TabPanel, Tabs } from '@vaultstream/ui';
import { useSearchParams } from 'react-router';

import { PageHeader } from '../components/PageHeader';
import { useMe } from '../lib/queries';
import { DataSettings } from './settings/DataSettings';
import { OrganizationSettings } from './settings/OrganizationSettings';
import { SecuritySettings } from './settings/SecuritySettings';

type Tab = 'organization' | 'security';

export function SettingsPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'security' ? 'security' : 'organization';
  if (!me) return null;

  return (
    <>
      <PageHeader
        title="Settings"
        lede="Your organization's profile and data, and your own sign-in security."
      />
      <Tabs<Tab>
        idPrefix="settings"
        aria-label="Settings sections"
        value={tab}
        onChange={(value) =>
          setParams(value === 'organization' ? {} : { tab: value }, { replace: true })
        }
        items={[
          { value: 'organization', label: 'Organization' },
          { value: 'security', label: 'Sign-in and security' },
        ]}
      />
      <div className="mt-6">
        <TabPanel idPrefix="settings" value="organization" current={tab}>
          <div className="grid gap-6">
            <OrganizationSettings me={me} />
            <DataSettings me={me} />
          </div>
        </TabPanel>
        <TabPanel idPrefix="settings" value="security" current={tab}>
          <SecuritySettings />
        </TabPanel>
      </div>
    </>
  );
}
