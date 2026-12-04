import { describe, expect, it } from 'vitest';

import {
  behindLabel,
  behindLive,
  behindText,
  clampToRange,
  dvrPercent,
  isAtLiveEdge,
  liveTolerance,
  timeAtFraction,
  validRange,
} from './live';

const range = { start: 100, end: 1900 }; // a 30-minute DVR window

describe('live edge', () => {
  it('scales the tolerance with the segment length', () => {
    expect(liveTolerance(1, 'low')).toBe(6);
    expect(liveTolerance(4, 'normal')).toBe(12);
    expect(liveTolerance(6, 'normal')).toBe(18);
    expect(liveTolerance(0, 'normal')).toBe(12); // unknown: assume 4 s segments
  });

  it('is live near the end of the seekable range, behind further back', () => {
    expect(isAtLiveEdge(range, 1895, 12)).toBe(true);
    expect(isAtLiveEdge(range, 1888, 12)).toBe(true);
    expect(isAtLiveEdge(range, 1887, 12)).toBe(false);
    expect(isAtLiveEdge(range, 200, 12)).toBe(false);
    // Before the range is known, the badge starts out live.
    expect(isAtLiveEdge({ start: 0, end: 0 }, 0, 12)).toBe(true);
    expect(isAtLiveEdge(null, 5, 12)).toBe(true);
  });

  it('measures how far behind the viewer is', () => {
    expect(behindLive(range, 1780)).toBe(120);
    expect(behindLive(range, 1950)).toBe(0);
    expect(behindLive({ start: 5, end: 5 }, 0)).toBe(0);
    expect(validRange({ start: 0, end: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it('keeps seeks inside the window', () => {
    expect(clampToRange(range, 50)).toBe(100);
    expect(clampToRange(range, 5000)).toBe(1900);
    expect(clampToRange(range, 1000)).toBe(1000);
    expect(clampToRange(range, Number.NaN)).toBe(1900);
    expect(clampToRange(null, -3)).toBe(0);
  });

  it('places the playhead and pointer on the scrubber', () => {
    expect(dvrPercent(range, 100)).toBe(0);
    expect(dvrPercent(range, 1000)).toBe(50);
    expect(dvrPercent(range, 1900)).toBe(100);
    expect(dvrPercent(range, 9999)).toBe(100);
    expect(dvrPercent(null, 10)).toBe(100);
    expect(timeAtFraction(range, 0.5)).toBe(1000);
    expect(timeAtFraction(range, 2)).toBe(1900);
    expect(timeAtFraction(range, -1)).toBe(100);
  });

  it('says how far behind in words and numbers', () => {
    expect(behindLabel(0.4)).toBe('Live');
    expect(behindLabel(65)).toBe('-1:05');
    expect(behindLabel(3725)).toBe('-1:02:05');
    expect(behindText(120)).toBe('2 minutes behind live');
    expect(behindText(5, 12)).toBe('At the live edge');
  });
});
