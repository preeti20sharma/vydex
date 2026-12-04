import { BandwidthCalculator } from '@/components/tools/BandwidthCalculator';
import { ToolPage } from '@/components/tools/ToolPage';
import { pricing } from '@/lib/pricing';
import { metadataFor, toolPath } from '@/lib/routes';
import { planHints } from '@/lib/tools/plans';

export const metadata = metadataFor(toolPath('vod-bandwidth-calculator'));

export default function VodBandwidthCalculatorPage() {
  return (
    <ToolPage slug="vod-bandwidth-calculator">
      <BandwidthCalculator
        mode="vod"
        plans={planHints('vod')}
        pricingPath={pricing.catalogs.vod.path}
      />
    </ToolPage>
  );
}
