import { LegalPage } from '@/components/LegalPage';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/legal/terms/');

export default function TermsPage() {
  return <LegalPage id="terms" />;
}
