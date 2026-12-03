import ClosedCaptionRounded from '@mui/icons-material/ClosedCaptionRounded';
import LiveTvRounded from '@mui/icons-material/LiveTvRounded';
import PublicRounded from '@mui/icons-material/PublicRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import TravelExploreRounded from '@mui/icons-material/TravelExploreRounded';
import WaterDropRounded from '@mui/icons-material/WaterDropRounded';
import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';

import { Accordion } from '../components/Accordion';
import { BentoTile } from '../components/BentoTile';
import { Button } from '../components/Button';
import { Card, CardHeader } from '../components/Card';
import { Dialog, Drawer, Sheet } from '../components/Overlays';
import { StatTile } from '../components/StatTile';
import { TabPanel, Tabs } from '../components/Tabs';

const meta: Meta = { title: 'Components/Layout', tags: ['autodocs'] };
export default meta;

export const Cards: StoryObj = {
  render: () => (
    <div className="grid max-w-3xl gap-4 md:grid-cols-2">
      <Card>
        <CardHeader
          title="Domain whitelist"
          description="Videos only play on these sites."
          action={
            <Button size="sm" variant="outline">
              Edit
            </Button>
          }
        />
        <p className="text-sm text-text-muted">academy.example.com, learn.example.com</p>
      </Card>
      <Card interactive>
        <CardHeader title="Interactive card" description="Lifts 2 px on hover." />
      </Card>
    </div>
  ),
};

export const BentoGrid: StoryObj = {
  render: () => (
    <div className="grid auto-rows-[minmax(200px,auto)] grid-cols-1 gap-4 md:grid-cols-4">
      <BentoTile
        size="lg"
        surface="ink"
        icon={<ShieldRounded />}
        title="Multi-DRM encryption"
        description="Widevine, FairPlay and PlayReady with keys that never touch the page."
      />
      <BentoTile
        size="md"
        icon={<WaterDropRounded />}
        title="Dynamic watermark"
        description="Each viewer's name, email and IP drift across the frame."
      />
      <BentoTile
        icon={<TravelExploreRounded />}
        title="Piracy tracker"
        description="Flag shared logins and blocked sessions."
      />
      <BentoTile
        icon={<LiveTvRounded />}
        title="Live streaming"
        description="RTMP and SRT ingest with DVR."
      />
      <BentoTile
        icon={<ClosedCaptionRounded />}
        title="AI captions"
        description="English captions generated on upload."
      />
      <BentoTile
        icon={<PublicRounded />}
        title="Global CDN"
        description="Signed URLs on a multi-CDN edge."
        href="#"
      />
    </div>
  ),
};

export const MetricBand: StoryObj = {
  render: () => (
    <div className="grid gap-8 rounded-[20px] bg-ink p-10 sm:grid-cols-3">
      <StatTile onInk value={2400000} compact suffix="+" label="Videos secured" align="center" />
      <StatTile
        onInk
        value={98.7}
        decimals={1}
        suffix="%"
        label="Download attempts blocked"
        align="center"
      />
      <StatTile onInk value={120} suffix="+" label="Countries served" align="center" />
    </div>
  ),
};

export const TabsAndPanels: StoryObj = {
  render: function Render() {
    const [tab, setTab] = useState('settings');
    return (
      <div className="max-w-2xl">
        <Tabs
          idPrefix="video"
          aria-label="Video settings"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'settings', label: 'Settings' },
            { value: 'subtitles', label: 'Subtitles' },
            { value: 'files', label: 'Files' },
            { value: 'security', label: 'Security' },
            { value: 'chapters', label: 'Chapters' },
          ]}
        />
        {['settings', 'subtitles', 'files', 'security', 'chapters'].map((v) => (
          <TabPanel key={v} idPrefix="video" value={v} current={tab}>
            <p className="text-sm text-text-muted">The {v} panel.</p>
          </TabPanel>
        ))}
      </div>
    );
  },
};

export const FaqAccordion: StoryObj = {
  render: () => (
    <div className="max-w-2xl">
      <Accordion
        items={[
          {
            id: 'q1',
            title: 'Can viewers download my videos?',
            content:
              'No. Segments are encrypted and keys are only released to a valid playback session.',
          },
          {
            id: 'q2',
            title: 'Is a credit card needed for the trial?',
            content: 'No. The 30-day trial needs only an email address.',
          },
          {
            id: 'q3',
            title: 'What happens if I exceed my bandwidth?',
            content: 'We warn you at 80% and 100%. Overage is never charged automatically.',
          },
        ]}
      />
    </div>
  ),
};

export const Overlays: StoryObj = {
  render: function Render() {
    const [open, setOpen] = useState<'dialog' | 'drawer' | 'sheet' | null>(null);
    const close = () => setOpen(null);
    return (
      <div className="flex gap-2">
        <Button onClick={() => setOpen('dialog')}>Dialog</Button>
        <Button variant="outline" onClick={() => setOpen('drawer')}>
          Drawer
        </Button>
        <Button variant="ghost" onClick={() => setOpen('sheet')}>
          Sheet
        </Button>
        <Dialog
          open={open === 'dialog'}
          onClose={close}
          title="Delete 3 videos?"
          description="They move to Trash and stop playing at once. You can restore them for 7 days."
          actions={
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={close}>
                Delete
              </Button>
            </>
          }
        />
        <Drawer
          open={open === 'drawer'}
          onClose={close}
          title="Lesson 4: Encryption basics"
          description="ID 7f3c9e2a"
          actions={<Button onClick={close}>Done</Button>}
        >
          <p className="text-sm text-text-muted">Video details stay beside the list.</p>
        </Drawer>
        <Sheet open={open === 'sheet'} onClose={close} title="Menu">
          <p className="text-sm text-text-muted">Mobile navigation lives here.</p>
        </Sheet>
      </div>
    );
  },
};
