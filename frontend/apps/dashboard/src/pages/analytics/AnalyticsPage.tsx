/**
 * Analytics: one tab per report, all sharing the date range, folder, video and userId filters.
 * The tab and filters live in the query string (`?tab=views&folder=3&start=...`).
 */
import Alert from '@mui/material/Alert';
import { Tabs, TabPanel } from '@vaultstream/ui';

import { PageHeader } from '../../components/PageHeader';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { DocsLink } from '../developers/shared';
import { BlockedTab, DevicesTab, WatchTimeTab } from './AudienceTabs';
import { FilterBar } from './FilterBar';
import { TABS, useAnalyticsParams } from './params';
import { BandwidthTab, VideoUsageTab, ViewsTab } from './UsageTabs';
import { VideoTab } from './VideoTab';

const ID = 'analytics';

export function AnalyticsPage() {
  const { data: me } = useMe();
  const { tab, filters, update } = useAnalyticsParams();

  if (me && !can(me, 'view_analytics')) {
    return (
      <>
        <PageHeader title="Analytics" />
        <Alert severity="info">Ask an owner or admin for access to analytics.</Alert>
      </>
    );
  }

  return (
    <div>
      <PageHeader
        title="Analytics"
        lede="Views, watch time, bandwidth and devices. Days are UTC; numbers update within a minute."
        action={<DocsLink page="analytics">Analytics guide</DocsLink>}
      />
      <div className="mb-6">
        <FilterBar showVideo={tab !== 'video'} />
      </div>
      <Tabs
        aria-label="Analytics reports"
        idPrefix={ID}
        items={TABS.map((t) => ({ value: t.value, label: t.label }))}
        value={tab}
        onChange={(value) => update({ tab: value })}
      />
      <TabPanel idPrefix={ID} value="bandwidth" current={tab}>
        <BandwidthTab filters={filters} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="videos" current={tab}>
        <VideoUsageTab
          filters={filters}
          onOpenVideo={(id) => update({ tab: 'video', video: id })}
        />
      </TabPanel>
      <TabPanel idPrefix={ID} value="views" current={tab}>
        <ViewsTab filters={filters} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="video" current={tab}>
        <VideoTab filters={filters} onPick={(id) => update({ video: id })} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="watch-time" current={tab}>
        <WatchTimeTab filters={filters} onPickUser={(id) => update({ user_id: id })} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="devices" current={tab}>
        <DevicesTab filters={filters} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="blocked" current={tab}>
        <BlockedTab filters={filters} />
      </TabPanel>
    </div>
  );
}
