/** Search over FAQ categories, shared by the FAQ hub and its tests. */

/** Lower-cases and strips accents so "caché" matches "cache". */
export const normalise = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Questions whose text or answer contains every word of the query. */
export function filterFaq<T extends { items: { q: string; a: string }[] }>(
  categories: T[],
  query: string,
): T[] {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  if (!words.length) return categories;
  return categories
    .map((c) => ({
      ...c,
      items: c.items.filter((item) => {
        const text = normalise(`${item.q} ${item.a}`);
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((c) => c.items.length > 0);
}
