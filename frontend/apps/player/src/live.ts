/**
 * Live-edge arithmetic for the LIVE badge and the DVR scrubber. Pure, so it can be tested
 * without a stream: the engine supplies the seekable range and the media its current time.
 */
import { spokenTime } from './format';

export interface SeekRange {
  start: number;
  end: number;
}

export const EMPTY_RANGE: SeekRange = { start: 0, end: 0 };

/**
 * How far behind the newest segment still counts as "live". Players sit a few segments back by
 * design, so the tolerance grows with the segment length: 6 s for low latency (1 s segments),
 * 12 s for normal (4 s segments).
 */
export function liveTolerance(segmentSeconds: number, latencyMode: 'low' | 'normal'): number {
  const segment = Number.isFinite(segmentSeconds) && segmentSeconds > 0 ? segmentSeconds : 4;
  return Math.max(latencyMode === 'low' ? 6 : 8, segment * 3);
}

export function validRange(range: SeekRange | null | undefined): range is SeekRange {
  return (
    !!range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start
  );
}

/** Seconds between the playhead and the live edge (0 when unknown). */
export function behindLive(range: SeekRange | null | undefined, currentTime: number): number {
  if (!validRange(range) || !Number.isFinite(currentTime)) return 0;
  return Math.max(0, range.end - currentTime);
}

/** Whether the viewer is watching live (true until the range is known, so the badge starts red). */
export function isAtLiveEdge(
  range: SeekRange | null | undefined,
  currentTime: number,
  tolerance: number,
): boolean {
  if (!validRange(range)) return true;
  return behindLive(range, currentTime) <= tolerance;
}

/** A seek target kept inside what the stream still has. */
export function clampToRange(range: SeekRange | null | undefined, time: number): number {
  if (!validRange(range)) return Math.max(0, Number.isFinite(time) ? time : 0);
  if (!Number.isFinite(time)) return range.end;
  return Math.min(range.end, Math.max(range.start, time));
}

/** The playhead's position in the DVR window, 0 to 100. */
export function dvrPercent(range: SeekRange | null | undefined, time: number): number {
  if (!validRange(range)) return 100;
  return ((clampToRange(range, time) - range.start) / (range.end - range.start)) * 100;
}

/** The time at `fraction` (0 to 1) of the DVR window: for pointer and number-key seeks. */
export function timeAtFraction(range: SeekRange | null | undefined, fraction: number): number {
  if (!validRange(range)) return 0;
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 1));
  return range.start + f * (range.end - range.start);
}

/** "-1:05" for the scrubber's time text. */
export function behindLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  if (total < 1) return 'Live';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `-${h > 0 ? `${h}:${pad(m)}` : m}:${pad(s)}`;
}

/** Screen-reader text: "2 minutes behind live", or "At the live edge". */
export function behindText(seconds: number, tolerance = 0): string {
  if (seconds <= Math.max(1, tolerance)) return 'At the live edge';
  return `${spokenTime(seconds)} behind live`;
}
