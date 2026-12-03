import { PricingView } from '@/components/pricing/PricingView';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/pricing/live/');

export default function LivePricingPage() {
  return <PricingView id="live" />;
}
