import ConstructionRounded from '@mui/icons-material/ConstructionRounded';
import { EmptyState } from '@vaultstream/ui';

import { PageHeader } from '../components/PageHeader';

/** Navigation targets whose pages are built in later phases. */
export function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={<ConstructionRounded />} title="Coming soon" description={description} />
    </>
  );
}

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState
        title="Nothing here"
        description="The page you asked for does not exist. Use the navigation to find your way back."
      />
    </>
  );
}
