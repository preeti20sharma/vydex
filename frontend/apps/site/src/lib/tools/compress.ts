/** Settings math for the in-browser video compressor. Nothing here touches the encoder. */

export type QualityPreset = 'high' | 'medium' | 'low';

export const BITRATE_MIN_KBPS = 200;
export const BITRATE_MAX_KBPS = 25000;

/** Video bitrate for each preset at 1080p; other sizes scale with the pixel count. */
const BASE_1080P_KBPS: Record<QualityPreset, number> = { high: 6000, medium: 3500, low: 1800 };

export const QUALITY_PRESETS: { value: QualityPreset; label: string; hint: string }[] = [
  { value: 'high', label: 'High', hint: 'Barely visible loss' },
  { value: 'medium', label: 'Medium', hint: 'Good balance' },
  { value: 'low', label: 'Low', hint: 'Smallest file' },
];

export const clampKbps = (kbps: number) =>
  Math.min(BITRATE_MAX_KBPS, Math.max(BITRATE_MIN_KBPS, Math.round(kbps / 50) * 50));

/** Target video bitrate for a preset at the output size, rounded to 50 kbps. */
export function presetBitrate(preset: QualityPreset, width: number, height: number): number {
  const pixels = width > 0 && height > 0 ? width * height : 1920 * 1080;
  return clampKbps(BASE_1080P_KBPS[preset] * (pixels / (1920 * 1080)));
}

export type MaxHeight = 'original' | 2160 | 1080 | 720 | 480;

/**
 * Output size after an optional height cap, keeping the aspect ratio and even dimensions (most
 * encoders need them). Videos already smaller than the cap keep their size.
 */
export function outputSize(
  width: number,
  height: number,
  maxHeight: MaxHeight,
): { width: number; height: number } {
  if (maxHeight === 'original' || height <= maxHeight) return { width, height };
  const scaledWidth = Math.round((width * maxHeight) / height / 2) * 2;
  return { width: scaledWidth, height: maxHeight };
}

/** Bytes for a duration at a video bitrate plus an audio bitrate, both in kbps. */
export function estimateBytes(durationSeconds: number, videoKbps: number, audioKbps = 128): number {
  if (!(durationSeconds > 0)) return 0;
  return Math.round(((videoKbps + audioKbps) * 1000 * durationSeconds) / 8);
}

/** Average bitrate of a whole file in kbps (video and audio together). */
export function averageKbps(bytes: number, durationSeconds: number): number {
  if (!(durationSeconds > 0)) return 0;
  return (bytes * 8) / durationSeconds / 1000;
}

/** "trip.mov" → "trip-compressed.mp4". */
export function compressedName(source: string): string {
  const base = source.replace(/\.[^./\\]+$/, '') || 'video';
  return `${base}-compressed.mp4`;
}

/** Share of the original saved, rounded; negative when the output is larger. */
export function savedPercent(before: number, after: number): number {
  if (!(before > 0)) return 0;
  return Math.round((1 - after / before) * 100);
}
