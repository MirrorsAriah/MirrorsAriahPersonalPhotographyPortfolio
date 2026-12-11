import type { CollectionEntry } from 'astro:content';

/**
 * Sort works consistently across the home gallery and works index:
 * explicit `order` ascending first, then newest `publishDate` first.
 */
export function sortWorks<T extends CollectionEntry<'works'>>(works: readonly T[]): T[] {
  return [...works].sort((a, b) => {
    const orderA = a.data.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.data.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return b.data.publishDate.valueOf() - a.data.publishDate.valueOf();
  });
}
