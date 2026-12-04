'use client';

import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import MenuRounded from '@mui/icons-material/MenuRounded';
import IconButton from '@mui/material/IconButton';
import { brand, Logo, MegaMenu, Sheet, ThemeModeToggle } from '@vaultstream/ui';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { ButtonLink } from '../links';

export interface ClientMenu {
  label: string;
  href?: string;
  aside?: { title: string; body: string; href: string; cta: string };
  groups?: {
    heading: string;
    links: { title: string; description: string; href: string; icon: ReactNode }[];
  }[];
}

/** Sticky header: mega-menus on desktop, a bottom sheet on phones and tablets. */
export function HeaderClient({
  menus,
  loginUrl,
  signupUrl,
}: {
  menus: ClientMenu[];
  loginUrl: string;
  signupUrl: string;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 border-b backdrop-blur-md transition-colors duration-150 ${
        scrolled ? 'border-border bg-bg/85' : 'border-transparent bg-bg/70'
      }`}
    >
      <div className="content-width flex h-16 items-center gap-4">
        <NextLink href="/" className="mr-2 rounded-lg" aria-label={`${brand.name} home`}>
          <Logo />
        </NextLink>

        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {menus.map((menu) =>
            menu.groups ? (
              <MegaMenu
                key={menu.label}
                label={menu.label}
                linkComponent={NextLink}
                sections={menu.groups.map((g) => ({ heading: g.heading, links: g.links }))}
                aside={menu.aside ? <MenuAside {...menu.aside} /> : undefined}
              />
            ) : (
              <NextLink
                key={menu.label}
                href={menu.href ?? '/'}
                aria-current={pathname === menu.href ? 'page' : undefined}
                className="rounded-lg px-3 py-2 text-sm font-medium text-text transition-colors hover:text-primary aria-[current=page]:text-primary"
              >
                {menu.label}
              </NextLink>
            ),
          )}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ThemeModeToggle />
          <a
            href={loginUrl}
            className="hidden rounded-lg px-3 py-2 text-sm font-medium text-text hover:text-primary sm:inline-block"
          >
            Log in
          </a>
          <ButtonLink href={signupUrl} size="sm" className="hidden sm:inline-flex">
            Start free trial
          </ButtonLink>
          <IconButton
            className="lg:hidden"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <MenuRounded />
          </IconButton>
        </div>
      </div>

      <Sheet open={mobileOpen} onClose={() => setMobileOpen(false)} title="Menu">
        <nav aria-label="Mobile" className="flex flex-col gap-1 pb-2">
          {menus.map((menu) =>
            menu.groups ? (
              <details key={menu.label} className="group rounded-xl">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-3 py-3 font-semibold text-text hover:bg-primary-soft">
                  {menu.label}
                  <ExpandMoreRounded
                    aria-hidden
                    className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="flex flex-col gap-4 px-1 pb-3 pt-1">
                  {menu.groups.map((g) => (
                    <div key={g.heading}>
                      <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
                        {g.heading}
                      </p>
                      <ul>
                        {g.links.map((l) => (
                          <li key={l.href}>
                            <NextLink
                              href={l.href}
                              onClick={() => setMobileOpen(false)}
                              className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm text-text hover:bg-primary-soft"
                            >
                              <span aria-hidden className="text-primary">
                                {l.icon}
                              </span>
                              {l.title}
                            </NextLink>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </details>
            ) : (
              <NextLink
                key={menu.label}
                href={menu.href ?? '/'}
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-3 font-semibold text-text hover:bg-primary-soft"
              >
                {menu.label}
              </NextLink>
            ),
          )}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-4">
            <ButtonLink href={loginUrl} variant="outline">
              Log in
            </ButtonLink>
            <ButtonLink href={signupUrl}>Start free trial</ButtonLink>
          </div>
          <p className="mt-1 text-center text-xs text-text-muted">
            30-day free trial, no card required
          </p>
        </nav>
      </Sheet>
    </header>
  );
}

function MenuAside({ title, body, href, cta }: NonNullable<ClientMenu['aside']>) {
  return (
    <div className="flex h-full flex-col justify-between gap-4 rounded-2xl bg-ink p-5 text-white">
      <div>
        <p className="font-heading text-base font-bold">{title}</p>
        <p className="mt-2 text-sm text-slate-300">{body}</p>
      </div>
      <NextLink href={href} className="text-sm font-semibold text-[#5EEAD4] hover:underline">
        {cta} →
      </NextLink>
    </div>
  );
}
