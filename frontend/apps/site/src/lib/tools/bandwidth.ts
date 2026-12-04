/**
 * Bandwidth math for the VOD and live calculators. Units are decimal (1 GB = 1,000 MB), the way
 * hosting plans and CDN bills count them.
 */

export type ResolutionId = '2160p' | '1080p' | '720p' | '480p' | '360p';

export interface ResolutionPreset {
  id: ResolutionId;
  label: string;
  /** Typical H.264 average bitrate for this rung of an adaptive ladder, in kbps. */
  kbps: number;
}

export const RESOLUTION_PRESETS: readonly ResolutionPreset[] = [
  { id: '2160p', label: '4K', kbps: 16000 },
  { id: '1080p', label: '1080p', kbps: 5000 },
  { id: '720p', label: '720p', kbps: 2800 },
  { id: '480p', label: '480p', kbps: 1400 },
  { id: '360p', label: '360p', kbps: 800 },
];

/** The preset whose bitrate is exactly `kbps`, if any. */
export const presetForBitrate = (kbps: number) =>
  RESOLUTION_PRESETS.find((p) => p.kbps === kbps) ?? null;

/** Megabytes one viewer downloads: bitrate_kbps × minutes × 60 / 8 / 1000. */
export function perViewerMB(bitrateKbps: number, minutes: number): number {
  if (!(bitrateKbps > 0) || !(minutes > 0)) return 0;
  return (bitrateKbps * minutes * 60) / 8 / 1000;
}

/** Gigabytes for an audience: per-viewer MB × viewers / 1000. */
export function totalGB(perViewer: number, viewers: number): number {
  if (!(perViewer > 0) || !(viewers > 0)) return 0;
  return (perViewer * viewers) / 1000;
}

export interface VodInput {
  bitrateKbps: number;
  viewers: number;
  /** Average minutes each viewer watches. */
  minutes: number;
}

export interface VodResult {
  perViewerMB: number;
  totalGB: number;
  watchHours: number;
}

export function vodBandwidth({ bitrateKbps, viewers, minutes }: VodInput): VodResult {
  const mb = perViewerMB(bitrateKbps, minutes);
  return {
    perViewerMB: mb,
    totalGB: totalGB(mb, viewers),
    watchHours: viewers > 0 && minutes > 0 ? (viewers * minutes) / 60 : 0,
  };
}

export interface LiveInput {
  bitrateKbps: number;
  concurrentViewers: number;
  /** Length of the stream in minutes. */
  durationMinutes: number;
}

export interface LiveResult {
  perViewerMB: number;
  totalGB: number;
  /** Delivery rate needed at peak, in megabits per second: bitrate × concurrent viewers. */
  peakMbps: number;
}

/** Every concurrent viewer is assumed to watch the whole stream. */
export function liveBandwidth({
  bitrateKbps,
  concurrentViewers,
  durationMinutes,
}: LiveInput): LiveResult {
  const mb = perViewerMB(bitrateKbps, durationMinutes);
  return {
    perViewerMB: mb,
    totalGB: totalGB(mb, concurrentViewers),
    peakMbps:
      bitrateKbps > 0 && concurrentViewers > 0 ? (bitrateKbps * concurrentViewers) / 1000 : 0,
  };
}

const num = (value: number, digits: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(value);

/** A data amount in MB, GB or TB with sensible precision. Input is in MB. */
export function formatMB(mb: number): string {
  if (mb >= 1_000_000) return `${num(mb / 1_000_000, 2)} TB`;
  if (mb >= 1000) return `${num(mb / 1000, 2)} GB`;
  return `${num(mb, mb < 10 ? 2 : 1)} MB`;
}

/** Input is in GB. */
export const formatGB = (gb: number) => formatMB(gb * 1000);

/** Input is in Mbps. */
export function formatMbps(mbps: number): string {
  if (mbps >= 1000) return `${num(mbps / 1000, 2)} Gbps`;
  return `${num(mbps, mbps < 10 ? 2 : 1)} Mbps`;
}

/** Input is in kbps. */
export function formatKbps(kbps: number): string {
  return kbps >= 1000 ? `${num(kbps / 1000, 2)} Mbps` : `${num(kbps, 0)} kbps`;
}
