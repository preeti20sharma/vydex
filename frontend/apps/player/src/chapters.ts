import type { Chapter } from './session';

/** The chapter playing at `time` (chapters sorted by start). */
export function chapterAt(chapters: Chapter[], time: number): Chapter | null {
  let found: Chapter | null = null;
  for (const chapter of chapters) {
    if (chapter.start <= time) found = chapter;
    else break;
  }
  return found;
}
