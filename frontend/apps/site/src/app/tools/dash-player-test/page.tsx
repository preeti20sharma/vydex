import { DashPlayerTest } from '@/components/tools/player/StreamTests';
import { ToolPage } from '@/components/tools/ToolPage';
import { sampleStreams } from '@/content/tools';
import { metadataFor, toolPath } from '@/lib/routes';

export const metadata = metadataFor(toolPath('dash-player-test'));

export default function DashPlayerTestPage() {
  return (
    <ToolPage slug="dash-player-test">
      <DashPlayerTest samples={sampleStreams.dash} />
    </ToolPage>
  );
}
