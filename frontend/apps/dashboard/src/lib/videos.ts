/**
 * Video library data: queries, mutations and the URL-backed filter state of the Videos page.
 */
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import {
  api,
  ApiError,
  unwrap,
  type Folder,
  type Tag,
  type VideoDetail,
  type VideoFiles,
  type VideoPage,
  type VideoStatus,
} from './api';
import { csrfToken, ensureCsrf } from './http';
import { keys } from './queries';

export type SortKey = 'newest' | 'oldest' | 'name' | '-name' | 'size';

export interface LibraryFilters {
  q?: string;
  folder?: string; // folder id, 'root', or undefined for all
  tag?: string;
  status?: string; // comma-separated
  sort?: SortKey;
  from?: string;
  to?: string;
  trash?: boolean;
  page?: number;
  limit?: number;
}

export const videoKeys = {
  all: ['videos'] as const,
  list: (f: LibraryFilters) => ['videos', 'list', f] as const,
  detail: (id: string) => ['videos', 'detail', id] as const,
  files: (id: string) => ['videos', 'files', id] as const,
  embeds: (id: string) => ['videos', 'embeds', id] as const,
  folders: ['folders'] as const,
  tags: ['tags'] as const,
};

export const STATUS_LABEL: Record<VideoStatus, string> = {
  uploading: 'Uploading',
  queued: 'Queued',
  processing: 'Processing',
  ready: 'Ready',
  failed: 'Failed',
};

export function useVideos(filters: LibraryFilters) {
  return useQuery<VideoPage>({
    queryKey: videoKeys.list(filters),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/videos/', {
          params: {
            query: {
              q: filters.q || undefined,
              folder: filters.folder,
              tag: filters.tag,
              status: filters.status,
              sort: filters.sort,
              from: filters.from,
              to: filters.to,
              trash: filters.trash || undefined,
              page: filters.page,
              limit: filters.limit,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

export function useVideo(id: string | null) {
  return useQuery<VideoDetail>({
    queryKey: videoKeys.detail(id ?? ''),
    queryFn: () =>
      unwrap(api.GET('/api/app/videos/{video_id}/', { params: { path: { video_id: id! } } })),
    enabled: !!id,
  });
}

export function useVideoFiles(id: string, enabled = true) {
  return useQuery<VideoFiles>({
    queryKey: videoKeys.files(id),
    queryFn: () =>
      unwrap(api.GET('/api/app/videos/{video_id}/files/', { params: { path: { video_id: id } } })),
    enabled,
  });
}

export function useFolders() {
  return useQuery<Folder[]>({
    queryKey: videoKeys.folders,
    queryFn: () => unwrap(api.GET('/api/app/folders/')),
  });
}

export function useTags() {
  return useQuery<Tag[]>({
    queryKey: videoKeys.tags,
    queryFn: () => unwrap(api.GET('/api/app/tags/')),
  });
}

/** Anything that changes the library refreshes lists, folders, tags and the usage card. */
export function invalidateLibrary(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: videoKeys.all }),
    client.invalidateQueries({ queryKey: videoKeys.folders }),
    client.invalidateQueries({ queryKey: videoKeys.tags }),
    client.invalidateQueries({ queryKey: keys.me }),
  ]);
}

export interface VideoChanges {
  title?: string;
  description?: string;
  folder?: number | null;
  tags?: string[];
}

export function useUpdateVideo(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (changes: VideoChanges) =>
      unwrap(
        api.PATCH('/api/app/videos/{video_id}/', {
          params: { path: { video_id: id } },
          body: changes,
        }),
      ),
    onSuccess: async (video) => {
      client.setQueryData(videoKeys.detail(id), video);
      await invalidateLibrary(client);
    },
  });
}

export type BulkAction = 'move' | 'tag' | 'untag' | 'trash' | 'restore' | 'purge';

export function useBulk() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      ids: string[];
      action: BulkAction;
      folder?: number | null;
      tags?: string[];
    }) => unwrap(api.POST('/api/app/videos/bulk/', { body })),
    onSuccess: () => invalidateLibrary(client),
  });
}

export function useTrashVideo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, permanent }: { id: string; permanent?: boolean }) =>
      unwrap(
        api.DELETE('/api/app/videos/{video_id}/', {
          params: { path: { video_id: id }, query: permanent ? { permanent: true } : {} },
        }),
      ),
    onSuccess: () => invalidateLibrary(client),
  });
}

export function useRestoreVideo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/restore/', { params: { path: { video_id: id } } }),
      ),
    onSuccess: () => invalidateLibrary(client),
  });
}

export function useRetryVideo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/api/app/videos/{video_id}/retry/', { params: { path: { video_id: id } } })),
    onSuccess: () => invalidateLibrary(client),
  });
}

export function useEmbeds(id: string) {
  return useQuery({
    queryKey: videoKeys.embeds(id),
    queryFn: () =>
      unwrap(api.GET('/api/app/videos/{video_id}/embeds/', { params: { path: { video_id: id } } })),
  });
}

export function useCreateEmbed(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { label: string; days: number; domains: string; watermark: string }) =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/embeds/', {
          params: { path: { video_id: id } },
          body,
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: videoKeys.embeds(id) }),
  });
}

export function useRevokeEmbed(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (embed: number) =>
      unwrap(
        api.DELETE('/api/app/videos/{video_id}/embeds/{id}/', {
          params: { path: { video_id: id, id: embed } },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: videoKeys.embeds(id) }),
  });
}

/** A 10-minute player link for the signed-in person. */
export function usePreview() {
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/preview/', { params: { path: { video_id: id } } }),
      ),
  });
}

export function useSwapIds() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { a: string; b: string }) =>
      unwrap(api.POST('/api/app/videos/swap-ids/', { body })),
    onSuccess: () => invalidateLibrary(client),
  });
}

export function useImportUrl() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { url: string; title?: string; folder?: number | null }) =>
      unwrap(api.POST('/api/app/videos/import-url/', { body })),
    onSuccess: () => invalidateLibrary(client),
  });
}

/** Multipart poster upload (openapi-fetch would JSON-encode the file). */
export async function uploadPoster(id: string, file: File): Promise<VideoDetail> {
  await ensureCsrf();
  const form = new FormData();
  form.append('file', file);
  let response: Response;
  try {
    response = await fetch(`/api/app/videos/${encodeURIComponent(id)}/poster/`, {
      method: 'POST',
      body: form,
      credentials: 'include',
      headers: { 'X-CSRFToken': csrfToken() },
    });
  } catch {
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const details = (body.details ?? {}) as Record<string, string[]>;
    const first = Object.values(details).flat()[0];
    throw new ApiError(
      response.status,
      String(body.code ?? 'error'),
      String(first ?? body.message ?? 'The poster could not be uploaded.'),
      details,
    );
  }
  return body as unknown as VideoDetail;
}

export function usePosterUpload(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadPoster(id, file),
    onSuccess: async (video) => {
      client.setQueryData(videoKeys.detail(id), video);
      await invalidateLibrary(client);
    },
  });
}

export function usePosterFrame(id: string) {
  return useMutation({
    mutationFn: (time: number) =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/poster/', {
          params: { path: { video_id: id } },
          body: { time },
        }),
      ),
  });
}

export function useFolderMutations() {
  const client = useQueryClient();
  const done = () => invalidateLibrary(client);
  return {
    create: useMutation({
      mutationFn: (body: { name: string; parent: number | null }) =>
        unwrap(api.POST('/api/app/folders/', { body })),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: number; name?: string; parent?: number | null }) =>
        unwrap(api.PATCH('/api/app/folders/{id}/', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (id: number) =>
        unwrap(api.DELETE('/api/app/folders/{id}/', { params: { path: { id } } })),
      onSuccess: done,
    }),
  };
}

// ----------------------------------------------------------------------------- formatting

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Folder ids from the root down to `id`, for breadcrumbs. */
export function folderPath(folders: Folder[] | undefined, id: number | null): Folder[] {
  if (!folders || id == null) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: Folder[] = [];
  let node = byId.get(id);
  while (node && path.length < 10) {
    path.unshift(node);
    node = node.parent != null ? byId.get(node.parent) : undefined;
  }
  return path;
}
