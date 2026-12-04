'use client';

import { usePrefersReducedMotion } from '@vaultstream/ui';
import { useEffect, useState, type ReactNode } from 'react';

/** Browser-window frame around a product mock. */
export function MockWindow({
  title,
  children,
  className = '',
  dark = false,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <div
      className={`overflow-hidden rounded-[20px] border shadow-card ${
        dark ? 'border-white/10 bg-[#0F172A] text-white' : 'border-border bg-card text-text'
      } ${className}`}
    >
      <div
        className={`flex items-center gap-2 border-b px-4 py-2.5 ${dark ? 'border-white/10' : 'border-border'}`}
      >
        <span aria-hidden className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-[#F87171]" />
          <span className="size-2.5 rounded-full bg-[#FBBF24]" />
          <span className="size-2.5 rounded-full bg-[#34D399]" />
        </span>
        {title ? (
          <span
            className={`ml-2 truncate text-xs font-medium ${dark ? 'text-slate-400' : 'text-text-muted'}`}
          >
            {title}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/**
 * Stylised "video frame": an evening landscape drawn in SVG, so mocks never need real footage.
 * `animate` drifts the clouds slowly; reduced motion keeps it still.
 */
export function VideoScene({ animate = true }: { animate?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const drift = animate && !reduced;
  return (
    <>
      <svg
        viewBox="0 0 640 360"
        className="absolute inset-0 size-full"
        aria-hidden
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="vs-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0F172A" />
            <stop offset="0.55" stopColor="#134E4A" />
            <stop offset="1" stopColor="#F59E0B" stopOpacity="0.55" />
          </linearGradient>
          <radialGradient id="vs-sun" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FDE68A" />
            <stop offset="1" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="640" height="360" fill="url(#vs-sky)" />
        <circle cx="430" cy="235" r="90" fill="url(#vs-sun)" />
      </svg>
      {/*
        The clouds drift on their own layer with a CSS transform, which the compositor animates.
        SVG SMIL (<animate>) re-rasterized the whole scene on the main thread every frame, which
        cost about a second of blocking time on the pages that show this scene.
      */}
      <div
        aria-hidden
        className="vs-clouds absolute inset-0"
        style={{ animationPlayState: drift ? 'running' : 'paused' }}
      >
        <svg viewBox="0 0 640 360" className="size-full" preserveAspectRatio="xMidYMid slice">
          <g fill="#E2E8F0" opacity="0.18">
            <ellipse cx="160" cy="80" rx="70" ry="12" />
            <ellipse cx="470" cy="60" rx="90" ry="10" />
          </g>
        </svg>
      </div>
      <svg
        viewBox="0 0 640 360"
        className="absolute inset-0 size-full"
        aria-hidden
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M0 270 L90 210 L170 250 L260 190 L350 245 L450 200 L540 240 L640 205 V360 H0Z"
          fill="#0B3B37"
        />
        <path
          d="M0 300 L120 255 L230 290 L330 250 L430 292 L540 262 L640 290 V360 H0Z"
          fill="#082F2C"
        />
        <path d="M0 330 Q160 300 320 326 T640 318 V360 H0Z" fill="#05201E" />
      </svg>
    </>
  );
}

/** Ticks once per `ms` while visible-motion is allowed; returns the tick count. */
export function useTicker(ms: number, enabled = true): number {
  const reduced = usePrefersReducedMotion();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled || reduced) return;
    const id = window.setInterval(() => setTick((t) => t + 1), ms);
    return () => window.clearInterval(id);
  }, [ms, enabled, reduced]);
  return tick;
}

/** Deterministic pseudo-random positions, so the server and client render the same first frame. */
export function seededPosition(n: number): { x: number; y: number } {
  const a = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  const b = Math.sin(n * 78.233 + 1.618) * 24634.6345;
  return { x: 8 + (a - Math.floor(a)) * 56, y: 10 + (b - Math.floor(b)) * 62 };
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
