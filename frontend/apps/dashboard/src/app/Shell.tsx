import AddRounded from '@mui/icons-material/AddRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import GroupRounded from '@mui/icons-material/GroupRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import MenuRounded from '@mui/icons-material/MenuRounded';
import PhonelinkLockRounded from '@mui/icons-material/PhonelinkLockRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import SellRounded from '@mui/icons-material/SellRounded';
import SettingsRounded from '@mui/icons-material/SettingsRounded';
import Avatar from '@mui/material/Avatar';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import MuiDrawer from '@mui/material/Drawer';
import TextField from '@mui/material/TextField';
import { useMutation } from '@tanstack/react-query';
import {
  Badge,
  brand,
  DropdownMenu,
  Logo,
  ThemeModeToggle,
  UsageMeter,
  formatBytes,
  useToast,
} from '@vaultstream/ui';
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';

import { NAV } from '../navigation';
import { api, unwrap, type Me, type Subscription, type Usage } from '../lib/api';
import { authApi } from '../lib/auth';
import { planLabel } from '../lib/plan';
import { SITE_URL } from '../lib/links';
import { queryClient, keys, resetUserData, useMe } from '../lib/queries';
import { useRealtime } from '../lib/realtime';
import { CreateOrganizationDialog } from './CreateOrganizationDialog';
import { PlanBanner } from './PlanBanner';
import { UploadPanel } from './UploadPanel';

/** Decimal, like billing (apps.billing.metering.GB). */
const GB = 10 ** 9;

function UsageCard({ sub, usage }: { sub: Subscription | null | undefined; usage?: Usage }) {
  if (!sub) {
    return (
      <p className="text-xs text-text-muted">
        No plan on this organization yet.{' '}
        <NavLink to="/billing" className="font-semibold text-primary">
          See plans
        </NavLink>
      </p>
    );
  }
  const until = new Date(sub.expires_at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return (
    <>
      {/* This month of the plan; the limits include top-up packs in force. */}
      <UsageMeter
        compact
        label="VOD bandwidth"
        used={usage?.bandwidth_bytes ?? 0}
        total={usage?.bandwidth_limit_bytes || sub.bandwidth_gb * GB}
        format={formatBytes}
      />
      <UsageMeter
        compact
        label="Storage"
        used={usage?.storage_bytes ?? 0}
        total={usage?.storage_limit_bytes || sub.storage_gb * GB}
        format={formatBytes}
      />
      {sub.max_videos ? (
        <UsageMeter
          compact
          label="Videos"
          used={usage?.videos ?? 0}
          total={sub.max_videos}
          format={(n) => `${n}`}
        />
      ) : null}
      <p className="text-[11px] text-text-muted">
        {planLabel(sub)} · {sub.is_current ? `valid until ${until}` : `ended ${until}`}
      </p>
    </>
  );
}

function Sidebar({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 py-4">
        <NavLink to="/" onClick={onNavigate} aria-label={`${brand.name} overview`}>
          <Logo />
        </NavLink>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3">
        {NAV.map((group) => (
          <div key={group.heading} className="mb-3">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              {group.heading}
            </p>
            <ul>
              {group.items.map((item) => (
                <li key={item.path}>
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-primary-soft text-primary'
                          : 'text-text hover:bg-primary-soft'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span aria-hidden className={isActive ? 'text-primary' : 'text-text-muted'}>
                          {item.icon}
                        </span>
                        {item.label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <section
        aria-label="Plan usage"
        className="m-3 flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3"
      >
        <UsageCard sub={me.active?.subscription} usage={me.active?.usage} />
      </section>
    </div>
  );
}

function OrgSwitcher({ me }: { me: Me }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const active = me.organizations.find((o) => o.id === me.active_organization);
  const switchOrg = useMutation({
    mutationFn: (organization_id: string) =>
      unwrap(api.PUT('/api/app/me/active-organization/', { body: { organization_id } })),
    onSuccess: async (next) => {
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.session[0] });
      queryClient.setQueryData(keys.me, next);
      toast.info(`Switched to ${next.active?.organization.name}.`);
      navigate('/');
    },
  });

  return (
    <>
      <DropdownMenu
        align="left"
        trigger={(props) => (
          <button
            type="button"
            {...props}
            aria-label={`Organization: ${active?.name ?? 'none'}. Switch organization`}
            className="flex max-w-[220px] items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-text hover:bg-primary-soft"
          >
            <span className="truncate">{active?.name}</span>
            <ExpandMoreRounded fontSize="small" className="text-text-muted" aria-hidden />
          </button>
        )}
        items={[
          ...me.organizations.map((o) => ({
            key: o.id,
            label: (
              <span className="flex w-full items-center justify-between gap-6">
                <span>
                  <span className="block">{o.name}</span>
                  <span className="block text-xs capitalize text-text-muted">{o.role}</span>
                </span>
                {o.id === me.active_organization ? (
                  <CheckRounded fontSize="small" className="text-primary" />
                ) : null}
              </span>
            ),
            onSelect: () => (o.id === me.active_organization ? undefined : switchOrg.mutate(o.id)),
          })),
          {
            key: 'create',
            label: 'Create organization',
            icon: <AddRounded fontSize="small" />,
            onSelect: () => setCreating(true),
            separated: true,
          },
        ]}
      />
      <CreateOrganizationDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function TopSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  return (
    <form
      role="search"
      className="hidden w-full max-w-md md:flex"
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        navigate(q ? `/videos?q=${encodeURIComponent(q)}` : '/videos');
      }}
    >
      <TextField
        size="small"
        fullWidth
        placeholder="Search videos by title or ID"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        slotProps={{
          htmlInput: { 'aria-label': 'Search the library', type: 'search' },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchRounded fontSize="small" />
              </InputAdornment>
            ),
          },
        }}
      />
    </form>
  );
}

function ProfileMenu({ me }: { me: Me }) {
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: authApi.logout,
    onSuccess: async () => {
      await resetUserData();
      navigate('/auth/login', { replace: true });
    },
  });
  const sub = me.active?.subscription;
  const initials = (me.user.full_name || me.user.email)
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <DropdownMenu
      trigger={(props) => (
        // The name includes the initials shown, so voice control users can say what they see.
        <IconButton {...props} aria-label={`Account menu, ${initials}`} size="small">
          <Avatar sx={{ width: 32, height: 32, fontSize: 13, bgcolor: 'var(--primary)' }}>
            {initials}
          </Avatar>
        </IconButton>
      )}
      header={
        <div className="min-w-[240px]">
          <p className="font-semibold text-text">{me.user.name}</p>
          <p className="text-xs text-text-muted">{me.user.email}</p>
          <div className="mt-2 flex items-center gap-2">
            <span className="truncate text-xs text-text-muted">{me.active?.organization.name}</span>
            <Badge tone={sub?.is_trial ? 'accent' : 'primary'} label={planLabel(sub)} />
          </div>
        </div>
      }
      items={[
        {
          key: 'settings',
          label: 'Settings',
          icon: <SettingsRounded fontSize="small" />,
          onSelect: () => navigate('/settings'),
        },
        {
          key: '2fa',
          label: 'Two-factor authentication',
          icon: <PhonelinkLockRounded fontSize="small" />,
          onSelect: () => navigate('/settings?tab=security'),
        },
        {
          key: 'team',
          label: 'Team',
          icon: <GroupRounded fontSize="small" />,
          onSelect: () => navigate('/team'),
        },
        {
          key: 'pricing',
          label: 'Pricing',
          icon: <SellRounded fontSize="small" />,
          href: `${SITE_URL}/pricing/`,
        },
        {
          key: 'signout',
          label: 'Sign out',
          icon: <LogoutRounded fontSize="small" />,
          onSelect: () => signOut.mutate(),
          separated: true,
        },
      ]}
    />
  );
}

/** Signed-in layout: sidebar, top bar, plan banner, page outlet. */
export function Shell() {
  const { data: me } = useMe();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  useRealtime(!!me?.active);
  if (!me) return null;

  return (
    <div className="flex min-h-dvh bg-bg text-text">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-border bg-card lg:block">
        <Sidebar me={me} />
      </aside>
      <MuiDrawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        slotProps={{ paper: { sx: { width: 280 } } }}
      >
        <Sidebar me={me} onNavigate={() => setMobileOpen(false)} />
      </MuiDrawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-card/90 px-4 py-3 backdrop-blur lg:px-8">
          <IconButton
            aria-label="Open navigation"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <MenuRounded />
          </IconButton>
          <OrgSwitcher me={me} />
          <TopSearch />
          <div className="ml-auto flex items-center gap-1">
            <ThemeModeToggle />
            <ProfileMenu me={me} />
          </div>
        </header>
        <PlanBanner me={me} />
        <main
          id="main"
          key={location.pathname}
          className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
      <UploadPanel />
    </div>
  );
}
