'use client';

import { PlayerTest } from './PlayerTest';

type Samples = readonly { label: string; url: string }[];

// Each loader is its own dynamic import, so the HLS page never downloads dash.js and vice versa.
const loadHls = () => import('./hls-engine');
const loadDash = () => import('./dash-engine');

export function HlsPlayerTest({ samples }: { samples: Samples }) {
  return <PlayerTest format="HLS" loadEngine={loadHls} samples={samples} />;
}

export function DashPlayerTest({ samples }: { samples: Samples }) {
  return <PlayerTest format="DASH" loadEngine={loadDash} samples={samples} />;
}
