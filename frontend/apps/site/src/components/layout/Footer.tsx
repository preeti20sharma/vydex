import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import PhoneRounded from '@mui/icons-material/PhoneRounded';
import WhatsApp from '@mui/icons-material/WhatsApp';
import { Logo } from '@vaultstream/ui';
import { brand } from '@vaultstream/ui/brand';
import NextLink from 'next/link';

import { footerColumns, legalLinks } from '@/content/navigation';
import { site } from '@/content/site';

const tel = (n: string) => n.replace(/[^\d+]/g, '');

function FooterLink({ href, children }: { href: string; children: string }) {
  const external = /^https?:\/\//.test(href);
  const className = 'text-sm text-slate-400 transition-colors hover:text-white';
  return external ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <NextLink href={href} className={className}>
      {children}
    </NextLink>
  );
}

/** Large footer on an ink surface: product, solutions, pricing, resources, tools, comparisons, company. */
export function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className="bg-ink text-white" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">
        Footer
      </h2>
      <div className="content-width py-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(240px,1fr)_3fr]">
          <div className="flex flex-col gap-5">
            <Logo onInk />
            <p className="max-w-xs text-sm text-slate-400">{brand.tagline}.</p>
            <ul className="flex flex-col gap-2 text-sm text-slate-300">
              <li>
                <a
                  href={`mailto:${site.contact.salesEmail}`}
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <MailOutlineRounded fontSize="small" aria-hidden /> {site.contact.salesEmail}
                </a>
              </li>
              <li>
                <a
                  href={`tel:${tel(site.contact.phone)}`}
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <PhoneRounded fontSize="small" aria-hidden /> {site.contact.phone}
                </a>
              </li>
              <li>
                <a
                  href={`https://wa.me/${tel(site.contact.whatsapp).replace('+', '')}`}
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <WhatsApp fontSize="small" aria-hidden /> WhatsApp {site.contact.whatsapp}
                </a>
              </li>
            </ul>
            {site.socials.length ? (
              <ul className="flex gap-3" aria-label="Social profiles">
                {site.socials.map((s) => (
                  <li key={s.href}>
                    <a href={s.href} className="text-sm text-slate-300 hover:text-white" rel="me">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 xl:gap-6">
            {footerColumns.map((col) => (
              <nav key={col.heading} aria-label={col.heading}>
                <p className="mb-4 text-sm font-semibold text-white">{col.heading}</p>
                <ul className="flex flex-col gap-2.5">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <FooterLink href={l.href}>{l.label}</FooterLink>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-white/10 pt-6 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {brand.legalName}. All rights reserved.
          </p>
          <ul className="flex flex-wrap gap-5">
            {legalLinks.map((l) => (
              <li key={l.href}>
                <FooterLink href={l.href}>{l.label}</FooterLink>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
