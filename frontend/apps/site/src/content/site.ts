/**
 * Site-wide settings. URLs and integrations come from NEXT_PUBLIC_* variables at build time (see the
 * repo-root .env.example); everything else is plain data you can edit here.
 */
import { brand } from '@vaultstream/ui/brand';

const env = (value: string | undefined, fallback: string) =>
  value && value.trim() ? value.trim() : fallback;
const withSlash = (url: string) => (url.endsWith('/') ? url : `${url}/`);

const dashboardUrl = withSlash(env(process.env.NEXT_PUBLIC_DASHBOARD_URL, '/app/'));

export type ChatProvider = 'none' | 'link';

export const site = {
  name: brand.name,
  url: env(process.env.NEXT_PUBLIC_SITE_URL, `https://${brand.domain}`).replace(/\/$/, ''),
  apiUrl: env(process.env.NEXT_PUBLIC_API_URL, `https://api.${brand.domain}`).replace(/\/$/, ''),
  docsUrl: withSlash(env(process.env.NEXT_PUBLIC_DOCS_URL, `https://docs.${brand.domain}/`)),
  dashboardUrl,
  loginUrl: `${dashboardUrl}auth/login`,
  signupUrl: `${dashboardUrl}auth/signup`,

  /** "Book a demo" modal: any embeddable scheduling page. Empty shows a link to the contact form. */
  demoCalendarUrl: env(process.env.NEXT_PUBLIC_DEMO_CALENDAR_URL, ''),

  /** Support chat launcher slot. Third-party widgets are added here once a vendor is chosen. */
  chat: {
    provider: (process.env.NEXT_PUBLIC_CHAT_PROVIDER === 'link' ? 'link' : 'none') as ChatProvider,
    url: env(process.env.NEXT_PUBLIC_CHAT_URL, ''),
  },

  /** Cloudflare Turnstile. The default is Cloudflare's public always-pass test key. */
  turnstileSiteKey: env(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY, '1x00000000000000000000AA'),

  contact: {
    salesEmail: brand.salesEmail,
    supportEmail: brand.supportEmail,
    // 555-01xx numbers are reserved for fiction: replace before launch.
    phone: '+1 555 0100',
    whatsapp: '+1 555 0101',
    hours: 'Monday to Friday, 9:00 to 18:00 UTC',
  },

  /**
   * Social profiles for the footer. Left empty until the real accounts exist, so the site never
   * links to someone else's handle. Example: { label: 'LinkedIn', href: 'https://…', icon: 'linkedin' }
   */
  socials: [] as { label: string; href: string; icon: 'linkedin' | 'x' | 'youtube' | 'github' }[],

  /**
   * Testimonials, customer stories, logos and headline numbers are placeholders until real ones are
   * approved. While true, those blocks carry a small "Sample" label.
   */
  sampleContent: true,
} as const;

/** Absolute URL for a site path, e.g. abs('/pricing/'). */
export const abs = (path: string) => `${site.url}${path}`;
