/** Live-only controls: the LIVE badge (with "Go to live" when behind) and the DVR scrubber. */
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

import {
  behindLabel,
  behindLive,
  behindText,
  clampToRange,
  dvrPercent,
  type SeekRange,
  validRange,
} from '../live';

export function LiveBadge({
  atEdge,
  behind,
  onGoLive,
}: {
  atEdge: boolean;
  behind: number;
  onGoLive: () => void;
}) {
  if (atEdge) {
    return (
      <span
        className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded bg-red-600 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white"
        data-live="edge"
      >
        <span aria-hidden="true" className="size-1.5 rounded-full bg-white" />
        Live
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onGoLive();
      }}
      title={behindText(behind)}
      className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded bg-white/15 px-2 py-0.5 text-xs font-bold text-white/80 transition hover:bg-white/25 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--vs-primary)]"
      data-live="behind"
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-white/50" />
      <span className="uppercase tracking-wide">Live</span>
      <span className="font-semibold">· Go to live</span>
    </button>
  );
}

/** The DVR window as a seek bar: its left end is the oldest moment kept, its right end is live. */
export function LiveScrubber({
  range,
  currentTime,
  tolerance,
  onSeek,
  onScrubStart,
  onScrubEnd,
  step,
}: {
  range: SeekRange;
  currentTime: number;
  tolerance: number;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  step: number;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const known = validRange(range);
  const shown = scrub ?? currentTime;
  const length = known ? range.end - range.start : 0;

  const timeAt = (clientX: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !known) return currentTime;
    return range.start + Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * length;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!known) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setScrub(timeAt(event.clientX));
    onScrubStart?.();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const t = timeAt(event.clientX);
    setHover(t);
    if (scrub !== null) setScrub(t);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (scrub === null) return;
    onSeek(clampToRange(range, timeAt(event.clientX)));
    setScrub(null);
    onScrubEnd?.();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowLeft: -step,
      ArrowRight: step,
      PageDown: -60,
      PageUp: 60,
    };
    let target: number | null = null;
    if (event.key in moves) target = currentTime + (moves[event.key] ?? 0);
    else if (event.key === 'Home') target = range.start;
    else if (event.key === 'End') target = range.end;
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(clampToRange(range, target));
  };

  const behind = behindLive(range, shown);
  const preview = hover ?? scrub;
  return (
    <div className="group/bar relative px-3 pt-3">
      {preview !== null && known && (
        <div
          className="pointer-events-none absolute bottom-6 z-10 -translate-x-1/2"
          style={{ left: `clamp(40px, ${dvrPercent(range, preview)}%, calc(100% - 40px))` }}
        >
          <span className="whitespace-nowrap rounded bg-black/80 px-2 py-0.5 text-xs tabular-nums text-white">
            {behindLabel(behindLive(range, preview))}
          </span>
        </div>
      )}
      <div
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label="Seek in the live stream"
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(known ? clampToRange(range, shown) - range.start : 0)}
        aria-valuetext={behindText(behind, tolerance)}
        className="relative flex h-4 cursor-pointer touch-none items-center focus-visible:outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5 group-focus-within/bar:h-1.5">
          <div
            className="absolute inset-y-0 left-0 bg-[var(--vs-primary)]"
            style={{ width: `${dvrPercent(range, shown)}%` }}
          />
        </div>
        <div
          className="absolute size-3 -translate-x-1/2 rounded-full bg-[var(--vs-primary)] opacity-0 shadow transition-opacity group-hover/bar:opacity-100 group-focus-within/bar:opacity-100"
          style={{ left: `${dvrPercent(range, shown)}%` }}
        />
      </div>
    </div>
  );
}
