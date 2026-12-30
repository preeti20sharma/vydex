import CheckRounded from '@mui/icons-material/CheckRounded';
import { Reveal } from '@vaultstream/ui';
import NextLink from 'next/link';

import { IconBadge } from '@/components/icons';
import { Mock } from '@/components/mocks/Mock';
import { CtaBand, FeatureGrid, PageHero } from '@/components/sections/Blocks';
import { Section, SectionHeading } from '@/components/sections/Section';
import { FEATURE_GROUPS, features, getFeature } from '@/content';
import type { MockName } from '@/content/schema';
import { metadataFor } from '@/lib/routes';

export const metadata = metadataFor('/features/');

/** Rows of the tour, in order. Copy comes from the feature content unless overridden here. */
const ROWS: { slug: string; mock: MockName; title?: string; body?: string; points?: string[] }[] = [
  { slug: 'drm', mock: 'player' },
  { slug: 'dynamic-watermarking', mock: 'watermark' },
  { slug: 'piracy-detection', mock: 'piracy' },
  {
    slug: 'custom-player',
    mock: 'chapters',
    title: 'Chapters that help people find their place',
    body: 'Add chapter markers by hand or through the API. Viewers jump straight to a topic, and the player remembers where they stopped.',
  },
  { slug: 'subtitles', mock: 'captions' },
  {
    slug: 'video-hosting',
    mock: 'cdn-map',
    title: 'Delivered from an edge near every viewer',
    body: 'Adaptive bitrate streaming over a multi-CDN network, with signed URLs that expire in minutes so segments cannot be hot-linked.',
    points: [
      'HLS and DASH, up to 4K',
      'Signed, short-lived segment URLs',
      'Automatic quality switching',
    ],
  },
  {
    slug: 'video-hosting',
    mock: 'upload',
    title: 'Upload from wherever your videos are',
    body: 'Drag files into the browser, import from a URL or an S3 bucket, or upload from your own app through the API. Transcoding starts automatically.',
    points: ['Resumable browser uploads', 'Bulk import from S3', 'Folders, tags and a 7-day trash'],
  },
  {
    slug: 'mobile-sdks',
    mock: 'devices',
    title: 'Protected playback in every major browser',
    body: 'The player picks the encrypted format each browser supports: DASH in Chrome, Edge and Firefox, and HLS in Safari and on iPhone.',
  },
  { slug: 'app-integrity', mock: 'app-integrity' },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        eyebrow="Features"
        title="Every layer between your upload and a trusted viewer"
        lede="Encryption stops copying, watermarks make recordings traceable and the piracy tracker shows you who is sharing. Here is how each part works."
        crumbs={[{ name: 'Features', path: '/features/' }]}
      />

      <div className="section-pad">
        <div className="content-width flex flex-col gap-24 md:gap-32">
          {ROWS.map((row, i) => {
            const f = getFeature(row.slug);
            const points = row.points ?? f.highlights.slice(0, 3).map((h) => h.title);
            return (
              <Reveal key={`${row.slug}-${row.mock}`}>
                <article
                  aria-labelledby={`row-${i}`}
                  className={`grid items-center gap-10 lg:grid-cols-2 lg:gap-16 ${i % 2 ? 'lg:[&>*:first-child]:order-2' : ''}`}
                >
                  <div>
                    <IconBadge name={f.icon} />
                    <h2 id={`row-${i}`} className="mt-5 font-heading text-h2 font-bold text-text">
                      {row.title ?? f.hero.title}
                    </h2>
                    <p className="mt-4 text-lg leading-relaxed text-text-muted">
                      {row.body ?? f.hero.lede}
                    </p>
                    <ul className="mt-6 flex flex-col gap-2.5">
                      {points.map((p) => (
                        <li key={p} className="flex gap-2 text-text">
                          <CheckRounded
                            fontSize="small"
                            className="mt-0.5 text-primary"
                            aria-hidden
                          />
                          {p}
                        </li>
                      ))}
                    </ul>
                    <NextLink
                      href={`/features/${f.slug}/`}
                      className="mt-6 inline-block font-semibold text-primary hover:underline"
                    >
                      More about {f.name.toLowerCase()} →
                    </NextLink>
                  </div>
                  <div className="min-w-0">
                    <Mock name={row.mock} />
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>

      <Section tone="muted" labelledBy="all-features">
        <SectionHeading
          id="all-features"
          eyebrow="All features"
          title="Explore each feature in depth"
        />
        <div className="flex flex-col gap-12">
          {FEATURE_GROUPS.map((g) => {
            const slugs = features.filter((f) => f.group === g.id).map((f) => f.slug);
            return slugs.length ? (
              <div key={g.id}>
                <h3 className="mb-5 font-heading text-h4 font-bold text-text">{g.title}</h3>
                <FeatureGrid slugs={slugs} />
              </div>
            ) : null;
          })}
        </div>
      </Section>
      <CtaBand />
    </>
  );
}
