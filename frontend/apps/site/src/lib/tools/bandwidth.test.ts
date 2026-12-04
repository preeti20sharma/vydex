import { describe, expect, it } from 'vitest';

import {
  formatGB,
  formatKbps,
  formatMB,
  formatMbps,
  liveBandwidth,
  perViewerMB,
  presetForBitrate,
  RESOLUTION_PRESETS,
  totalGB,
  vodBandwidth,
} from './bandwidth';

describe('perViewerMB', () => {
  it('is bitrate_kbps × minutes × 60 / 8 / 1000', () => {
    // 5,000 kbps for 60 minutes: 5000 × 3600 / 8 / 1000 = 2,250 MB.
    expect(perViewerMB(5000, 60)).toBe(2250);
    expect(perViewerMB(800, 10)).toBe(60);
    expect(perViewerMB(16000, 1)).toBe(120);
  });

  it('is zero for empty or invalid input', () => {
    expect(perViewerMB(0, 60)).toBe(0);
    expect(perViewerMB(5000, 0)).toBe(0);
    expect(perViewerMB(-1, 10)).toBe(0);
    expect(perViewerMB(Number.NaN, 10)).toBe(0);
  });
});

describe('totalGB', () => {
  it('is per-viewer MB × viewers / 1000', () => {
    expect(totalGB(2250, 1000)).toBe(2250);
    expect(totalGB(60, 50)).toBe(3);
  });

  it('is zero without viewers', () => {
    expect(totalGB(60, 0)).toBe(0);
  });
});

describe('vodBandwidth', () => {
  it('combines the two formulas and counts watch hours', () => {
    expect(vodBandwidth({ bitrateKbps: 2800, viewers: 500, minutes: 30 })).toEqual({
      perViewerMB: 630,
      totalGB: 315,
      watchHours: 250,
    });
  });
});

describe('liveBandwidth', () => {
  it('uses the stream length per viewer and reports the peak delivery rate', () => {
    // 1080p for a 90-minute event with 2,000 people watching at once.
    const r = liveBandwidth({ bitrateKbps: 5000, concurrentViewers: 2000, durationMinutes: 90 });
    expect(r.perViewerMB).toBe(3375);
    expect(r.totalGB).toBe(6750);
    expect(r.peakMbps).toBe(10000);
  });

  it('is zero for an empty audience', () => {
    expect(liveBandwidth({ bitrateKbps: 5000, concurrentViewers: 0, durationMinutes: 60 })).toEqual(
      { perViewerMB: 2250, totalGB: 0, peakMbps: 0 },
    );
  });
});

describe('presets', () => {
  it('covers 4K down to 360p with falling bitrates', () => {
    expect(RESOLUTION_PRESETS.map((p) => p.label)).toEqual(['4K', '1080p', '720p', '480p', '360p']);
    const rates = RESOLUTION_PRESETS.map((p) => p.kbps);
    expect([...rates].sort((a, b) => b - a)).toEqual(rates);
  });

  it('finds the preset for an exact bitrate only', () => {
    expect(presetForBitrate(5000)?.id).toBe('1080p');
    expect(presetForBitrate(5001)).toBeNull();
  });
});

describe('formatting', () => {
  it('switches units at 1,000', () => {
    expect(formatMB(630)).toBe('630 MB');
    expect(formatMB(2250)).toBe('2.25 GB');
    expect(formatMB(3.456)).toBe('3.46 MB');
    expect(formatGB(6750)).toBe('6.75 TB');
    expect(formatGB(0.5)).toBe('500 MB');
    expect(formatMbps(10000)).toBe('10 Gbps');
    expect(formatMbps(2.8)).toBe('2.8 Mbps');
    expect(formatKbps(800)).toBe('800 kbps');
    expect(formatKbps(16000)).toBe('16 Mbps');
  });
});
