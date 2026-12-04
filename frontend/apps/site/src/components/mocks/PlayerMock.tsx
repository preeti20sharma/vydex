'use client';

import FullscreenRounded from '@mui/icons-material/FullscreenRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import VolumeUpRounded from '@mui/icons-material/VolumeUpRounded';
import { useState } from 'react';

import { formatClock, seededPosition, useTicker, VideoScene } from './parts';

const QUALITIES = ['Auto', '1080p', '720p', '480p'] as const;
const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const DURATION = 24 * 60 + 18;
const LICENSE_TTL = 300;

/**
 * The hero player mock: a moving viewer watermark, a DRM status chip with a licence countdown and
 * working quality and speed controls. Nothing here plays real media.
 */
export function PlayerMock({ compact = false }: { compact?: boolean }) {
  const [playing, setPlaying] = useState(true);
  const [quality, setQuality] = useState<(typeof QUALITIES)[number]>('Auto');
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const second = useTicker(1000, playing);
  const position = (312 + Math.round(second * speed)) % DURATION;
  const watermark = seededPosition(Math.floor(second / 4));
  const licence = LICENSE_TTL - (second % LICENSE_TTL);

  const cycle = <T,>(list: readonly T[], value: T) =>
    list[(list.indexOf(value) + 1) % list.length]!;

  return (
    <figure className="m-0" aria-label="Interactive player preview">
      <div className="relative aspect-video overflow-hidden rounded-[20px] bg-ink shadow-card-hover ring-1 ring-white/10">
        <VideoScene animate={playing} />

        <span
          className="absolute select-none font-mono text-[11px] leading-tight text-white/45 transition-[left,top] duration-1000 ease-in-out motion-reduce:transition-none sm:text-xs"
          style={{ left: `${watermark.x}%`, top: `${watermark.y}%` }}
          aria-hidden
        >
          ananya.k@example.com
          <br />
          user 48213 · 203.0.113.42
        </span>

        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur sm:text-xs">
          <LockRounded sx={{ fontSize: 14 }} className="text-[#5EEAD4]" aria-hidden />
          Widevine · licence {formatClock(licence)}
        </span>
        {!compact ? (
          <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur sm:text-xs">
            {quality === 'Auto' ? 'Auto · 1080p' : quality}
          </span>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2.5 pt-10">
          <div
            className="mb-2 h-1 overflow-hidden rounded-full bg-white/25"
            role="progressbar"
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={DURATION}
            aria-valuenow={position}
            aria-valuetext={formatClock(position)}
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${(position / DURATION) * 100}%` }}
            />
          </div>
          <div className="flex items-center gap-1 text-white">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? 'Pause preview' : 'Play preview'}
              className="inline-flex size-8 items-center justify-center rounded-full hover:bg-white/15"
            >
              {playing ? <PauseRounded fontSize="small" /> : <PlayArrowRounded fontSize="small" />}
            </button>
            <VolumeUpRounded fontSize="small" className="mx-1 opacity-80" aria-hidden />
            <span className="font-mono text-[11px] tabular-nums text-slate-200 sm:text-xs">
              {formatClock(position)} / {formatClock(DURATION)}
            </span>
            <span className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSpeed(cycle(SPEEDS, speed))}
                aria-label={`Playback speed ${speed}x. Change speed`}
                className="rounded-md px-2 py-1 font-mono text-xs font-semibold hover:bg-white/15"
              >
                {speed}x
              </button>
              <button
                type="button"
                onClick={() => setQuality(cycle(QUALITIES, quality))}
                aria-label={`Quality ${quality === 'Auto' ? 'HD (Auto)' : quality}. Change quality`}
                className="rounded-md px-2 py-1 text-xs font-semibold hover:bg-white/15"
              >
                {quality === 'Auto' ? 'HD' : quality}
              </button>
              <FullscreenRounded fontSize="small" className="ml-1 opacity-80" aria-hidden />
            </span>
          </div>
        </div>
      </div>
      {!compact ? (
        <figcaption className="mt-3 text-center text-xs text-slate-400">
          Preview: the watermark moves every few seconds, and the licence renews before it expires.
        </figcaption>
      ) : null}
    </figure>
  );
}
