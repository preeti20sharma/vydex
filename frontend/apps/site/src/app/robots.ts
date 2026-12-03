import type { MetadataRoute } from 'next';

import { abs } from '@/content/site';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/app/'] }],
    sitemap: abs('/sitemap.xml'),
  };
}
