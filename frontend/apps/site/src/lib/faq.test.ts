import { describe, expect, it } from 'vitest';

import { filterFaq, normalise } from './faq';

const categories = [
  {
    id: 'security',
    items: [
      { q: 'Can someone download my videos?', a: 'Segments are encrypted with DRM.' },
      { q: 'Does the watermark show emails?', a: 'Yes, with the viewer’s IP too.' },
    ],
  },
  { id: 'billing', items: [{ q: 'Can I pay yearly?', a: 'Yearly billing saves money.' }] },
];

describe('filterFaq', () => {
  it('returns every category for an empty or blank query', () => {
    expect(filterFaq(categories, '')).toBe(categories);
    expect(filterFaq(categories, '   ')).toBe(categories);
  });

  it('matches questions and answers, needing every word', () => {
    const result = filterFaq(categories, 'download DRM');
    expect(result.map((c) => c.id)).toEqual(['security']);
    expect(result[0]!.items).toHaveLength(1);
    expect(filterFaq(categories, 'download yearly')).toEqual([]);
  });

  it('ignores case and accents', () => {
    expect(normalise('Caché DRM')).toBe('cache drm');
    expect(filterFaq(categories, 'YÉARLY').map((c) => c.id)).toEqual(['billing']);
  });
});
