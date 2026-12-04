import { ToolPage } from '@/components/tools/ToolPage';
import { VideoCompressor } from '@/components/tools/VideoCompressor';
import { metadataFor, toolPath } from '@/lib/routes';

export const metadata = metadataFor(toolPath('video-compressor'));

export default function VideoCompressorPage() {
  return (
    <ToolPage slug="video-compressor">
      <VideoCompressor />
    </ToolPage>
  );
}
