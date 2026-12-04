'use client';

import DarkModeRounded from '@mui/icons-material/DarkModeRounded';
import LightModeRounded from '@mui/icons-material/LightModeRounded';
import IconButton from '@mui/material/IconButton';
import { useColorScheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';

import { brand } from '../brand';

/** Original wordmark: a shield-shaped play glyph plus the brand name from brand.json. */
export function Logo({
  size = 28,
  onInk = false,
  withName = true,
}: {
  size?: number;
  onInk?: boolean;
  withName?: boolean;
}) {
  return (
    <span
      className="inline-flex items-center gap-2"
      {...(withName ? {} : { role: 'img', 'aria-label': brand.name })}
    >
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false">
        <path
          d="M16 2.5 4.5 7v8.4c0 7 4.9 12.6 11.5 14.1 6.6-1.5 11.5-7.1 11.5-14.1V7L16 2.5Z"
          fill="var(--primary)"
        />
        <path
          d="M13 10.8v10.4c0 .7.8 1.1 1.4.7l7.6-5.2a.85.85 0 0 0 0-1.4l-7.6-5.2c-.6-.4-1.4 0-1.4.7Z"
          fill="var(--accent)"
        />
      </svg>
      {withName ? (
        <span
          className={`font-heading text-lg font-bold tracking-tight ${onInk ? 'text-white' : 'text-text'}`}
        >
          {brand.name}
        </span>
      ) : null}
    </span>
  );
}

/** Light/dark toggle bound to MUI's colour scheme (which also drives Tailwind's `dark:`). */
export function ThemeModeToggle() {
  const { mode, systemMode, setMode } = useColorScheme();
  const resolved = mode === 'system' ? systemMode : mode;
  if (!resolved) return <span className="inline-block size-10" aria-hidden />; // SSR: avoid a flash
  const next = resolved === 'dark' ? 'light' : 'dark';
  return (
    <Tooltip title={`Switch to ${next} mode`}>
      <IconButton aria-label={`Switch to ${next} mode`} onClick={() => setMode(next)}>
        {resolved === 'dark' ? (
          <LightModeRounded fontSize="small" />
        ) : (
          <DarkModeRounded fontSize="small" />
        )}
      </IconButton>
    </Tooltip>
  );
}
