/** Minimal WebVTT reading: caption cues and seek-preview thumbnails (`sprite.jpg#xywh=x,y,w,h`). */

export interface Cue {
  start: number;
  end: number;
  text: string;
}

export interface Thumbnail {
  start: number;
  end: number;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const TIMING =
  /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': '\u00a0',
  '&lrm;': '',
  '&rlm;': '',
};

export function parseTimestamp(value: string): number {
  const parts = value.replace(',', '.').split(':').map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** Text as people should read it: no tags, entities decoded. Rendered as text, never as HTML. */
export function cueText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp|lrm|rlm);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();
}

export function parseVtt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const index = lines.findIndex((line) => line.includes('-->'));
    if (index < 0) continue;
    const match = TIMING.exec(lines[index] ?? '');
    if (!match?.[1] || !match[2]) continue;
    const start = parseTimestamp(match[1]);
    const end = parseTimestamp(match[2]);
    const body = cueText(lines.slice(index + 1).join('\n'));
    if (body && end > start) cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function parseThumbnails(text: string, baseUrl: string): Thumbnail[] {
  const out: Thumbnail[] = [];
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const index = lines.findIndex((line) => line.includes('-->'));
    const match = index >= 0 ? TIMING.exec(lines[index] ?? '') : null;
    const target = lines[index + 1]?.trim();
    if (!match?.[1] || !match[2] || !target) continue;
    const [file, fragment = ''] = target.split('#');
    const xywh = /xywh=(\d+),(\d+),(\d+),(\d+)/.exec(fragment);
    if (!file || !xywh) continue;
    out.push({
      start: parseTimestamp(match[1]),
      end: parseTimestamp(match[2]),
      url: new URL(file, baseUrl).toString(),
      x: Number(xywh[1]),
      y: Number(xywh[2]),
      w: Number(xywh[3]),
      h: Number(xywh[4]),
    });
  }
  return out;
}

/** The item covering `time` in a list sorted by start (binary search). */
export function at<T extends { start: number; end: number }>(items: T[], time: number): T | null {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = items[mid] as T;
    if (time < item.start) hi = mid - 1;
    else if (time >= item.end) lo = mid + 1;
    else return item;
  }
  return null;
}
