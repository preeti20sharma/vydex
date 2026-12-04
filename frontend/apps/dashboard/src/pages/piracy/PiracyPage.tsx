/**
 * Piracy tracker: viewers ranked by risk with a drill-down timeline, the blocks list, the scoring
 * rules and the watch-time rules. The tab lives in `?tab=`.
 */
import Alert from '@mui/material/Alert';
import { Tabs, TabPanel } from '@vaultstream/ui';
import { useSearchParams } from 'react-router';

import { PageHeader } from '../../components/PageHeader';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { DocsLink } from '../developers/shared';
import { BlocksTab } from './BlocksTab';
import { RulesTab } from './RulesTab';
import { ViewersTab } from './ViewersTab';
import { WatchRulesTab } from './WatchRulesTab';

const TABS = [
  { value: 'viewers', label: 'Viewers' },
  { value: 'blocks', label: 'Blocks' },
  { value: 'rules', label: 'Rules' },
  { value: 'watch-rules', label: 'Watch-time rules' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'piracy';

export function PiracyPage() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested) ? (requested as Tab) : 'viewers';
  const canManage = can(me, 'manage_security');

  if (me && !can(me, 'view_analytics')) {
    return (
      <>
        <PageHeader title="Piracy tracker" />
        <Alert severity="info">Ask an owner or admin for access to analytics.</Alert>
      </>
    );
  }

  return (
    <div>
      <PageHeader
        title="Piracy tracker"
        lede="Viewers whose playback looks like sharing, recording or ripping, ranked by severity over the last 30 days."
        action={<DocsLink page="piracy">How scoring works</DocsLink>}
      />
      <Tabs
        aria-label="Piracy tracker sections"
        idPrefix={ID}
        items={TABS.map((t) => ({ value: t.value, label: t.label }))}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
      />
      <TabPanel idPrefix={ID} value="viewers" current={tab}>
        <ViewersTab canManage={canManage} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="blocks" current={tab}>
        <BlocksTab canManage={canManage} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="rules" current={tab}>
        <RulesTab canManage={canManage} />
      </TabPanel>
      <TabPanel idPrefix={ID} value="watch-rules" current={tab}>
        <WatchRulesTab canManage={canManage} />
      </TabPanel>
    </div>
  );
}
