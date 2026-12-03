/** Shared API fixtures for page and component tests. */
import type { VideoDetail } from '../lib/api';

export const VIDEO_ID = 'c'.repeat(32);

export function videoDetail(overrides: Record<string, unknown> = {}): VideoDetail {
  return {
    id: VIDEO_ID,
    title: 'Intro lesson',
    description: '',
    status: 'ready',
    progress: 100,
    error_code: '',
    error_message: '',
    folder: null,
    folder_path: [],
    tags: [],
    duration: 754,
    width: 1920,
    height: 1080,
    fps: 30,
    video_codec: 'h264',
    audio_codec: 'aac',
    has_audio: true,
    version: 1,
    source_filename: 'intro.mp4',
    source_size: 1_000_000,
    storage_bytes: 3_000_000,
    thumbnail_url: null,
    poster_url: null,
    encryption: 'AES-128 (HLS) · ClearKey (DASH)',
    created_by: 'Ada Lovelace',
    created_at: '2026-12-01T10:00:00Z',
    uploaded_at: '2026-12-01T10:00:00Z',
    ready_at: '2026-12-01T10:05:00Z',
    deleted_at: null,
    purge_after: null,
    ...overrides,
  } as unknown as VideoDetail;
}
