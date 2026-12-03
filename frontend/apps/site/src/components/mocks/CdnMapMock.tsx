'use client';

import { useState } from 'react';

import { MockWindow, useTicker } from './parts';

/** Rough continent outlines as [longitude, latitude] rings: enough for a stylised dot map. */
const LAND: [number, number][][] = [
  // North America
  [
    [-166, 66],
    [-150, 71],
    [-120, 72],
    [-95, 72],
    [-80, 66],
    [-62, 60],
    [-56, 52],
    [-66, 45],
    [-75, 38],
    [-81, 31],
    [-80, 25],
    [-90, 29],
    [-97, 26],
    [-97, 20],
    [-90, 16],
    [-83, 10],
    [-78, 8],
    [-86, 13],
    [-96, 15],
    [-105, 20],
    [-112, 29],
    [-117, 33],
    [-124, 40],
    [-125, 49],
    [-135, 58],
    [-150, 60],
    [-165, 60],
  ],
  // Greenland
  [
    [-55, 60],
    [-45, 60],
    [-20, 70],
    [-18, 80],
    [-40, 83],
    [-65, 80],
    [-55, 70],
  ],
  // South America
  [
    [-80, 8],
    [-60, 10],
    [-50, 0],
    [-35, -6],
    [-40, -22],
    [-48, -28],
    [-58, -38],
    [-65, -55],
    [-72, -50],
    [-75, -40],
    [-72, -20],
    [-80, -5],
  ],
  // Europe
  [
    [-10, 36],
    [-9, 43],
    [-2, 44],
    [-5, 48],
    [0, 50],
    [5, 53],
    [8, 57],
    [5, 62],
    [15, 69],
    [28, 71],
    [40, 68],
    [45, 60],
    [40, 50],
    [30, 45],
    [28, 41],
    [23, 37],
    [15, 38],
    [12, 44],
    [3, 42],
  ],
  // Great Britain and Ireland
  [
    [-6, 50],
    [2, 51],
    [0, 54],
    [-3, 59],
    [-7, 57],
    [-10, 52],
  ],
  // Africa
  [
    [-17, 15],
    [-10, 28],
    [-5, 35],
    [10, 37],
    [20, 32],
    [32, 31],
    [35, 25],
    [43, 12],
    [51, 11],
    [42, -2],
    [40, -15],
    [35, -25],
    [20, -35],
    [15, -28],
    [12, -15],
    [9, -1],
    [5, 5],
    [-8, 4],
    [-15, 10],
  ],
  // Madagascar
  [
    [44, -25],
    [47, -25],
    [50, -15],
    [49, -12],
    [44, -17],
  ],
  // Asia
  [
    [28, 41],
    [36, 36],
    [35, 31],
    [44, 13],
    [53, 16],
    [58, 24],
    [66, 25],
    [72, 20],
    [77, 8],
    [80, 15],
    [88, 22],
    [92, 20],
    [98, 15],
    [100, 5],
    [104, 1],
    [105, 10],
    [109, 20],
    [118, 24],
    [122, 31],
    [120, 39],
    [127, 38],
    [130, 43],
    [135, 47],
    [142, 52],
    [140, 60],
    [160, 62],
    [178, 66],
    [178, 70],
    [140, 73],
    [110, 77],
    [80, 73],
    [60, 70],
    [45, 68],
    [40, 50],
    [30, 45],
  ],
  // Japan
  [
    [130, 31],
    [134, 34],
    [141, 36],
    [142, 41],
    [145, 44],
    [141, 45],
    [139, 40],
    [134, 35],
    [130, 34],
  ],
  // Sumatra, Borneo, New Guinea
  [
    [95, 5],
    [106, -6],
    [103, -5],
    [95, 2],
  ],
  [
    [109, 1],
    [117, 7],
    [119, 1],
    [116, -4],
    [110, -3],
  ],
  [
    [131, -1],
    [141, -3],
    [150, -10],
    [141, -9],
    [133, -4],
  ],
  // Australia and New Zealand
  [
    [114, -22],
    [122, -18],
    [130, -12],
    [137, -12],
    [142, -11],
    [146, -19],
    [153, -26],
    [150, -37],
    [141, -38],
    [135, -35],
    [129, -32],
    [115, -34],
  ],
  [
    [172, -35],
    [178, -38],
    [174, -41],
    [167, -46],
    [170, -44],
  ],
];

const W = 720;
const H = 300;
const TOP = 78;
const BOTTOM = -56;
const project = (lon: number, lat: number) => ({
  x: ((lon + 180) / 360) * W,
  y: ((TOP - lat) / (TOP - BOTTOM)) * H,
});

function inside([lon, lat]: [number, number], ring: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const DOTS: { x: number; y: number }[] = [];
for (let lat = TOP - 2; lat > BOTTOM; lat -= 3.6) {
  for (let lon = -178; lon < 180; lon += 3.6) {
    if (LAND.some((ring) => inside([lon, lat], ring))) DOTS.push(project(lon, lat));
  }
}

const REGIONS = [
  {
    name: 'North America',
    pops: [
      { city: 'Virginia', lon: -77.5, lat: 39 },
      { city: 'Oregon', lon: -122.7, lat: 45.5 },
      { city: 'Toronto', lon: -79.4, lat: 43.7 },
    ],
  },
  {
    name: 'South America',
    pops: [
      { city: 'São Paulo', lon: -46.6, lat: -23.5 },
      { city: 'Santiago', lon: -70.7, lat: -33.4 },
    ],
  },
  {
    name: 'Europe',
    pops: [
      { city: 'London', lon: -0.1, lat: 51.5 },
      { city: 'Frankfurt', lon: 8.7, lat: 50.1 },
      { city: 'Stockholm', lon: 18, lat: 59.3 },
    ],
  },
  {
    name: 'Middle East and Africa',
    pops: [
      { city: 'Dubai', lon: 55.3, lat: 25.2 },
      { city: 'Johannesburg', lon: 28, lat: -26.2 },
      { city: 'Lagos', lon: 3.4, lat: 6.5 },
    ],
  },
  {
    name: 'Asia Pacific',
    pops: [
      { city: 'Mumbai', lon: 72.9, lat: 19.1 },
      { city: 'Singapore', lon: 103.8, lat: 1.35 },
      { city: 'Tokyo', lon: 139.7, lat: 35.7 },
      { city: 'Sydney', lon: 151.2, lat: -33.9 },
    ],
  },
];

/** Stylised world map with edge locations; pick a region to highlight its points of presence. */
export function CdnMapMock() {
  const [region, setRegion] = useState<string | null>(null);
  const tick = useTicker(1600);
  const all = REGIONS.flatMap((r) => r.pops.map((p) => ({ ...p, region: r.name })));
  const pulsing = all[tick % all.length]!;

  return (
    <MockWindow title="Delivery network · Edge locations" dark>
      <div className="p-4">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={`World map with ${all.length} illustrative edge locations`}
        >
          <g fill="#334155">
            {DOTS.map((d, i) => (
              <circle key={i} cx={d.x} cy={d.y} r={1.5} />
            ))}
          </g>
          {all.map((p) => {
            const { x, y } = project(p.lon, p.lat);
            const lit = !region || region === p.region;
            return (
              <g key={p.city} opacity={lit ? 1 : 0.25}>
                {p === pulsing && lit ? (
                  <circle
                    cx={x}
                    cy={y}
                    r={14}
                    fill="#14B8A6"
                    opacity={0.25}
                    className="motion-safe:animate-ping [transform-box:fill-box] [transform-origin:center]"
                  />
                ) : null}
                <circle cx={x} cy={y} r={4.5} fill="#2DD4BF" stroke="#0F172A" strokeWidth={1.5}>
                  <title>{p.city}</title>
                </circle>
              </g>
            );
          })}
        </svg>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Highlight a region">
          {REGIONS.map((r) => (
            <button
              key={r.name}
              type="button"
              aria-pressed={region === r.name}
              onClick={() => setRegion(region === r.name ? null : r.name)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                region === r.name
                  ? 'border-[#2DD4BF] bg-[#2DD4BF]/15 text-[#5EEAD4]'
                  : 'border-white/15 text-slate-300 hover:border-white/40'
              }`}
            >
              {r.name} · {r.pops.length}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Illustrative locations. Video segments are cached at the edge and every request carries a
          signed, short-lived URL.
        </p>
      </div>
    </MockWindow>
  );
}
