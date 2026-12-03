import type { MetadataRoute } from 'next';

import { abs } from '@/content/site';
import { allRoutes } from '@/lib/routes';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return allRoutes().map((r) => ({
    url: abs(r.path),
    changeFrequency: r.priority >= 0.8 ? 'weekly' : 'monthly',
    priority: r.priority,
  }));
}
