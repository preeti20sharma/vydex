import AnalyticsRounded from '@mui/icons-material/AnalyticsRounded';
import CodeRounded from '@mui/icons-material/CodeRounded';
import CreditCardRounded from '@mui/icons-material/CreditCardRounded';
import DashboardRounded from '@mui/icons-material/DashboardRounded';
import ExtensionRounded from '@mui/icons-material/ExtensionRounded';
import GppMaybeRounded from '@mui/icons-material/GppMaybeRounded';
import GroupRounded from '@mui/icons-material/GroupRounded';
import LiveTvRounded from '@mui/icons-material/LiveTvRounded';
import PaletteRounded from '@mui/icons-material/PaletteRounded';
import SettingsRounded from '@mui/icons-material/SettingsRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import SupportAgentRounded from '@mui/icons-material/SupportAgentRounded';
import VideoLibraryRounded from '@mui/icons-material/VideoLibraryRounded';
import type { ReactNode } from 'react';

export interface NavItem {
  label: string;
  path: string;
  icon: ReactNode;
}

export interface NavGroup {
  heading: string;
  items: NavItem[];
}

/** Sidebar information architecture. Setup pages live under Build/Account, daily pages on top. */
export const NAV: NavGroup[] = [
  {
    heading: 'Content',
    items: [
      { label: 'Overview', path: '/', icon: <DashboardRounded fontSize="small" /> },
      { label: 'Videos', path: '/videos', icon: <VideoLibraryRounded fontSize="small" /> },
      { label: 'Live', path: '/live', icon: <LiveTvRounded fontSize="small" /> },
    ],
  },
  {
    heading: 'Protect',
    items: [
      { label: 'Security', path: '/security', icon: <ShieldRounded fontSize="small" /> },
      { label: 'Piracy tracker', path: '/piracy', icon: <GppMaybeRounded fontSize="small" /> },
    ],
  },
  {
    heading: 'Insights',
    items: [
      { label: 'Analytics', path: '/analytics', icon: <AnalyticsRounded fontSize="small" /> },
    ],
  },
  {
    heading: 'Build',
    items: [
      { label: 'Player studio', path: '/player-studio', icon: <PaletteRounded fontSize="small" /> },
      { label: 'Developers', path: '/developers', icon: <CodeRounded fontSize="small" /> },
      { label: 'Integrations', path: '/integrations', icon: <ExtensionRounded fontSize="small" /> },
    ],
  },
  {
    heading: 'Account',
    items: [
      { label: 'Team', path: '/team', icon: <GroupRounded fontSize="small" /> },
      { label: 'Billing', path: '/billing', icon: <CreditCardRounded fontSize="small" /> },
      { label: 'Settings', path: '/settings', icon: <SettingsRounded fontSize="small" /> },
      { label: 'Support', path: '/support', icon: <SupportAgentRounded fontSize="small" /> },
    ],
  },
];
