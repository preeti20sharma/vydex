import { describe, expect, it } from 'vitest';

import {
  averageKbps,
  BITRATE_MAX_KBPS,
  BITRATE_MIN_KBPS,
  compressedName,
  estimateBytes,
  outputSize,
  presetBitrate,
  savedPercent,
} from './compress';

describe('presetBitrate', () => {
  it('uses the 1080p base rates and scales with pixel count', () => {
    expect(presetBitrate('high', 1920, 1080)).toBe(6000);
    expect(presetBitrate('medium', 1920, 1080)).toBe(3500);
    expect(presetBitrate('low', 1920, 1080)).toBe(1800);
    // 720p has 4/9 of the pixels.
    expect(presetBitrate('high', 1280, 720)).toBe(2650);
  });

  it('stays inside the slider range', () => {
    expect(presetBitrate('low', 160, 90)).toBe(BITRATE_MIN_KBPS);
    expect(presetBitrate('high', 7680, 4320)).toBe(BITRATE_MAX_KBPS);
  });

  it('assumes 1080p when the size is unknown', () => {
    expect(presetBitrate('medium', 0, 0)).toBe(3500);
  });
});

describe('outputSize', () => {
  it('caps the height and keeps the aspect ratio with even dimensions', () => {
    expect(outputSize(1920, 1080, 720)).toEqual({ width: 1280, height: 720 });
    expect(outputSize(1080, 1920, 1080)).toEqual({ width: 608, height: 1080 });
  });

  it('never upscales', () => {
    expect(outputSize(1280, 720, 1080)).toEqual({ width: 1280, height: 720 });
    expect(outputSize(3840, 2160, 'original')).toEqual({ width: 3840, height: 2160 });
  });
});

describe('sizes', () => {
  it('estimates bytes from duration and bitrates', () => {
    // 60 s at 1,872 + 128 kbps = 2,000 kbps → 15,000,000 bytes.
    expect(estimateBytes(60, 1872)).toBe(15_000_000);
    expect(estimateBytes(0, 5000)).toBe(0);
  });

  it('computes the average bitrate of a file', () => {
    expect(averageKbps(15_000_000, 60)).toBe(2000);
    expect(averageKbps(1000, 0)).toBe(0);
  });

  it('reports the saving, negative when the file grew', () => {
    expect(savedPercent(100, 25)).toBe(75);
    expect(savedPercent(100, 120)).toBe(-20);
    expect(savedPercent(0, 10)).toBe(0);
  });

  it('names the output file', () => {
    expect(compressedName('trip.mov')).toBe('trip-compressed.mp4');
    expect(compressedName('a.b.webm')).toBe('a.b-compressed.mp4');
  });
});
