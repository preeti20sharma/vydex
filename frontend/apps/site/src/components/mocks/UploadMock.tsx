'use client';

import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import { Badge, SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { MockWindow, useTicker } from './parts';

const SOURCES = [
  {
    value: 'browser',
    label: 'Browser',
    detail: 'Drag files in. Uploads resume after a dropped connection and run in parallel.',
  },
  {
    value: 'url',
    label: 'URL',
    detail: 'Paste a link to a file on any server and we fetch it for you.',
  },
  {
    value: 's3',
    label: 'S3 bucket',
    detail: 'Connect a bucket with read-only access and import a whole folder at once.',
  },
  {
    value: 'api',
    label: 'API',
    detail: 'Get a signed upload URL from your server and send files straight from your app.',
  },
] as const;
type Source = (typeof SOURCES)[number]['value'];

const FILES = ['lesson-01-intro.mp4', 'lesson-02-setup.mov', 'lesson-03-keys.mp4'];

/** Upload sources plus a queue that moves files through Uploading, Processing and Ready. */
export function UploadMock() {
  const [source, setSource] = useState<Source>('browser');
  const tick = useTicker(700);
  const current = SOURCES.find((s) => s.value === source)!;

  return (
    <MockWindow title="Upload videos">
      <div className="flex flex-col gap-4 p-5">
        <SegmentedControl
          aria-label="Upload source"
          size="sm"
          value={source}
          onChange={setSource}
          options={SOURCES.map(({ value, label }) => ({ value, label }))}
        />
        <p className="min-h-10 text-sm text-text-muted">{current.detail}</p>
        <ul className="flex flex-col gap-2">
          {FILES.map((name, i) => {
            const progress = Math.min(100, Math.max(0, ((tick + 40 - i * 12) * 7) % 220));
            const state = progress < 100 ? 'uploading' : progress < 170 ? 'processing' : 'ready';
            return (
              <li key={name} className="rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs text-text">{name}</span>
                  {state === 'uploading' ? (
                    <Badge tone="primary" dot label={`Uploading ${progress}%`} />
                  ) : state === 'processing' ? (
                    <Badge tone="warning" dot label="Processing" />
                  ) : (
                    <Badge tone="success" label="Ready" icon={<CheckCircleRounded />} />
                  )}
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-border" aria-hidden>
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ${state === 'ready' ? 'bg-success' : 'bg-primary'}`}
                    style={{ width: `${state === 'uploading' ? progress : 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </MockWindow>
  );
}
