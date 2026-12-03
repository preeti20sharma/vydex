/**
 * Browser-direct uploads: Uppy's S3 multipart plugin, with every S3 step authorised by the API
 * (create, sign each part, list parts to resume, complete, abort). The file bytes go straight to
 * object storage; the API only sees small JSON calls.
 *
 * Upload state lives in a Zustand store so the upload panel survives navigation, and processing
 * progress (from the notifications WebSocket) lands on the same rows. Uppy itself loads with the
 * first upload, keeping it out of the dashboard's initial bundle.
 */
import type { Uppy, UppyFile } from '@uppy/core';
import { create } from 'zustand';

import { api, unwrap, type VideoStatus } from './api';
import { queryClient } from './queries';
import { invalidateLibrary } from './videos';

const MIB = 1024 * 1024;
const MIN_PART = 8 * MIB;
const MAX_PARTS = 10_000;

/** Same rule as the API: whole MiB, at least 8 MiB, under 10,000 parts. */
export function partSize(size: number): number {
  const needed = Math.ceil(size / (MAX_PARTS - 100));
  return Math.max(MIN_PART, Math.ceil(needed / MIB) * MIB);
}

export type UploadPhase = 'uploading' | 'processing' | 'ready' | 'failed' | 'error' | 'cancelled';

export interface UploadItem {
  fileId: string;
  name: string;
  size: number;
  videoId?: string;
  phase: UploadPhase;
  /** 0-1 while uploading, 0-100 while processing. */
  uploaded: number;
  processing: number;
  error?: string;
}

interface UploadState {
  items: UploadItem[];
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  upsert: (fileId: string, changes: Partial<UploadItem>) => void;
  onVideoProgress: (videoId: string, status: VideoStatus, progress: number) => void;
  clearFinished: () => void;
}

export const useUploads = create<UploadState>((set) => ({
  items: [],
  panelOpen: false,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  upsert: (fileId, changes) =>
    set((state) => {
      const exists = state.items.some((i) => i.fileId === fileId);
      const items = exists
        ? state.items.map((i) => (i.fileId === fileId ? { ...i, ...changes } : i))
        : [
            ...state.items,
            {
              fileId,
              name: '',
              size: 0,
              phase: 'uploading' as UploadPhase,
              uploaded: 0,
              processing: 0,
              ...changes,
            },
          ];
      return { items };
    }),
  onVideoProgress: (videoId, status, progress) =>
    set((state) => ({
      items: state.items.map((i) => {
        if (i.videoId !== videoId || i.phase === 'uploading' || i.phase === 'cancelled') return i;
        const phase: UploadPhase =
          status === 'ready' ? 'ready' : status === 'failed' ? 'failed' : 'processing';
        return { ...i, phase, processing: Math.max(i.processing, progress) };
      }),
    })),
  clearFinished: () =>
    set((state) => ({
      items: state.items.filter((i) => i.phase === 'uploading' || i.phase === 'processing'),
    })),
}));

type Meta = { folder?: number | null; videoId?: string };
type Body = Record<string, never>;

let instance: Uppy<Meta, Body> | null = null;
let loading: Promise<Uppy<Meta, Body>> | null = null;

function videoIdOf(uppy: Uppy<Meta, Body>, file: UppyFile<Meta, Body>): string {
  const id = uppy.getFile(file.id)?.meta.videoId ?? file.meta.videoId;
  if (!id) throw new Error('This upload has not started yet.');
  return id;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The upload failed.';
}

export function getUppy(): Promise<Uppy<Meta, Body>> {
  loading ??= createUppy().then((uppy) => (instance = uppy));
  return loading;
}

async function createUppy(): Promise<Uppy<Meta, Body>> {
  const [{ default: Uppy }, { default: AwsS3 }] = await Promise.all([
    import('@uppy/core'),
    import('@uppy/aws-s3'),
  ]);
  const uppy = new Uppy<Meta, Body>({ autoProceed: true, allowMultipleUploadBatches: true });
  const store = useUploads.getState;

  uppy.use(AwsS3<Meta, Body>, {
    shouldUseMultipart: true,
    limit: 3,
    retryDelays: [0, 1000, 3000, 5000, 10000],
    getChunkSize: (file) => partSize(file.size),
    async createMultipartUpload(file) {
      const created = await unwrap(
        api.POST('/api/app/uploads/', {
          body: {
            filename: file.name ?? 'video.mp4',
            size: file.size ?? 0,
            content_type: file.type ?? '',
            folder: file.meta.folder ?? null,
          },
        }),
      );
      uppy.setFileMeta(file.id, { videoId: created.video.id });
      store().upsert(file.id, { videoId: created.video.id });
      void invalidateLibrary(queryClient);
      return { uploadId: created.upload.upload_id, key: created.upload.key };
    },
    async signPart(file, { partNumber }) {
      const [signed] = await unwrap(
        api.POST('/api/app/uploads/{video_id}/parts/', {
          params: { path: { video_id: videoIdOf(uppy, file) } },
          body: { part_numbers: [partNumber] },
        }),
      );
      return { method: 'PUT', url: signed!.url };
    },
    async listParts(file) {
      const parts = await unwrap(
        api.GET('/api/app/uploads/{video_id}/parts/', {
          params: { path: { video_id: videoIdOf(uppy, file) } },
        }),
      );
      return parts.map((p) => ({ PartNumber: p.part_number, Size: p.size, ETag: p.etag }));
    },
    async completeMultipartUpload(file, { parts }) {
      await unwrap(
        api.POST('/api/app/uploads/{video_id}/complete/', {
          params: { path: { video_id: videoIdOf(uppy, file) } },
          body: {
            parts: parts.map((p) => ({ part_number: p.PartNumber!, etag: p.ETag! })),
          },
        }),
      );
      return {};
    },
    async abortMultipartUpload(file) {
      const id = uppy.getFile(file.id)?.meta.videoId;
      if (id) {
        await unwrap(
          api.DELETE('/api/app/uploads/{video_id}/', { params: { path: { video_id: id } } }),
        ).catch(() => undefined);
      }
    },
  });

  uppy.on('file-added', (file) =>
    store().upsert(file.id, { name: file.name ?? 'video', size: file.size ?? 0 }),
  );
  uppy.on('upload-progress', (file, progress) => {
    if (!file || !progress.bytesTotal) return;
    store().upsert(file.id, { uploaded: progress.bytesUploaded / progress.bytesTotal });
  });
  uppy.on('upload-success', (file) => {
    if (!file) return;
    store().upsert(file.id, { phase: 'processing', uploaded: 1 });
    void invalidateLibrary(queryClient);
  });
  uppy.on('upload-error', (file, error) => {
    if (!file) return;
    store().upsert(file.id, { phase: 'error', error: message(error) });
    void invalidateLibrary(queryClient);
  });
  uppy.on('file-removed', (file) => {
    const item = store().items.find((i) => i.fileId === file.id);
    if (item?.phase === 'uploading') store().upsert(file.id, { phase: 'cancelled' });
    void invalidateLibrary(queryClient);
  });

  return uppy;
}

/** Queue files for upload into a folder (null = library root). */
export async function startUploads(files: File[], folder: number | null): Promise<void> {
  useUploads.getState().setPanelOpen(true);
  const uppy = await getUppy();
  for (const file of files) {
    try {
      uppy.addFile({ name: file.name, type: file.type, data: file, meta: { folder } });
    } catch (error) {
      // Uppy refuses exact duplicates of a file already in the queue.
      useUploads.getState().upsert(`rejected-${file.name}-${file.size}`, {
        name: file.name,
        size: file.size,
        phase: 'error',
        error: message(error),
      });
    }
  }
}

export function cancelUpload(fileId: string): void {
  if (instance?.getFile(fileId)) instance.removeFile(fileId);
  else useUploads.getState().upsert(fileId, { phase: 'cancelled' });
}

export function retryUpload(fileId: string): void {
  if (!instance?.getFile(fileId)) return;
  useUploads.getState().upsert(fileId, { phase: 'uploading', error: undefined });
  void instance.retryUpload(fileId);
}

export function hasActiveUploads(): boolean {
  return useUploads.getState().items.some((i) => i.phase === 'uploading');
}
