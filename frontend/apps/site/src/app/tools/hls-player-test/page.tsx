import { HlsPlayerTest } from '@/components/tools/player/StreamTests';
import { ToolPage } from '@/components/tools/ToolPage';
import { sampleStreams } from '@/content/tools';
import { metadataFor, toolPath } from '@/lib/routes';

export const metadata = metadataFor(toolPath('hls-player-test'));

export default function HlsPlayerTestPage() {
  return (
    <ToolPage slug="hls-player-test">
      <HlsPlayerTest samples={sampleStreams.hls} />
    </ToolPage>
  );
}
