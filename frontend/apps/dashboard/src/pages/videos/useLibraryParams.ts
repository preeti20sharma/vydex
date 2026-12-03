/**
 * The Videos page keeps its whole state in the URL (filters, page, layout, open drawer), so a
 * view can be bookmarked, shared with a teammate and restored with the back button.
 */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

import type { LibraryFilters, SortKey } from '../../lib/videos';

export type Layout = 'grid' | 'list';

const SORTS: SortKey[] = ['newest', 'oldest', 'name', '-name', 'size'];
export const PAGE_SIZE = { grid: 24, list: 25 } as const;
const LAYOUT_KEY = 'vaultstream.videos.layout';

type Changes = Record<string, string | number | null | undefined>;

function storedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

export function useLibraryParams() {
  const [params, setParams] = useSearchParams();

  const layout: Layout = (params.get('layout') as Layout | null) ?? storedLayout();
  const trash = params.get('view') === 'trash';
  const sortParam = params.get('sort') as SortKey | null;

  const filters: LibraryFilters = useMemo(
    () => ({
      q: params.get('q') ?? undefined,
      folder: trash ? undefined : (params.get('folder') ?? undefined),
      tag: params.get('tag') ?? undefined,
      status: params.get('status') ?? undefined,
      sort: sortParam && SORTS.includes(sortParam) ? sortParam : 'newest',
      from: params.get('from') ?? undefined,
      to: params.get('to') ?? undefined,
      trash: trash || undefined,
      page: Math.max(1, Number(params.get('page')) || 1),
      limit: PAGE_SIZE[layout],
    }),
    [params, trash, sortParam, layout],
  );

  /** Merge changes into the URL; any filter change goes back to page 1. */
  const update = useCallback(
    (changes: Changes, { keepPage = false, push = false } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(changes)) {
            if (value == null || value === '') next.delete(key);
            else next.set(key, String(value));
          }
          if (!keepPage && !('page' in changes)) next.delete('page');
          return next;
        },
        { replace: !push },
      );
    },
    [setParams],
  );

  const setLayout = useCallback(
    (next: Layout) => {
      try {
        localStorage.setItem(LAYOUT_KEY, next);
      } catch {
        // Private mode: the URL still carries it.
      }
      update({ layout: next });
    },
    [update],
  );

  const openVideo = useCallback(
    (id: string | null) => update({ video: id }, { keepPage: true, push: !!id }),
    [update],
  );

  return {
    filters,
    layout,
    trash,
    videoId: params.get('video'),
    uploadRequested: params.get('upload') === '1',
    update,
    setLayout,
    openVideo,
  };
}
