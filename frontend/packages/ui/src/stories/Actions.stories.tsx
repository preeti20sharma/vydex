import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import VpnKeyRounded from '@mui/icons-material/VpnKeyRounded';
import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';

import { Badge } from '../components/Badge';
import { Button, type ButtonVariant } from '../components/Button';
import { DropdownMenu, MegaMenu } from '../components/Menus';
import { SegmentedControl } from '../components/SegmentedControl';
import { useToast } from '../components/Toast';
import { Chip, Tooltip } from '../index';

const meta: Meta<typeof Button> = {
  title: 'Components/Actions',
  component: Button,
  tags: ['autodocs'],
  args: {
    children: 'Start free trial',
    variant: 'primary',
    size: 'md',
    loading: false,
    disabled: false,
  },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['primary', 'secondary', 'outline', 'ghost', 'destructive'],
    },
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
  },
};
export default meta;
type Story = StoryObj<typeof Button>;

export const Playground: Story = {};

export const AllButtons: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(['sm', 'md', 'lg'] as const).map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-3">
          {(['primary', 'secondary', 'outline', 'ghost', 'destructive'] as ButtonVariant[]).map(
            (v) => (
              <Button key={v} variant={v} size={size}>
                {v}
              </Button>
            ),
          )}
          <Button size={size} loading>
            Saving
          </Button>
        </div>
      ))}
    </div>
  ),
};

export const BadgesAndChips: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Badge tone="success" dot label="Ready" />
        <Badge tone="primary" dot label="Processing 42%" />
        <Badge tone="neutral" label="Queued" />
        <Badge tone="danger" label="Failed" />
        <Badge tone="danger" appearance="solid" label="High" />
        <Badge tone="warning" label="Medium" />
        <Badge tone="neutral" appearance="outline" label="Low" />
        <Badge tone="accent" appearance="solid" label="Most popular" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip label="lesson-1" onDelete={() => {}} />
        <Chip label="course-a" variant="outlined" onDelete={() => {}} />
        <Tooltip title="Encrypted with AES-128. Upgrade to multi-DRM for Widevine and FairPlay.">
          <Chip icon={<ShieldRounded />} label="Encrypted" color="primary" variant="outlined" />
        </Tooltip>
      </div>
    </div>
  ),
};

export const Segmented: Story = {
  render: function Render() {
    const [period, setPeriod] = useState<'quarterly' | 'yearly'>('yearly');
    return (
      <SegmentedControl
        aria-label="Billing period"
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'yearly', label: 'Yearly', hint: 'Save 20%' },
        ]}
      />
    );
  },
};

export const Menus: Story = {
  render: () => (
    <div className="flex items-start gap-8">
      <MegaMenu
        label="Product"
        sections={[
          {
            heading: 'Protect',
            links: [
              {
                title: 'DRM encryption',
                description: 'Widevine, FairPlay and PlayReady',
                href: '#',
                icon: <ShieldRounded fontSize="small" />,
              },
              {
                title: 'Dynamic watermark',
                description: 'Viewer name, email and IP on screen',
                href: '#',
                icon: <VpnKeyRounded fontSize="small" />,
              },
            ],
          },
          {
            heading: 'Build',
            links: [
              { title: 'Video API', description: 'Upload, OTP and webhooks', href: '#' },
              { title: 'Player SDKs', description: 'Web, Android, iOS, Flutter', href: '#' },
            ],
          },
        ]}
      />
      <DropdownMenu
        header={
          <div>
            <p className="text-sm font-semibold">Demo Academy</p>
            <Badge tone="primary" label="Growth plan" />
          </div>
        }
        trigger={(props) => (
          <Button variant="outline" {...props}>
            Account
          </Button>
        )}
        items={[
          {
            key: '2fa',
            label: 'Two-factor authentication',
            icon: <VpnKeyRounded fontSize="small" />,
          },
          {
            key: 'delete',
            label: 'Delete video',
            icon: <DeleteOutlineRounded fontSize="small" />,
            danger: true,
          },
          {
            key: 'out',
            label: 'Sign out',
            icon: <LogoutRounded fontSize="small" />,
            separated: true,
          },
        ]}
      />
    </div>
  ),
};

export const Toasts: Story = {
  render: function Render() {
    const toast = useToast();
    return (
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => toast.saved()}>Autosave</Button>
        <Button variant="outline" onClick={() => toast.success('API key created')}>
          Success
        </Button>
        <Button
          variant="destructive"
          onClick={() => toast.error('Upload failed. Retrying in 10 s.')}
        >
          Error
        </Button>
      </div>
    );
  },
};
