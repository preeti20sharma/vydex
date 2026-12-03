import type { Meta, StoryObj } from '@storybook/react';

import { Logo, ThemeModeToggle } from '../components/Brand';
import { Button } from '../components/Button';
import { ComparisonTable } from '../components/ComparisonTable';
import { LogoMarquee, PricingCard, Reveal, TestimonialRail } from '../components/Marketing';

const meta: Meta = { title: 'Components/Marketing', tags: ['autodocs'] };
export default meta;

// Placeholder names only: real customer logos are never used.
const logos = [
  'Northwind',
  'Lumen Labs',
  'Orbit Academy',
  'Kestrel',
  'Bluepeak',
  'Quanta Prep',
  'Fieldnote',
  'Arcadia',
].map((name) => ({ name }));

export const Brand: StoryObj = {
  render: () => (
    <div className="flex items-center gap-6">
      <Logo />
      <div className="rounded-xl bg-ink p-3">
        <Logo onInk />
      </div>
      <ThemeModeToggle />
    </div>
  ),
};

export const Marquee: StoryObj = { render: () => <LogoMarquee logos={logos} /> };

export const Testimonials: StoryObj = {
  render: () => (
    <TestimonialRail
      items={[
        {
          quote: 'Shared logins dropped within a week of turning on the watermark.',
          name: 'Priya Raman',
          role: 'Head of Product',
          company: 'Orbit Academy',
        },
        {
          quote: 'We moved 4,000 lessons over a weekend with the API and kept every embed working.',
          name: 'Daniel Ortiz',
          role: 'CTO',
          company: 'Quanta Prep',
        },
        {
          quote: 'The piracy tracker told us exactly which accounts to talk to.',
          name: 'Mei Chen',
          role: 'Operations Lead',
          company: 'Fieldnote',
        },
      ]}
    />
  ),
};

export const Pricing: StoryObj = {
  render: () => (
    <div className="grid max-w-5xl gap-6 md:grid-cols-3">
      <PricingCard
        name="Starter"
        price="$228"
        description="For your first course"
        features={['100 GB bandwidth', '100 GB storage', '2 team seats']}
        cta={
          <Button variant="outline" fullWidth>
            Choose Starter
          </Button>
        }
      />
      <PricingCard
        highlighted
        name="Growth"
        price="$588"
        description="For growing academies"
        features={['300 GB bandwidth', '300 GB storage', 'Piracy tracker', '5 team seats']}
        cta={<Button fullWidth>Choose Growth</Button>}
      />
      <PricingCard
        name="Enterprise"
        price={null}
        description="Custom volumes and SLAs"
        features={['Volume pricing', 'Dedicated support', 'SSO']}
        cta={
          <Button variant="outline" fullWidth>
            Talk to sales
          </Button>
        }
        footnote="Prices exclude taxes."
      />
    </div>
  ),
};

export const Comparison: StoryObj = {
  render: () => (
    <ComparisonTable
      caption="Plan comparison"
      columns={[
        { key: 'starter', label: 'Starter', sublabel: '$228/yr' },
        { key: 'growth', label: 'Growth', sublabel: '$588/yr', highlighted: true },
        { key: 'scale', label: 'Scale', sublabel: '$1,428/yr' },
      ]}
      sections={[
        {
          title: 'Usage',
          rows: [
            {
              key: 'bw',
              label: 'Bandwidth',
              tooltip: 'Data delivered to viewers per year.',
              values: { starter: '100 GB', growth: '300 GB', scale: '800 GB' },
            },
            {
              key: 'st',
              label: 'Storage',
              tooltip: 'Includes every rendition, about 2 to 4 times the source size.',
              values: { starter: '100 GB', growth: '300 GB', scale: '750 GB' },
            },
          ],
        },
        {
          title: 'Security',
          rows: [
            {
              key: 'drm',
              label: 'Multi-DRM',
              tooltip: 'Widevine, FairPlay and PlayReady.',
              values: { starter: true, growth: true, scale: true },
            },
            {
              key: 'pt',
              label: 'Piracy tracker',
              values: { starter: false, growth: true, scale: true },
            },
          ],
        },
      ]}
    />
  ),
};

export const FadeUp: StoryObj = {
  render: () => (
    <div className="flex flex-col gap-4">
      {[0, 1, 2].map((i) => (
        <Reveal key={i} delayMs={i * 80}>
          <div className="rounded-[20px] border border-border bg-card p-6">
            Reveal block {i + 1}
          </div>
        </Reveal>
      ))}
    </div>
  ),
};
