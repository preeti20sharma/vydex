'use client';

import PeopleAltRounded from '@mui/icons-material/PeopleAltRounded';
import { useState } from 'react';

import { MockWindow, useTicker, VideoScene } from './parts';

const MESSAGES = [
  { who: 'Ravi', text: 'Is the recording available after class?' },
  { who: 'Moderator', text: 'Yes, it is published to the course within minutes.' },
  { who: 'Sofia', text: 'Audio is clear now, thanks' },
  { who: 'Kenji', text: 'Can we get the slides?' },
  { who: 'Amara', text: 'Question 3 was tricky' },
];
const OPTIONS = ['Key rotation', 'Watermarks', 'Domain locks'];

/** Live class: LIVE badge, viewer count, chat and a poll you can answer. */
export function LiveMock() {
  const tick = useTicker(1800);
  const [vote, setVote] = useState<number | null>(null);
  const viewers = 1284 + ((tick * 37) % 90);
  const visible = Array.from({ length: 3 }, (_, i) => MESSAGES[(tick + i) % MESSAGES.length]!);
  const base = [46, 31, 23];
  const totals = base.map((v, i) => v + (vote === i ? 1 : 0));
  const sum = totals.reduce((a, b) => a + b, 0);

  return (
    <MockWindow title="Live · Weekend revision class">
      <div className="grid md:grid-cols-[1.5fr_1fr]">
        <div className="relative aspect-video bg-ink">
          <VideoScene />
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md bg-[#E11D48] px-2 py-0.5 text-xs font-bold text-white">
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-white motion-safe:animate-pulse"
            />{' '}
            LIVE
          </span>
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-0.5 text-xs text-white">
            <PeopleAltRounded sx={{ fontSize: 14 }} aria-hidden />
            <span className="tabular-nums">{viewers.toLocaleString('en-US')}</span>
            <span className="sr-only">viewers</span>
          </span>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <ul className="flex flex-col gap-1.5" aria-label="Chat" aria-live="off">
            {visible.map((m, i) => (
              <li key={`${tick}-${i}`} className="text-xs">
                <span
                  className={`font-semibold ${m.who === 'Moderator' ? 'text-primary' : 'text-text'}`}
                >
                  {m.who}
                </span>{' '}
                <span className="text-text-muted">{m.text}</span>
              </li>
            ))}
          </ul>
          <fieldset className="m-0 rounded-xl border border-border p-3">
            <legend className="px-1 text-xs font-semibold text-text">
              Poll: which topic next?
            </legend>
            <div className="flex flex-col gap-1.5">
              {OPTIONS.map((o, i) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setVote(i)}
                  aria-pressed={vote === i}
                  className="relative overflow-hidden rounded-lg border border-border px-2.5 py-1.5 text-left text-xs text-text"
                >
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-primary-soft"
                    style={{ width: vote === null ? 0 : `${(totals[i]! / sum) * 100}%` }}
                  />
                  <span className="relative flex justify-between">
                    {o}
                    {vote !== null ? (
                      <span className="tabular-nums text-text-muted">
                        {Math.round((totals[i]! / sum) * 100)}%
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
    </MockWindow>
  );
}
