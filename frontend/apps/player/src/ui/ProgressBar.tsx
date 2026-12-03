import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

import type { Chapter } from '../api';
import { chapterAt } from '../chapters';
import { formatTime, spokenTime } from '../format';
import { at, type Thumbnail } from '../vtt';

export function ProgressBar({
  currentTime,
  duration,
  bufferedEnd,
  chapters,
  thumbnails,
  thumbnailUrl,
  onSeek,
  onScrubStart,
  onScrubEnd,
  step,
}: {
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  chapters: Chapter[];
  thumbnails: Thumbnail[];
  thumbnailUrl: (url: string) => string;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  step: number;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? currentTime;
  const pct = (t: number) => (duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0);

  const timeAt = (clientX: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) return 0;
    return Math.min(duration, Math.max(0, ((clientX - rect.left) / rect.width) * duration));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const t = timeAt(event.clientX);
    setScrub(t);
    onScrubStart?.();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const t = timeAt(event.clientX);
    setHover(t);
    if (scrub !== null) setScrub(t);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (scrub === null) return;
    onSeek(timeAt(event.clientX));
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
    if (event.key in moves) {
      event.preventDefault();
      event.stopPropagation();
      onSeek(Math.min(duration, Math.max(0, currentTime + (moves[event.key] ?? 0))));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      onSeek(event.key === 'Home' ? 0 : duration);
    }
  };

  const preview = hover ?? scrub;
  const thumb = preview !== null ? at(thumbnails, preview) : null;
  const chapter = preview !== null ? chapterAt(chapters, preview) : null;
  const current = chapterAt(chapters, currentTime);

  return (
    <div className="group/bar relative px-3 pt-3">
      {preview !== null && duration > 0 && (
        <div
          className="pointer-events-none absolute bottom-6 z-10 flex -translate-x-1/2 flex-col items-center gap-1"
          style={{ left: `clamp(70px, ${pct(preview)}%, calc(100% - 70px))` }}
        >
          {thumb && (
            <div
              className="overflow-hidden rounded-md ring-1 ring-white/30"
              style={{
                width: thumb.w,
                height: thumb.h,
                maxWidth: 200,
                backgroundImage: `url("${thumbnailUrl(thumb.url)}")`,
                backgroundPosition: `-${thumb.x}px -${thumb.y}px`,
              }}
            />
          )}
          <span className="whitespace-nowrap rounded bg-black/80 px-2 py-0.5 text-xs text-white">
            {chapter ? `${chapter.title} · ` : ''}
            {formatTime(preview)}
          </span>
        </div>
      )}
      <div
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${spokenTime(shown)} of ${spokenTime(duration)}${current ? `, ${current.title}` : ''}`}
        className="relative flex h-4 cursor-pointer touch-none items-center focus-visible:outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5 group-focus-within/bar:h-1.5">
          <div
            className="absolute inset-y-0 left-0 bg-white/40"
            style={{ width: `${pct(bufferedEnd)}%` }}
          />
          <div
            className="absolute inset-y-0 left-0 bg-[var(--vs-primary)]"
            style={{ width: `${pct(shown)}%` }}
          />
          {chapters
            .filter((c) => c.start > 0 && c.start < duration)
            .map((c) => (
              <div
                key={c.start}
                className="absolute inset-y-0 w-0.5 bg-black/70"
                style={{ left: `${pct(c.start)}%` }}
              />
            ))}
        </div>
        <div
          className="absolute size-3 -translate-x-1/2 rounded-full bg-[var(--vs-primary)] opacity-0 shadow transition-opacity group-hover/bar:opacity-100 group-focus-within/bar:opacity-100"
          style={{ left: `${pct(shown)}%` }}
        />
      </div>
    </div>
  );
}
