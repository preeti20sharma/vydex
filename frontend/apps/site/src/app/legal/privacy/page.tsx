import { LegalPage } from '@/components/LegalPage';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/legal/privacy/');

export default function PrivacyPage() {
  return <LegalPage id="privacy" />;
}
