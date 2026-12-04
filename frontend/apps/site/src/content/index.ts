/**
 * Validated content. Importing from here (not from the individual files) guarantees that every
 * collection matched its schema and that every cross-reference points at something that exists.
 * Any problem throws while the site builds, naming the file and field.
 */
import { z } from 'zod';

import { comparisons as rawComparisons } from './comparisons';
import { faqCategories as rawFaq } from './faq';
import { features as rawFeatures } from './features';
import { glossaryCategories as rawGlossaryCategories, glossaryTerms as rawTerms } from './glossary';
import {
  comparisonSchema,
  faqCategorySchema,
  featureSchema,
  glossaryCategorySchema,
  glossaryTermSchema,
  solutionSchema,
  storyMetaSchema,
  testimonialSchema,
  toolSchema,
  TOOL_SLUGS,
  type StoryMeta,
  type ToolSlug,
} from './schema';
import { solutions as rawSolutions } from './solutions';
import { stories as rawStories } from './stories';
import { testimonials as rawTestimonials } from './testimonials';
import { tools as rawTools } from './tools';

function parse<T extends z.ZodType>(name: string, schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`Invalid content in ${name}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function unique<T>(name: string, items: T[], key: (item: T) => string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) throw new Error(`Duplicate id "${k}" in ${name}`);
    seen.add(k);
  }
}

function refs(name: string, values: string[], known: Set<string>): void {
  const missing = values.filter((v) => !known.has(v));
  if (missing.length) throw new Error(`${name} references unknown ids: ${missing.join(', ')}`);
}

export const features = parse('features.ts', z.array(featureSchema), rawFeatures);
export const solutions = parse('solutions.ts', z.array(solutionSchema), rawSolutions);
export const testimonials = parse('testimonials.ts', z.array(testimonialSchema), rawTestimonials);
export const faqCategories = parse('faq.ts', z.array(faqCategorySchema), rawFaq);
export const glossaryCategories = parse(
  'glossary.ts (categories)',
  z.array(glossaryCategorySchema),
  rawGlossaryCategories,
);
export const glossaryTerms = parse('glossary.ts (terms)', z.array(glossaryTermSchema), rawTerms);
export const comparisons = parse('comparisons.ts', z.array(comparisonSchema), rawComparisons);
export const tools = parse('tools.ts', z.array(toolSchema), rawTools);
export const stories: { meta: StoryMeta; Body: (typeof rawStories)[number]['Body'] }[] =
  rawStories.map((s, i) => ({
    meta: parse(`stories/ (story ${i + 1})`, storyMetaSchema, s.meta),
    Body: s.Body,
  }));

// ----------------------------------------------------------------------------- integrity

const featureSlugs = new Set(features.map((f) => f.slug));
const testimonialIds = new Set(testimonials.map((t) => t.id));
const termSlugs = new Set(glossaryTerms.map((t) => t.slug));
const solutionSlugs = new Set(solutions.map((s) => s.slug));

unique('features.ts', features, (f) => f.slug);
unique('solutions.ts', solutions, (s) => s.slug);
unique('testimonials.ts', testimonials, (t) => t.id);
unique('faq.ts', faqCategories, (c) => c.id);
unique('glossary.ts', glossaryTerms, (t) => t.slug);
unique('comparisons.ts', comparisons, (c) => c.slug);
unique('stories/', stories, (s) => s.meta.slug);
unique('tools.ts', tools, (t) => t.slug);
// Each tool slug has a route folder in app/tools/ and needs content; the schema enum covers the reverse.
refs('tools.ts', [...TOOL_SLUGS], new Set(tools.map((t) => t.slug)));

for (const f of features) {
  refs(`features.ts "${f.slug}".related`, f.related, featureSlugs);
  if (f.related.includes(f.slug))
    throw new Error(`features.ts "${f.slug}" lists itself as related`);
}
for (const s of solutions) {
  refs(`solutions.ts "${s.slug}".features`, s.features, featureSlugs);
  refs(`solutions.ts "${s.slug}".testimonials`, s.testimonials, testimonialIds);
}
const glossaryCategoryIds = new Set(glossaryCategories.map((c) => c.id));
for (const t of glossaryTerms) {
  refs(`glossary.ts "${t.slug}".category`, [t.category], glossaryCategoryIds);
  refs(`glossary.ts "${t.slug}".related`, t.related, termSlugs);
  if (t.feature) refs(`glossary.ts "${t.slug}".feature`, [t.feature], featureSlugs);
}
for (const s of stories)
  refs(`stories/${s.meta.slug}.mdx segment`, [s.meta.segment], solutionSlugs);

// ----------------------------------------------------------------------------- lookups

const bySlug = <T extends { slug: string }>(items: T[]) => new Map(items.map((i) => [i.slug, i]));
const featureMap = bySlug(features);
const solutionMap = bySlug(solutions);
const termMap = bySlug(glossaryTerms);
const testimonialMap = new Map(testimonials.map((t) => [t.id, t]));

function must<T>(map: Map<string, T>, key: string, what: string): T {
  const value = map.get(key);
  if (!value) throw new Error(`Unknown ${what}: ${key}`);
  return value;
}

export const getFeature = (slug: string) => must(featureMap, slug, 'feature');
export const getSolution = (slug: string) => must(solutionMap, slug, 'solution');
export const getTerm = (slug: string) => must(termMap, slug, 'glossary term');
export const getTestimonial = (id: string) => must(testimonialMap, id, 'testimonial');
export const findFeature = (slug: string) => featureMap.get(slug);
export const findSolution = (slug: string) => solutionMap.get(slug);
export const findTerm = (slug: string) => termMap.get(slug);
export const findComparison = (slug: string) => comparisons.find((c) => c.slug === slug);
export const findStory = (slug: string) => stories.find((s) => s.meta.slug === slug);
export const getTool = (slug: ToolSlug) =>
  must(new Map(tools.map((t) => [t.slug, t])), slug, 'tool');

export const FEATURE_GROUPS = [
  { id: 'protect', title: 'Protect' },
  { id: 'stream', title: 'Stream' },
  { id: 'build', title: 'Build' },
  { id: 'insights', title: 'Measure' },
] as const;
