import { BandwidthCalculator } from '@/components/tools/BandwidthCalculator';
import { ToolPage } from '@/components/tools/ToolPage';
import { pricing } from '@/lib/pricing';
import { metadataFor, toolPath } from '@/lib/routes';
import { planHints } from '@/lib/tools/plans';

export const metadata = metadataFor(toolPath('live-bandwidth-calculator'));

export default function LiveBandwidthCalculatorPage() {
  return (
    <ToolPage slug="live-bandwidth-calculator">
      <BandwidthCalculator
        mode="live"
        plans={planHints('live')}
        pricingPath={pricing.catalogs.live.path}
      />
    </ToolPage>
  );
}
