'use client';

import BlockRounded from '@mui/icons-material/BlockRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import ErrorRounded from '@mui/icons-material/ErrorRounded';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { useState } from 'react';

import { useTicker } from './parts';

const CHECKS = [
  { key: 'root', label: 'Rooted or jailbroken device' },
  { key: 'emulator', label: 'Emulator' },
  { key: 'signature', label: 'App signature matches your release' },
  { key: 'debugger', label: 'Debugger attached' },
  { key: 'capture', label: 'Screen recording active' },
] as const;

/** Phone mock running integrity checks before playback; toggle a rooted device to see it blocked. */
export function AppIntegrityMock() {
  const [rooted, setRooted] = useState(false);
  const tick = useTicker(450);
  const done = Math.min(CHECKS.length, tick % (CHECKS.length + 6));
  const failed = rooted && done > 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-center">
      <div className="w-[260px] rounded-[36px] border-[10px] border-[#0F172A] bg-[#0F172A] shadow-card-hover">
        <div className="overflow-hidden rounded-[26px] bg-card">
          <div className="relative aspect-video bg-ink">
            {failed ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/80 px-4 text-center text-white">
                <BlockRounded className="text-[#FB7185]" aria-hidden />
                <p className="text-xs font-semibold">Playback blocked on this device</p>
              </div>
            ) : (
              <div className="absolute inset-0 bg-[linear-gradient(135deg,#134E4A,#0F172A)]" />
            )}
          </div>
          <ul className="flex flex-col gap-2 p-4" aria-label="Integrity checks">
            {CHECKS.map((c, i) => {
              const ran = i < done || done === CHECKS.length;
              const bad = rooted && c.key === 'root';
              return (
                <li key={c.key} className="flex items-center gap-2 text-xs">
                  {!ran ? (
                    <span aria-hidden className="size-4 rounded-full border-2 border-border" />
                  ) : bad ? (
                    <ErrorRounded
                      sx={{ fontSize: 16 }}
                      className="text-danger-strong"
                      aria-hidden
                    />
                  ) : (
                    <CheckCircleRounded
                      sx={{ fontSize: 16 }}
                      className="text-success-strong"
                      aria-hidden
                    />
                  )}
                  <span className={bad && ran ? 'font-semibold text-danger-strong' : 'text-text'}>
                    {c.label}
                  </span>
                  <span className="sr-only">{!ran ? 'pending' : bad ? 'failed' : 'passed'}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <FormControlLabel
        control={<Switch checked={rooted} onChange={(e) => setRooted(e.target.checked)} />}
        label={<span className="text-sm text-text">Simulate a rooted device</span>}
      />
    </div>
  );
}
