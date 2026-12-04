import { CtaBand, SimpleHero } from '@/components/sections/Blocks';
import { Section } from '@/components/sections/Section';
import { ToolGrid } from '@/components/tools/ToolPage';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/tools/');

export default function ToolsPage() {
  return (
    <>
      <SimpleHero
        eyebrow="Free tools"
        title="Free tools for video teams"
        lede="Plan bandwidth, shrink files, caption videos and debug streams. Every tool runs in your browser, needs no account, and never uploads your files."
        crumbs={[{ name: 'Free tools', path: '/tools/' }]}
      />
      <Section label="Tools">
        <ToolGrid />
      </Section>
      <CtaBand
        title="Ready to host the real thing?"
        lede="Upload a video and get adaptive streaming, encryption, a viewer watermark and captions without running any of these tools yourself."
      />
    </>
  );
}
