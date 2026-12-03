'use client';

import { SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { MockWindow } from './parts';

const SERIES = {
  '7d': [420, 515, 480, 610, 702, 655, 760],
  '30d': [
    380, 410, 395, 450, 470, 520, 505, 540, 590, 575, 610, 660, 640, 700, 720, 690, 740, 780, 760,
    810, 830, 805, 860, 900, 880, 920, 960, 940, 990, 1020,
  ],
};
const DEVICES = [
  { name: 'Desktop', share: 46 },
  { name: 'Android', share: 31 },
  { name: 'iPhone and iPad', share: 18 },
  { name: 'TV', share: 5 },
];

/** Views over time and a device split, with a range switch. Sample numbers. */
export function AnalyticsMock() {
  const [range, setRange] = useState<'7d' | '30d'>('30d');
  const data = SERIES[range];
  const max = Math.max(...data);
  const total = data.reduce((a, b) => a + b, 0);
  const points = data
    .map((v, i) => `${(i / (data.length - 1)) * 100},${100 - (v / max) * 90}`)
    .join(' ');

  return (
    <MockWindow title="Analytics · Sample data">
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-text-muted">Views</p>
            <p className="font-heading text-2xl font-bold tabular-nums text-text">
              {total.toLocaleString('en-US')}
            </p>
          </div>
          <SegmentedControl
            aria-label="Date range"
            size="sm"
            value={range}
            onChange={setRange}
            options={[
              { value: '7d', label: '7 days' },
              { value: '30d', label: '30 days' },
            ]}
          />
        </div>
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="h-36 w-full"
          role="img"
          aria-label={`Views over the last ${range === '7d' ? '7' : '30'} days, rising`}
        >
          <polyline points={`0,100 ${points} 100,100`} fill="var(--primary-soft)" stroke="none" />
          <polyline
            points={points}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div>
          <p className="mb-2 text-xs font-semibold text-text">Devices</p>
          <ul className="flex flex-col gap-2">
            {DEVICES.map((d) => (
              <li
                key={d.name}
                className="grid grid-cols-[110px_1fr_36px] items-center gap-2 text-xs"
              >
                <span className="text-text-muted">{d.name}</span>
                <span className="h-2 overflow-hidden rounded-full bg-border" aria-hidden>
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${d.share}%` }}
                  />
                </span>
                <span className="text-right tabular-nums text-text">{d.share}%</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </MockWindow>
  );
}
