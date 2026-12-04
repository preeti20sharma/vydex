import { CaptionGenerator } from '@/components/tools/captions/CaptionGenerator';
import { ToolPage } from '@/components/tools/ToolPage';
import { metadataFor, toolPath } from '@/lib/routes';

export const metadata = metadataFor(toolPath('caption-generator'));

export default function CaptionGeneratorPage() {
  return (
    <ToolPage slug="caption-generator">
      <CaptionGenerator />
    </ToolPage>
  );
}
