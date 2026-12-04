import { describe, expect, it } from 'vitest';

import {
  captionFileName,
  cleanCues,
  cueAt,
  cuesFromChunks,
  formatTimestamp,
  parseTimestamp,
  toSrt,
  toVtt,
  type Cue,
} from './captions';

const cue = (start: number, end: number, text: string, id = `${start}`): Cue => ({
  id,
  start,
  end,
  text,
});

describe('formatTimestamp', () => {
  it('pads hours, minutes, seconds and milliseconds', () => {
    expect(formatTimestamp(0, 'srt')).toBe('00:00:00,000');
    expect(formatTimestamp(3723.5, 'srt')).toBe('01:02:03,500');
    expect(formatTimestamp(3723.5, 'vtt')).toBe('01:02:03.500');
    expect(formatTimestamp(59.9996, 'vtt')).toBe('00:01:00.000');
    expect(formatTimestamp(36000, 'vtt')).toBe('10:00:00.000');
  });

  it('treats negative and invalid times as zero', () => {
    expect(formatTimestamp(-4, 'srt')).toBe('00:00:00,000');
    expect(formatTimestamp(Number.NaN, 'vtt')).toBe('00:00:00.000');
  });
});

describe('parseTimestamp', () => {
  it('reads both separators and short forms', () => {
    expect(parseTimestamp('01:02:03,500')).toBe(3723.5);
    expect(parseTimestamp('01:02:03.500')).toBe(3723.5);
    expect(parseTimestamp('02:03.25')).toBe(123.25);
    expect(parseTimestamp(' 12.5 ')).toBe(12.5);
    expect(parseTimestamp('7')).toBe(7);
  });

  it('round-trips with formatTimestamp', () => {
    for (const t of [0, 1.001, 61.5, 3599.999, 7322.25]) {
      expect(parseTimestamp(formatTimestamp(t, 'vtt'))).toBeCloseTo(t, 3);
      expect(parseTimestamp(formatTimestamp(t, 'srt'))).toBeCloseTo(t, 3);
    }
  });

  it('rejects malformed input', () => {
    for (const bad of ['', 'abc', '1:2:3:4', '00:61:00.000', '-3', '00:00:00.0000']) {
      expect(parseTimestamp(bad), bad).toBeNull();
    }
  });
});

describe('toSrt', () => {
  it('numbers cues from 1 with comma milliseconds and a blank line between cues', () => {
    const srt = toSrt([cue(1, 2.5, 'Hello there.'), cue(3, 4.25, 'Second line\nwraps.')]);
    expect(srt).toBe(
      '1\n00:00:01,000 --> 00:00:02,500\nHello there.\n\n' +
        '2\n00:00:03,000 --> 00:00:04,250\nSecond line\nwraps.\n',
    );
  });

  it('sorts cues, drops empty ones and renumbers', () => {
    const srt = toSrt([cue(5, 6, 'Later'), cue(0, 1, '   '), cue(2, 3, 'Earlier')]);
    expect(srt.split('\n\n').map((block) => block.split('\n')[0])).toEqual(['1', '2']);
    expect(srt.indexOf('Earlier')).toBeLessThan(srt.indexOf('Later'));
  });

  it('is empty for no cues', () => {
    expect(toSrt([])).toBe('');
  });
});

describe('toVtt', () => {
  it('starts with the WEBVTT header and uses dot milliseconds without numbers', () => {
    expect(toVtt([cue(1, 2.5, 'Hello there.')])).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello there.\n',
    );
  });

  it('keeps cue text from breaking the timing line', () => {
    expect(toVtt([cue(0, 1, 'A --> B')])).toContain('\nA -> B\n');
  });

  it('is a bare header for no cues', () => {
    expect(toVtt([])).toBe('WEBVTT\n');
  });
});

describe('cue helpers', () => {
  it('never lets a cue end before it starts', () => {
    expect(cleanCues([cue(5, 3, 'x')])[0]).toMatchObject({ start: 5, end: 5 });
  });

  it('finds the cue at a time', () => {
    const cues = [cue(0, 2, 'a'), cue(2, 4, 'b')];
    expect(cueAt(cues, 1)?.text).toBe('a');
    expect(cueAt(cues, 2)?.text).toBe('b');
    expect(cueAt(cues, 9)).toBeNull();
  });

  it('moves model chunks to their window and closes open-ended ones', () => {
    const cues = cuesFromChunks(
      [
        { text: ' First. ', timestamp: [0, 4.2] },
        { text: '', timestamp: [4.2, 5] },
        { text: 'Last', timestamp: [26, null] },
      ],
      60,
      90,
    );
    expect(cues.map(({ start, end, text }) => ({ start, end, text }))).toEqual([
      { start: 60, end: 64.2, text: 'First.' },
      { start: 86, end: 90, text: 'Last' },
    ]);
    expect(new Set(cues.map((c) => c.id)).size).toBe(2);
  });

  it('names export files after the source', () => {
    expect(captionFileName('lecture 1.mp4', 'srt')).toBe('lecture 1.srt');
    expect(captionFileName('clip', 'vtt')).toBe('clip.vtt');
    expect(captionFileName('', 'vtt')).toBe('captions.vtt');
  });
});
