import { PricingView } from '@/components/pricing/PricingView';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/pricing/streaming/');

export default function StreamingPricingPage() {
  return <PricingView id="streaming" />;
}
