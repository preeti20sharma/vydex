/**
 * Every public page, with the title and description used for its metadata, its Open Graph image
 * and the sitemap. Collection pages (features, solutions, stories, glossary, comparisons) come from
 * their content; the rest are listed here once.
 */
import type { Metadata } from 'next';

import { comparisons, features, glossaryTerms, solutions, stories, tools } from '@/content';
import { legalPages } from '@/content/legal';
import { about, affiliate, contact, developers, downloadChallenge, home } from '@/content/pages';

import { pricing } from './pricing';
import { pageMetadata } from './seo';

export interface RouteEntry {
  path: string;
  title: string;
  description: string;
  /** Small label above the title on the Open Graph image. */
  eyebrow: string;
  /** Headline for the Open Graph image when it should differ from the page title. */
  ogTitle?: string;
  priority: number;
  type?: 'website' | 'article';
}

/** Path of a tool page. */
export const toolPath = (slug: string) => `/tools/${slug}/`;

const STATIC: RouteEntry[] = [
  {
    path: '/',
    ...home.seo,
    ogTitle: home.hero.title,
    eyebrow: 'Secure video hosting',
    priority: 1,
  },
  {
    path: '/features/',
    title: 'Features: DRM, watermarking, piracy tracking and more',
    description:
      'Tour every layer of secure video hosting: multi-DRM, dynamic watermarks, a piracy tracker, a custom player, captions, global delivery, SDKs and app integrity checks.',
    eyebrow: 'Features',
    priority: 0.9,
  },
  {
    path: '/solutions/',
    title: 'Solutions for e-learning, media, enterprise and more',
    description:
      'See how course businesses, OTT platforms, hospitals, sports leagues, banks and developers use secure video hosting to stop leaks and keep playback smooth.',
    eyebrow: 'Solutions',
    priority: 0.8,
  },
  {
    path: pricing.catalogs.vod.path,
    title: 'Pricing: secure video hosting with DRM',
    description: `Plans from Starter to Enterprise with multi-DRM, dynamic watermarking and the custom player included. Quarterly or yearly billing, ${pricing.trial.days}-day free trial.`,
    eyebrow: 'Pricing',
    priority: 0.9,
  },
  {
    path: pricing.catalogs.live.path,
    title: 'Pricing: secure live streaming',
    description:
      'Live plans with RTMP and SRT ingest, low-latency HLS, chat, polls and recording to encrypted, watermarked video. Quarterly or yearly billing.',
    eyebrow: 'Pricing',
    priority: 0.8,
  },
  {
    path: pricing.catalogs.streaming.path,
    title: 'Pricing: video streaming without DRM',
    description:
      'Lower-cost plans for free, preview and marketing videos: encrypted HLS, domain whitelisting, the custom player and analytics. Quarterly or yearly billing.',
    eyebrow: 'Pricing',
    priority: 0.7,
  },
  { path: '/developers/', ...developers.seo, eyebrow: 'Developers', priority: 0.8 },
  {
    path: '/customers/',
    title: 'Customer stories',
    description:
      'How course businesses, medical schools and sports leagues moved their video to secure hosting, cut account sharing and traced leaks back to their source.',
    eyebrow: 'Customer stories',
    priority: 0.6,
  },
  { path: '/about/', ...about.seo, eyebrow: 'About', priority: 0.5 },
  {
    path: '/faq/',
    title: 'FAQ: security, playback, pricing and the API',
    description:
      'Answers to common questions about DRM, watermarking, playback on every device, plans and billing, live streaming and integrating with the API.',
    eyebrow: 'FAQ',
    priority: 0.6,
  },
  {
    path: '/glossary/',
    title: 'Video streaming and DRM glossary',
    description:
      'Plain-English definitions of DRM, Widevine, FairPlay, HLS, DASH, CMAF, adaptive bitrate, watermarking, signed URLs and other video security terms.',
    eyebrow: 'Glossary',
    priority: 0.6,
  },
  {
    path: '/compare/',
    title: 'Compare secure video hosting with the alternatives',
    description:
      'Honest comparisons with self-hosted HLS, general video platforms and unlisted video links: what each protects, what it costs in effort, and when it is the better fit.',
    eyebrow: 'Compare',
    priority: 0.6,
  },
  { path: '/affiliate/', ...affiliate.seo, eyebrow: 'Affiliate program', priority: 0.4 },
  { path: '/contact/', ...contact.seo, eyebrow: 'Contact', priority: 0.6 },
  {
    path: '/download-challenge/',
    ...downloadChallenge.seo,
    eyebrow: 'Download challenge',
    priority: 0.6,
  },
  {
    path: '/tools/',
    title: 'Free video tools: calculators, compressor, captions, players',
    description:
      'Free tools that run in your browser: bandwidth calculators, a video compressor, an AI caption generator and HLS and DASH stream testers.',
    eyebrow: 'Free tools',
    priority: 0.7,
  },
  {
    path: '/legal/privacy/',
    title: legalPages.privacy.meta.title,
    description: legalPages.privacy.meta.description,
    eyebrow: 'Legal',
    priority: 0.2,
  },
  {
    path: '/legal/terms/',
    title: legalPages.terms.meta.title,
    description: legalPages.terms.meta.description,
    eyebrow: 'Legal',
    priority: 0.2,
  },
];

export function allRoutes(): RouteEntry[] {
  return [
    ...STATIC,
    ...features.map((f) => ({
      path: `/features/${f.slug}/`,
      ...f.seo,
      eyebrow: f.name,
      priority: 0.8,
    })),
    ...solutions.map((s) => ({
      path: `/solutions/${s.slug}/`,
      ...s.seo,
      eyebrow: s.name,
      priority: 0.7,
    })),
    ...stories.map((s) => ({
      path: `/customers/${s.meta.slug}/`,
      ...s.meta.seo,
      eyebrow: `Customer story · ${s.meta.company}`,
      priority: 0.5,
      type: 'article' as const,
    })),
    ...glossaryTerms.map((t) => ({
      path: `/glossary/${t.slug}/`,
      title: `What is ${t.term}?`,
      description: t.short,
      eyebrow: 'Glossary',
      priority: 0.4,
    })),
    ...tools.map((t) => ({
      path: toolPath(t.slug),
      ...t.seo,
      eyebrow: 'Free tool',
      ogTitle: t.hero.title,
      priority: 0.6,
    })),
    ...comparisons.map((c) => ({
      path: `/compare/${c.slug}/`,
      ...c.seo,
      eyebrow: `vs ${c.alternative}`,
      priority: 0.5,
    })),
  ];
}

const byPath = new Map(allRoutes().map((r) => [r.path, r]));

export function getRoute(path: string): RouteEntry {
  const route = byPath.get(path);
  if (!route) throw new Error(`No route registered for ${path}; add it to lib/routes.ts`);
  return route;
}

/** Metadata for a registered path. */
export function metadataFor(path: string): Metadata {
  const r = getRoute(path);
  return pageMetadata({
    path: r.path,
    title: r.title,
    description: r.description,
    type: r.type,
    absoluteTitle: r.path === '/',
  });
}
