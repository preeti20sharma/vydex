import { PricingView } from '@/components/pricing/PricingView';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/pricing/');

export default function PricingPage() {
  return <PricingView id="vod" />;
}
