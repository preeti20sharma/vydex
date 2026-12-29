/** Chapters and caption tracks of one video. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';

import { api, ApiError, unwrap } from './api';
import { csrfToken, ensureCsrf } from './http';

export type Chapter = Schemas['Chapter'];
export type Subtitle = Schemas['Subtitle'];
export type SubtitleDetail = Schemas['SubtitleDetail'];
export type Cue = Schemas['Cue'];

export const playbackKeys = {
  chapters: (video: string) => ['chapters', video] as const,
  subtitles: (video: string) => ['subtitles', video] as const,
  subtitle: (video: string, id: number) => ['subtitles', video, id] as const,
};

// ----------------------------------------------------------------------------- chapters

export function useChapters(videoId: string) {
  return useQuery<Chapter[]>({
    queryKey: playbackKeys.chapters(videoId),
    queryFn: async () =>
      (
        await unwrap(
          api.GET('/api/app/videos/{video_id}/chapters/', {
            params: { path: { video_id: videoId } },
          }),
        )
      ).chapters,
  });
}

export function useSaveChapters(videoId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (chapters: Chapter[]) =>
      (
        await unwrap(
          api.PUT('/api/app/videos/{video_id}/chapters/', {
            params: { path: { video_id: videoId } },
            body: { chapters },
          }),
        )
      ).chapters,
    onSuccess: (chapters) => client.setQueryData(playbackKeys.chapters(videoId), chapters),
  });
}

// ----------------------------------------------------------------------------- subtitles

export function useSubtitles(videoId: string) {
  return useQuery<Subtitle[]>({
    queryKey: playbackKeys.subtitles(videoId),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/videos/{video_id}/subtitles/', {
          params: { path: { video_id: videoId } },
        }),
      ),
    // Generated tracks finish in the background; check back while any is still working.
    refetchInterval: (query) =>
      query.state.data?.some((s) => s.status === 'processing') ? 5000 : false,
  });
}

export function useSubtitle(videoId: string, id: number | null) {
  return useQuery<SubtitleDetail>({
    queryKey: playbackKeys.subtitle(videoId, id ?? 0),
    queryFn: () =>
      unwrap(
        api.GET('/api/app/videos/{video_id}/subtitles/{id}/', {
          params: { path: { video_id: videoId, id: id! } },
        }),
      ),
    enabled: id !== null,
  });
}

/** Multipart caption upload (openapi-fetch would JSON-encode the file). */
export async function uploadSubtitle(
  videoId: string,
  fields: { language: string; label: string; file: File },
): Promise<SubtitleDetail> {
  await ensureCsrf();
  const form = new FormData();
  form.append('language', fields.language);
  form.append('label', fields.label);
  form.append('file', fields.file);
  let response: Response;
  try {
    response = await fetch(`/api/app/videos/${encodeURIComponent(videoId)}/subtitles/`, {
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
      String(first ?? body.message ?? 'The caption file could not be uploaded.'),
      details,
    );
  }
  return body as unknown as SubtitleDetail;
}

function useInvalidateSubtitles(videoId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: playbackKeys.subtitles(videoId) });
}

export function useUploadSubtitle(videoId: string) {
  const invalidate = useInvalidateSubtitles(videoId);
  return useMutation({
    mutationFn: (fields: { language: string; label: string; file: File }) =>
      uploadSubtitle(videoId, fields),
    onSuccess: invalidate,
  });
}

export function useCreateSubtitle(videoId: string) {
  const invalidate = useInvalidateSubtitles(videoId);
  return useMutation({
    mutationFn: (body: { language: string; label: string; cues: Cue[] }) =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/subtitles/', {
          params: { path: { video_id: videoId } },
          body,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateSubtitle(videoId: string) {
  const invalidate = useInvalidateSubtitles(videoId);
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      language?: string;
      label?: string;
      enabled?: boolean;
      is_default?: boolean;
      cues?: Cue[];
    }) =>
      unwrap(
        api.PATCH('/api/app/videos/{video_id}/subtitles/{id}/', {
          params: { path: { video_id: videoId, id } },
          body,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteSubtitle(videoId: string) {
  const invalidate = useInvalidateSubtitles(videoId);
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api.DELETE('/api/app/videos/{video_id}/subtitles/{id}/', {
          params: { path: { video_id: videoId, id } },
        }),
      ),
    onSuccess: invalidate,
  });
}

// ----------------------------------------------------------------------------- time

/** 75.5 -> "1:15.5", 3725 -> "1:02:05". */
export function formatTimecode(seconds: number): string {
  const total = Math.max(0, seconds);
  const whole = Math.floor(total);
  const fraction = Math.round((total - whole) * 1000) / 1000;
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const sec = `${String(s).padStart(2, '0')}${fraction ? String(fraction).slice(1) : ''}`;
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "1:15", "01:02:05.5" or plain seconds "75" -> seconds; null when it doesn't parse. */
export function parseTimecode(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(value);
  if (!match) return null;
  const [, h, m, s] = match;
  const minutes = Number(m);
  const secs = Number(s);
  if (minutes >= 60 || secs >= 60) return null;
  return Number(h ?? 0) * 3600 + minutes * 60 + secs;
}
