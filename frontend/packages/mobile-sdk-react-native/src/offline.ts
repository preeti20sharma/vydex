/**
 * Offline downloads: the API surface a native release will implement. Every call rejects with
 * `NotImplementedError` in this preview.
 *
 * How it will work: your server mints an OTP with `offline: {allowed: true, rentalSeconds}` (the
 * deployment needs a DRM provider with persistent licenses, and the plan offline downloads).
 * `download()` starts a session with it, fetches the DRM-packaged renditions into app storage,
 * and asks the license service for a persistent license (`?offline=1`). The rental clock starts
 * at that first license; the CDM refuses to play the file after `rentalExpiry()`.
 */
import { NotImplementedError } from './errors';

export type DownloadStatus = 'queued' | 'downloading' | 'completed' | 'failed' | 'expired';

export interface OfflineDownload {
  id: string;
  videoId: string;
  title: string;
  status: DownloadStatus;
  /** 0 to 1. */
  progress: number;
  bytes: number;
  /** When the rental ends (ISO 8601); null until the persistent license is issued. */
  rentalExpiresAt: string | null;
}

export interface DownloadOptions {
  /** Height to download, e.g. 720; default the highest that fits `maxBytes`. */
  quality?: number;
  maxBytes?: number;
  title?: string;
  /** API host; defaults to the brand's production API. */
  apiUrl?: string;
}

const DETAIL =
  'Offline downloads need the native player (DRM persistent licenses), which is on the roadmap. The OTP and license APIs already support it.';

export const offlineSupport = { available: false, reason: DETAIL } as const;

function notImplemented(feature: string): Promise<never> {
  return Promise.reject(new NotImplementedError(feature, DETAIL));
}

/** Start downloading the video an OTP (minted with `offline.allowed`) plays. */
export function download(
  otp: string,
  playbackInfo: string,
  options: DownloadOptions = {},
): Promise<OfflineDownload> {
  void otp;
  void playbackInfo;
  void options;
  return notImplemented('download()');
}

export function listDownloads(): Promise<OfflineDownload[]> {
  return notImplemented('listDownloads()');
}

export function deleteDownload(id: string): Promise<void> {
  void id;
  return notImplemented('deleteDownload()');
}

/** When a download's rental ends, or null if it has no persistent license yet. */
export function rentalExpiry(id: string): Promise<Date | null> {
  void id;
  return notImplemented('rentalExpiry()');
}
