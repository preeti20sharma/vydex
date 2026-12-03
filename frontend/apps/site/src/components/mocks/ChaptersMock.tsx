'use client';

import PlayCircleRounded from '@mui/icons-material/PlayCircleRounded';
import { useState } from 'react';

import { formatClock, MockWindow, VideoScene } from './parts';

const DURATION = 42 * 60;
const CHAPTERS = [
  { title: 'Why encryption alone is not enough', at: 0 },
  { title: 'How licence requests work', at: 6 * 60 + 40 },
  { title: 'Watermarks and accountability', at: 15 * 60 + 5 },
  { title: 'Reading the piracy report', at: 24 * 60 + 30 },
  { title: 'Questions from the cohort', at: 35 * 60 + 12 },
];

/** Chapter list that seeks a mock player; markers sit on the progress bar. */
export function ChaptersMock() {
  const [active, setActive] = useState(1);
  const at = CHAPTERS[active]!.at;
  return (
    <MockWindow title="Lesson 7 · Chapters">
      <div className="grid md:grid-cols-[1.3fr_1fr]">
        <div className="relative aspect-video bg-ink">
          <VideoScene />
          <div className="absolute inset-x-3 bottom-3">
            <p className="mb-2 text-xs font-medium text-white">{CHAPTERS[active]!.title}</p>
            <div className="relative h-1.5 rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${(at / DURATION) * 100}%` }}
              />
              {CHAPTERS.map((c) => (
                <span
                  key={c.at}
                  aria-hidden
                  className="absolute top-0 h-1.5 w-0.5 bg-ink"
                  style={{ left: `${(c.at / DURATION) * 100}%` }}
                />
              ))}
            </div>
          </div>
        </div>
        <ol className="flex flex-col p-2">
          {CHAPTERS.map((c, i) => (
            <li key={c.at}>
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-current={i === active ? 'true' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                  i === active
                    ? 'bg-primary-soft text-primary'
                    : 'text-text hover:bg-primary-soft/60'
                }`}
              >
                <PlayCircleRounded
                  fontSize="small"
                  aria-hidden
                  className={i === active ? '' : 'text-text-muted'}
                />
                <span className="flex-1">{c.title}</span>
                <span className="font-mono text-xs text-text-muted">{formatClock(c.at)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </MockWindow>
  );
}
