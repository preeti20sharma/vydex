/**
 * Shapes of the marketing content. Content files in this folder are plain data: editing copy never
 * means touching a component. Every collection is parsed with these schemas when the site builds,
 * so a missing field or a link to a page that does not exist fails the build instead of shipping.
 */
import { z } from 'zod';

/** Icons content may reference by name. `components/icons.tsx` maps each to an MUI icon. */
export const ICON_NAMES = [
  'shield',
  'lock',
  'key',
  'watermark',
  'radar',
  'block',
  'palette',
  'code',
  'phone',
  'live',
  'captions',
  'globe',
  'upload',
  'analytics',
  'plugin',
  'school',
  'movie',
  'business',
  'health',
  'sports',
  'finance',
  'gavel',
  'speed',
  'devices',
  'verified',
  'timer',
  'chat',
  'poll',
  'download-off',
  'fingerprint',
  'bolt',
  'translate',
  'folder',
  'webhook',
  'support',
  'cloud',
  'chapters',
  'team',
  'payments',
  'search',
  'heart',
  'rocket',
  'calculate',
  'compress',
  'play',
  'tools',
] as const;
export const iconName = z.enum(ICON_NAMES);
export type IconName = z.infer<typeof iconName>;

/** Interactive UI mocks a page can show. Each is a client component in `components/mocks`. */
export const MOCK_NAMES = [
  'player',
  'watermark',
  'piracy',
  'chapters',
  'captions',
  'cdn-map',
  'upload',
  'devices',
  'app-integrity',
  'code',
  'live',
  'analytics',
] as const;
export const mockName = z.enum(MOCK_NAMES);
export type MockName = z.infer<typeof mockName>;

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case slug');
const nonEmpty = z.string().trim().min(1);

export const seoSchema = z.object({
  /** Under ~60 characters; the brand name is appended by the layout. */
  title: nonEmpty.max(70),
  /** 120 to 160 characters reads best in search results. */
  description: nonEmpty.min(50).max(170),
});

export const heroSchema = z.object({
  eyebrow: nonEmpty,
  title: nonEmpty,
  lede: nonEmpty,
});

export const faqItemSchema = z.object({ q: nonEmpty, a: nonEmpty });
export type FaqItem = z.infer<typeof faqItemSchema>;

// ----------------------------------------------------------------------------- features

export const featureSchema = z.object({
  slug,
  /** Short name used in menus and cards, e.g. "Dynamic watermarking". */
  name: nonEmpty,
  /** One line under the name in the mega-menu and feature grids (max ~70 characters). */
  summary: nonEmpty.max(90),
  icon: iconName,
  group: z.enum(['protect', 'stream', 'build', 'insights']),
  hero: heroSchema,
  mock: mockName,
  highlights: z
    .array(z.object({ title: nonEmpty, body: nonEmpty, icon: iconName }))
    .min(3)
    .max(6),
  steps: z
    .array(z.object({ title: nonEmpty, body: nonEmpty }))
    .min(3)
    .max(4),
  specs: z.array(z.object({ label: nonEmpty, value: nonEmpty })).max(8),
  faqs: z.array(faqItemSchema).min(2).max(5),
  related: z.array(slug).min(2).max(3),
  seo: seoSchema,
});
export type Feature = z.infer<typeof featureSchema>;

// ----------------------------------------------------------------------------- solutions

export const solutionSchema = z.object({
  slug,
  name: nonEmpty,
  summary: nonEmpty.max(90),
  icon: iconName,
  hero: heroSchema,
  /** Short trust line shown as a badge under the hero, e.g. "Built for LMS platforms". */
  badge: nonEmpty.max(60),
  problems: z
    .array(z.object({ problem: nonEmpty, solution: nonEmpty, icon: iconName }))
    .min(3)
    .max(4),
  /** Feature slugs shown in the feature grid. */
  features: z.array(slug).min(4).max(6),
  /** Testimonial ids. */
  testimonials: z.array(slug).min(1).max(3),
  seo: seoSchema,
});
export type Solution = z.infer<typeof solutionSchema>;

// ----------------------------------------------------------------------------- testimonials

export const testimonialSchema = z.object({
  id: slug,
  quote: nonEmpty.max(240),
  name: nonEmpty,
  role: nonEmpty,
  company: nonEmpty,
});
export type TestimonialEntry = z.infer<typeof testimonialSchema>;

// ----------------------------------------------------------------------------- FAQ hub

export const faqCategorySchema = z.object({
  id: slug,
  title: nonEmpty,
  description: nonEmpty,
  icon: iconName,
  items: z.array(faqItemSchema).min(3),
});
export type FaqCategory = z.infer<typeof faqCategorySchema>;

// ----------------------------------------------------------------------------- glossary

export const glossaryCategorySchema = z.object({
  id: slug,
  title: nonEmpty,
  description: nonEmpty,
});

export const glossaryTermSchema = z.object({
  slug,
  term: nonEmpty,
  category: slug,
  /** One-sentence definition used on the index and in the meta description. */
  short: nonEmpty.max(170),
  /** Body paragraphs. */
  body: z.array(nonEmpty).min(2).max(6),
  related: z.array(slug).max(4),
  /** Optional feature page that puts the term into practice. */
  feature: slug.optional(),
});
export type GlossaryTerm = z.infer<typeof glossaryTermSchema>;

// ----------------------------------------------------------------------------- comparisons

const comparisonValue = z.union([z.boolean(), nonEmpty]);

export const comparisonSchema = z.object({
  slug,
  /** Column label for the alternative, e.g. "Self-hosted HLS". */
  alternative: nonEmpty,
  hero: heroSchema,
  sections: z
    .array(
      z.object({
        title: nonEmpty,
        rows: z
          .array(
            z.object({
              label: nonEmpty,
              tooltip: nonEmpty,
              us: comparisonValue,
              them: comparisonValue,
            }),
          )
          .min(2),
      }),
    )
    .min(2),
  /** When the alternative is the better choice: shown honestly on the page. */
  whenAlternativeFits: z.array(nonEmpty).min(1).max(4),
  seo: seoSchema,
});
export type Comparison = z.infer<typeof comparisonSchema>;

// ----------------------------------------------------------------------------- customer stories

export const storyMetaSchema = z.object({
  slug,
  title: nonEmpty,
  company: nonEmpty,
  segment: slug,
  summary: nonEmpty.max(200),
  metrics: z
    .array(z.object({ value: nonEmpty, label: nonEmpty }))
    .min(2)
    .max(3),
  publishedAt: z.iso.date(),
  seo: seoSchema,
});
export type StoryMeta = z.infer<typeof storyMetaSchema>;

// ----------------------------------------------------------------------------- free tools

/** Tool pages. Each slug has its own route folder under `app/tools/` with its client component. */
export const TOOL_SLUGS = [
  'vod-bandwidth-calculator',
  'live-bandwidth-calculator',
  'video-compressor',
  'caption-generator',
  'hls-player-test',
  'dash-player-test',
] as const;

export const toolSchema = z.object({
  slug: z.enum(TOOL_SLUGS),
  /** Short name used in menus, cards and the "More tools" list. */
  name: nonEmpty.max(40),
  /** One line under the name on cards and in menus. */
  summary: nonEmpty.max(90),
  icon: iconName,
  hero: z.object({ title: nonEmpty, lede: nonEmpty }),
  /** Short facts shown as chips under the hero, e.g. "Runs in your browser". */
  chips: z.array(nonEmpty.max(40)).min(1).max(4),
  /** The right-rail sales card. */
  pitch: z.object({ title: nonEmpty.max(60), body: nonEmpty.max(220) }),
  /** "How it works" notes under the tool. */
  notes: z
    .array(z.object({ title: nonEmpty, body: nonEmpty }))
    .min(2)
    .max(4),
  seo: seoSchema,
});
export type Tool = z.infer<typeof toolSchema>;
export type ToolSlug = Tool['slug'];
