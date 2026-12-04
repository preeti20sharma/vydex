/** Caption cues: timestamp formatting and parsing, SRT and WebVTT export. */

export interface Cue {
  id: string;
  /** Seconds. */
  start: number;
  /** Seconds. */
  end: number;
  text: string;
}

export type CaptionFormat = 'srt' | 'vtt';

/** 3723.5 → "01:02:03,500" (SRT) or "01:02:03.500" (VTT). Negative or invalid input is 0. */
export function formatTimestamp(seconds: number, format: CaptionFormat): string {
  const totalMs = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const m = Math.floor(totalS / 60) % 60;
  const h = Math.floor(totalS / 3600);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${format === 'srt' ? ',' : '.'}${pad(ms, 3)}`;
}

/**
 * Parses "hh:mm:ss.mmm", "mm:ss.mmm" or plain seconds ("12.5"); a comma works as the decimal mark.
 * Returns null for anything else.
 */
export function parseTimestamp(value: string): number | null {
  const v = value.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v);
  const match = /^(?:(\d+):)?([0-5]?\d):([0-5]?\d(?:\.\d{1,3})?)$/.exec(v);
  if (!match) return null;
  const [, h = '0', m, s] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** Cues sorted by start time, without empty text and with end never before start. */
export function cleanCues(cues: Cue[]): Cue[] {
  return cues
    .map((c) => ({ ...c, text: c.text.trim(), end: Math.max(c.end, c.start) }))
    .filter((c) => c.text.length > 0)
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

export function toSrt(cues: Cue[]): string {
  return cleanCues(cues)
    .map(
      (c, i) =>
        `${i + 1}\n${formatTimestamp(c.start, 'srt')} --> ${formatTimestamp(c.end, 'srt')}\n${c.text}\n`,
    )
    .join('\n');
}

/** WebVTT. "-->" inside text would end the cue timing line, so it is softened to "->". */
export function toVtt(cues: Cue[]): string {
  const body = cleanCues(cues)
    .map(
      (c) =>
        `${formatTimestamp(c.start, 'vtt')} --> ${formatTimestamp(c.end, 'vtt')}\n${c.text.replaceAll('-->', '->')}\n`,
    )
    .join('\n');
  return body ? `WEBVTT\n\n${body}` : 'WEBVTT\n';
}

/** The cue showing at `time`, if any. */
export function cueAt(cues: Cue[], time: number): Cue | null {
  return cues.find((c) => time >= c.start && time < c.end) ?? null;
}

/** A model output chunk: text plus [start, end] in seconds, where end may be missing. */
export interface TimedChunk {
  text: string;
  timestamp: [number, number | null];
}

let nextId = 0;
export const cueId = () => `cue-${Date.now().toString(36)}-${(nextId++).toString(36)}`;

/**
 * Speech-recognition chunks from one window of audio, moved to the window's position in the file.
 * A chunk without an end runs to the end of the window.
 */
export function cuesFromChunks(chunks: TimedChunk[], offset: number, windowEnd: number): Cue[] {
  return chunks
    .map((chunk) => {
      const start = offset + chunk.timestamp[0];
      const end = chunk.timestamp[1] === null ? windowEnd : offset + chunk.timestamp[1];
      return {
        id: cueId(),
        start,
        end: Math.min(Math.max(end, start + 0.2), windowEnd),
        text: chunk.text.trim(),
      };
    })
    .filter((c) => c.text.length > 0);
}

/** File name for an export: "lecture.mp4" → "lecture.srt". */
export function captionFileName(source: string, format: CaptionFormat): string {
  const base = source.replace(/\.[^./\\]+$/, '') || 'captions';
  return `${base}.${format}`;
}
