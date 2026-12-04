/**
 * Header mega-menus and footer columns. Feature, solution, pricing, comparison and tool links are
 * derived from their content collections, so adding a page adds it to the menus.
 */
import { pricing } from '@/lib/pricing';

import { comparisons, features, FEATURE_GROUPS, solutions, tools } from './index';
import type { IconName } from './schema';
import { site } from './site';

export interface NavLink {
  title: string;
  description: string;
  href: string;
  icon: IconName;
}

export interface NavGroup {
  heading: string;
  links: NavLink[];
}

export interface NavMenu {
  label: string;
  /** A plain link when there are no groups. */
  href?: string;
  groups?: NavGroup[];
  aside?: { title: string; body: string; href: string; cta: string };
}

const featureLink = (slug: string): NavLink => {
  const f = features.find((x) => x.slug === slug)!;
  return { title: f.name, description: f.summary, href: `/features/${f.slug}/`, icon: f.icon };
};

const INDUSTRY_SOLUTIONS = ['elearning', 'media-ott', 'healthcare', 'sports', 'finance'];

export const headerMenus: NavMenu[] = [
  {
    label: 'Product',
    groups: FEATURE_GROUPS.map((g) => ({
      heading: g.title,
      links: features.filter((f) => f.group === g.id).map((f) => featureLink(f.slug)),
    })).filter((g) => g.links.length > 0),
    aside: {
      title: 'Every feature, one platform',
      body: 'See how encryption, watermarking and piracy tracking work together on a single video.',
      href: '/features/',
      cta: 'Tour all features',
    },
  },
  {
    label: 'Solutions',
    groups: [
      {
        heading: 'By industry',
        links: solutions
          .filter((s) => INDUSTRY_SOLUTIONS.includes(s.slug))
          .map((s) => ({
            title: s.name,
            description: s.summary,
            href: `/solutions/${s.slug}/`,
            icon: s.icon,
          })),
      },
      {
        heading: 'By need',
        links: solutions
          .filter((s) => !INDUSTRY_SOLUTIONS.includes(s.slug))
          .map((s) => ({
            title: s.name,
            description: s.summary,
            href: `/solutions/${s.slug}/`,
            icon: s.icon,
          })),
      },
    ],
  },
  { label: 'Developers', href: '/developers/' },
  {
    label: 'Pricing',
    groups: [
      {
        heading: 'Plans',
        links: [
          {
            title: pricing.catalogs.vod.navLabel,
            description: 'Multi-DRM, watermarking and the custom player',
            href: pricing.catalogs.vod.path,
            icon: 'shield',
          },
          {
            title: pricing.catalogs.live.navLabel,
            description: 'Secure live classes, events and webinars',
            href: pricing.catalogs.live.path,
            icon: 'live',
          },
          {
            title: pricing.catalogs.streaming.navLabel,
            description: 'Encrypted HLS for free and preview content',
            href: pricing.catalogs.streaming.path,
            icon: 'speed',
          },
        ],
      },
    ],
  },
  {
    label: 'Resources',
    groups: [
      {
        heading: 'Learn',
        links: [
          {
            title: 'Customer stories',
            description: 'How teams protect and grow their video revenue',
            href: '/customers/',
            icon: 'heart',
          },
          {
            title: 'FAQ',
            description: 'Answers about security, playback and billing',
            href: '/faq/',
            icon: 'support',
          },
          {
            title: 'Glossary',
            description: 'DRM, streaming and encoding terms explained',
            href: '/glossary/',
            icon: 'search',
          },
          {
            title: 'Download challenge',
            description: 'Try to download our protected sample video',
            href: '/download-challenge/',
            icon: 'download-off',
          },
        ],
      },
      {
        heading: 'Free tools',
        links: tools.map((t) => ({
          title: t.name,
          description: t.summary,
          href: `/tools/${t.slug}/`,
          icon: t.icon,
        })),
      },
      {
        heading: 'Company',
        links: [
          {
            title: 'About',
            description: 'Who we are and how we work',
            href: '/about/',
            icon: 'business',
          },
          {
            title: 'Compare',
            description: 'How we differ from other approaches',
            href: '/compare/',
            icon: 'gavel',
          },
          {
            title: 'Affiliate program',
            description: 'Earn a share of every customer you refer',
            href: '/affiliate/',
            icon: 'payments',
          },
          {
            title: 'Contact',
            description: 'Sales, support and partnerships',
            href: '/contact/',
            icon: 'chat',
          },
        ],
      },
    ],
  },
];

export interface FooterColumn {
  heading: string;
  links: { label: string; href: string }[];
}

export const footerColumns: FooterColumn[] = [
  {
    heading: 'Product',
    links: [
      { label: 'All features', href: '/features/' },
      ...features.map((f) => ({ label: f.name, href: `/features/${f.slug}/` })),
    ],
  },
  {
    heading: 'Solutions',
    links: solutions.map((s) => ({ label: s.name, href: `/solutions/${s.slug}/` })),
  },
  {
    heading: 'Pricing',
    links: Object.values(pricing.catalogs).map((c) => ({ label: c.navLabel, href: c.path })),
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Developers', href: '/developers/' },
      { label: 'Documentation', href: site.docsUrl },
      { label: 'Customer stories', href: '/customers/' },
      { label: 'FAQ', href: '/faq/' },
      { label: 'Glossary', href: '/glossary/' },
      { label: 'Download challenge', href: '/download-challenge/' },
    ],
  },
  {
    heading: 'Free tools',
    links: [
      { label: 'All free tools', href: '/tools/' },
      ...tools.map((t) => ({ label: t.name, href: `/tools/${t.slug}/` })),
    ],
  },
  {
    heading: 'Compare',
    links: [
      { label: 'All comparisons', href: '/compare/' },
      ...comparisons.map((c) => ({ label: `vs ${c.alternative}`, href: `/compare/${c.slug}/` })),
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About', href: '/about/' },
      { label: 'Affiliate program', href: '/affiliate/' },
      { label: 'Contact', href: '/contact/' },
    ],
  },
];

export const legalLinks = [
  { label: 'Privacy policy', href: '/legal/privacy/' },
  { label: 'Terms of service', href: '/legal/terms/' },
];
