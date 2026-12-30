import GppGoodRounded from '@mui/icons-material/GppGoodRounded';
import InsightsRounded from '@mui/icons-material/InsightsRounded';
import LockClockRounded from '@mui/icons-material/LockClockRounded';
import WaterDropRounded from '@mui/icons-material/WaterDropRounded';
import { Logo } from '@vaultstream/ui';
import type { ReactNode } from 'react';
import { Outlet } from 'react-router';

const BENEFITS = [
  {
    icon: <GppGoodRounded />,
    title: 'Encrypted video',
    line: 'Every video is encrypted, with keys released per session by our own service.',
  },
  {
    icon: <WaterDropRounded />,
    title: 'Viewer watermarks',
    line: 'Name, email and IP drift across every frame a viewer watches.',
  },
  {
    icon: <InsightsRounded />,
    title: 'Piracy tracking',
    line: 'See which accounts share logins or try to download, ranked by risk.',
  },
  {
    icon: <LockClockRounded />,
    title: 'Short-lived playback',
    line: 'One-time tokens from your server, so copied links play nothing.',
  },
];

// Placeholder customer names (the same fictional set as the marketing site).
const LOGOS = ['Brightpath Tutors', 'Northgate Medical', 'Arcline Sports', 'Orbit Academy'];

/**
 * Split screen for every signed-out page: benefits on the left (hidden on small screens), the
 * form card on the right.
 */
export function AuthLayout({ children }: { children?: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(circle at 15% 0%, rgba(20,184,166,0.30), transparent 55%), radial-gradient(circle at 100% 100%, rgba(245,158,11,0.14), transparent 50%)',
          }}
        />
        <div className="relative">
          <Logo onInk />
          <h2 className="mt-16 max-w-md font-heading text-h2 text-white">
            Your videos play where you allow. Nowhere else.
          </h2>
          <ul className="mt-10 flex max-w-md flex-col gap-6">
            {BENEFITS.map((b) => (
              <li key={b.title} className="flex gap-4">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#5EEAD4]"
                >
                  {b.icon}
                </span>
                <span>
                  <span className="block font-semibold text-white">{b.title}</span>
                  <span className="block text-sm text-slate-300">{b.line}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">
            Trusted by course creators and media teams{' '}
            <span className="ml-1 rounded-full border border-white/20 px-2 py-0.5 normal-case tracking-normal">
              Sample
            </span>
          </p>
          <ul className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm font-semibold text-slate-300">
            {LOGOS.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </aside>

      <main id="main" className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[440px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <div className="rounded-card border border-border bg-card p-6 shadow-card sm:p-8">
            {children ?? <Outlet />}
          </div>
        </div>
      </main>
    </div>
  );
}

export function AuthHeading({ title, lede }: { title: string; lede?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="font-heading text-h3 text-text">{title}</h1>
      {lede ? <p className="mt-2 text-sm text-text-muted">{lede}</p> : null}
    </div>
  );
}
