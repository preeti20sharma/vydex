import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

// Generated from static/openapi-public.yml by `pnpm run api` (docusaurus-plugin-openapi-docs).
import apiSidebar from './docs/api/sidebar';

// The overview page's id comes from the spec's title; look it up rather than repeat it.
const apiOverview =
  (apiSidebar as { type: string; id?: string }[]).find((item) => item.type === 'doc')?.id ?? '';

const sidebars: SidebarsConfig = {
  docs: [
    {
      type: 'category',
      label: 'Get started',
      collapsible: false,
      items: ['intro', 'quickstart', 'authentication', 'playback-flow'],
    },
    {
      type: 'category',
      label: 'Guides',
      collapsible: false,
      items: [
        'uploading',
        'otp-and-policies',
        'live-streaming',
        'account-security',
        'drm',
        'analytics',
        'piracy-protection',
        'webhooks',
        'rate-limits-and-idempotency',
        'errors',
      ],
    },
    {
      type: 'category',
      label: 'Player',
      collapsible: false,
      items: ['player-parameters', 'player-sdk', 'captions-and-chapters'],
    },
    {
      type: 'category',
      label: 'Integrations',
      collapsible: false,
      items: ['wordpress', 'lms', 'mobile-sdks'],
    },
    {
      type: 'category',
      label: 'Reference',
      collapsible: false,
      items: [{ type: 'ref', id: apiOverview, label: 'API reference' }],
    },
  ],
  api: apiSidebar,
};

export default sidebars;
