import type { Metadata } from 'next';

import { abs, site } from '@/content/site';

/** Open Graph image id for a path: '/' → 'home', '/features/drm/' → 'features-drm'. */
export function ogId(path: string): string {
  const trimmed = path.replace(/^\/|\/$/g, '');
  return trimmed ? trimmed.replace(/\//g, '-') : 'home';
}

export const ogImagePath = (path: string) => `/og/${ogId(path)}.png`;

export interface PageSeo {
  path: string;
  title: string;
  description: string;
  /** Set for the home page, whose title is used as-is without the brand suffix. */
  absoluteTitle?: boolean;
  type?: 'website' | 'article';
  noindex?: boolean;
}

/** Metadata for a page: canonical URL, Open Graph and Twitter cards with the generated image. */
export function pageMetadata({
  path,
  title,
  description,
  absoluteTitle,
  type = 'website',
  noindex,
}: PageSeo): Metadata {
  const image = { url: ogImagePath(path), width: 1200, height: 630, alt: title };
  const fullTitle = absoluteTitle ? title : `${title} | ${site.name}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type,
      url: path,
      siteName: site.name,
      title: fullTitle,
      description,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [image.url] },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

type JsonLdValue = Record<string, unknown> | Record<string, unknown>[];

/** Structured data. `<` is escaped so content can never close the script element. */
export function JsonLd({ data }: { data: JsonLdValue }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}

export const ld = {
  organization: () => ({
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: site.name,
    url: site.url,
    logo: abs('/favicon.svg'),
    email: site.contact.supportEmail,
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'sales',
        email: site.contact.salesEmail,
        telephone: site.contact.phone,
      },
    ],
  }),
  website: () => ({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site.name,
    url: site.url,
  }),
  breadcrumbs: (items: { name: string; path: string }[]) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: abs(item.path),
    })),
  }),
  faq: (items: { q: string; a: string }[]) => ({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }),
  software: (opts: { name: string; description: string; path: string; offers?: object[] }) => ({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: opts.name,
    description: opts.description,
    url: abs(opts.path),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android, iOS',
    ...(opts.offers ? { offers: opts.offers } : {}),
  }),
  /** A free tool that runs in the browser. */
  webApplication: (opts: { name: string; description: string; path: string }) => ({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: opts.name,
    description: opts.description,
    url: abs(opts.path),
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Any (modern web browser)',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    provider: { '@type': 'Organization', name: site.name, url: site.url },
  }),
  article: (opts: { title: string; description: string; path: string; published: string }) => ({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: opts.title,
    description: opts.description,
    url: abs(opts.path),
    datePublished: opts.published,
    publisher: { '@type': 'Organization', name: site.name },
  }),
  definedTerm: (opts: { term: string; description: string; path: string }) => ({
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name: opts.term,
    description: opts.description,
    url: abs(opts.path),
    inDefinedTermSet: abs('/glossary/'),
  }),
};
