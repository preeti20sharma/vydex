'use client';

import Slider from '@mui/material/Slider';
import { useId, useState } from 'react';

import { MockWindow, seededPosition, useTicker, VideoScene } from './parts';

/** Watermark settings panel whose sliders move a sample watermark in real time. */
export function WatermarkMock() {
  const id = useId();
  const [fontSize, setFontSize] = useState(14);
  const [opacity, setOpacity] = useState(45);
  const [interval, setIntervalSec] = useState(3);
  const tick = useTicker(interval * 1000);
  const pos = seededPosition(tick + 7);

  const sliders = [
    {
      key: 'size',
      label: 'Font size',
      value: fontSize,
      set: setFontSize,
      min: 10,
      max: 28,
      unit: 'px',
    },
    {
      key: 'opacity',
      label: 'Opacity',
      value: opacity,
      set: setOpacity,
      min: 10,
      max: 90,
      unit: '%',
    },
    {
      key: 'interval',
      label: 'Move every',
      value: interval,
      set: setIntervalSec,
      min: 1,
      max: 10,
      unit: 's',
    },
  ];

  return (
    <MockWindow title="Watermark template · Course videos">
      <div className="grid gap-0 md:grid-cols-[1.4fr_1fr]">
        <div className="relative aspect-video overflow-hidden bg-ink">
          <VideoScene />
          <span
            aria-hidden
            className="absolute select-none font-mono leading-tight text-white transition-[left,top] duration-700 ease-in-out motion-reduce:transition-none"
            style={{ left: `${pos.x}%`, top: `${pos.y}%`, fontSize, opacity: opacity / 100 }}
          >
            {'{name}'} · Maya Lin
            <br />
            {'{email}'} · maya@example.com
            <br />
            {'{ip}'} · 198.51.100.7
          </span>
        </div>
        <div className="flex flex-col gap-4 p-5">
          <p className="text-sm font-semibold text-text">Moving text layer</p>
          {sliders.map((s) => (
            <div key={s.key}>
              <div className="flex items-center justify-between text-xs">
                <label id={`${id}-${s.key}`} className="font-medium text-text">
                  {s.label}
                </label>
                <span className="font-mono text-text-muted">
                  {s.value}
                  {s.unit}
                </span>
              </div>
              <Slider
                size="small"
                value={s.value}
                min={s.min}
                max={s.max}
                onChange={(_, v) => s.set(v as number)}
                aria-labelledby={`${id}-${s.key}`}
                getAriaValueText={(v) => `${v}${s.unit}`}
              />
            </div>
          ))}
          <p className="text-xs leading-relaxed text-text-muted">
            Variables are filled from the playback session, so every viewer sees their own details.
          </p>
        </div>
      </div>
    </MockWindow>
  );
}
