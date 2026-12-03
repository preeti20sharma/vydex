import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import PhoneRounded from '@mui/icons-material/PhoneRounded';
import SupportAgentRounded from '@mui/icons-material/SupportAgentRounded';
import WhatsApp from '@mui/icons-material/WhatsApp';
import { Suspense, type ReactNode } from 'react';

import { ContactForm } from '@/components/forms/ContactForm';
import { SimpleHero } from '@/components/sections/Blocks';
import { site } from '@/content/site';
import { contact } from '@/content/pages';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/contact/');

const digits = (n: string) => n.replace(/[^\d+]/g, '');

function ContactCard({
  icon,
  title,
  body,
  href,
  cta,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  href: string;
  cta: string;
}) {
  return (
    <li className="flex gap-4 rounded-card border border-border bg-card p-5 shadow-card">
      <span
        aria-hidden
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"
      >
        {icon}
      </span>
      <div>
        <p className="font-semibold text-text">{title}</p>
        <p className="text-sm text-text-muted">{body}</p>
        <a
          href={href}
          className="mt-1 inline-block text-sm font-semibold text-primary hover:underline"
        >
          {cta}
        </a>
      </div>
    </li>
  );
}

export default function ContactPage() {
  return (
    <>
      <SimpleHero
        eyebrow={contact.hero.eyebrow}
        title={contact.hero.title}
        lede={contact.hero.lede}
        crumbs={[{ name: 'Contact', path: '/contact/' }]}
      />
      <div className="content-width section-pad grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <Suspense
          fallback={<div className="h-[640px] animate-pulse rounded-card bg-card" aria-hidden />}
        >
          <ContactForm />
        </Suspense>
        <aside aria-label="Other ways to reach us">
          <ul className="flex flex-col gap-4">
            <ContactCard
              icon={<MailOutlineRounded />}
              title="Sales"
              body="Plans, quotes and enterprise contracts."
              href={`mailto:${site.contact.salesEmail}`}
              cta={site.contact.salesEmail}
            />
            <ContactCard
              icon={<SupportAgentRounded />}
              title="Support"
              body="Help with an existing account."
              href={`mailto:${site.contact.supportEmail}`}
              cta={site.contact.supportEmail}
            />
            <ContactCard
              icon={<PhoneRounded />}
              title="Phone"
              body={site.contact.hours}
              href={`tel:${digits(site.contact.phone)}`}
              cta={site.contact.phone}
            />
            <ContactCard
              icon={<WhatsApp />}
              title="WhatsApp"
              body="Message us; we reply during working hours."
              href={`https://wa.me/${digits(site.contact.whatsapp).replace('+', '')}`}
              cta={site.contact.whatsapp}
            />
          </ul>
        </aside>
      </div>
    </>
  );
}
