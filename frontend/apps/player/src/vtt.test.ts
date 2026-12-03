import { describe, expect, it } from 'vitest';

import { at, cueText, parseThumbnails, parseTimestamp, parseVtt } from './vtt';

describe('WebVTT', () => {
  it('parses cues, strips tags and decodes entities', () => {
    const cues = parseVtt(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHi &lt;b&gt;there&lt;/b&gt; &amp; <i>you</i>\n\n' +
        'NOTE skipped\n\n00:01:00.000 --> 00:01:03.000 align:start\nLine one\nLine two\n',
    );
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: 'Hi <b>there</b> & you' },
      { start: 60, end: 63, text: 'Line one\nLine two' },
    ]);
  });

  it('reads hours and commas', () => {
    expect(parseTimestamp('01:02:03,500')).toBe(3723.5);
    expect(parseTimestamp('02:03.250')).toBe(123.25);
    expect(cueText('&lrm;plain')).toBe('plain');
  });

  it('parses sprite thumbnails relative to the VTT', () => {
    const thumbs = parseThumbnails(
      'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nsprite_001.jpg#xywh=0,0,160,90\n\n' +
        '00:00:05.000 --> 00:00:10.000\nsprite_001.jpg#xywh=160,0,160,90\n',
      'https://api.example/v1/playback/media/tok/sprites/sprites.vtt',
    );
    expect(thumbs[1]).toEqual({
      start: 5,
      end: 10,
      url: 'https://api.example/v1/playback/media/tok/sprites/sprite_001.jpg',
      x: 160,
      y: 0,
      w: 160,
      h: 90,
    });
  });

  it('finds the item at a time', () => {
    const items = [
      { start: 0, end: 2 },
      { start: 5, end: 8 },
    ];
    expect(at(items, 1)).toBe(items[0]);
    expect(at(items, 3)).toBeNull();
    expect(at(items, 7.9)).toBe(items[1]);
    expect(at(items, 8)).toBeNull();
  });
});
