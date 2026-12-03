/** Library helpers shared by the Videos page components. */
import { matchesAccept } from '@vaultstream/ui';

import type { Folder } from '../../lib/api';

export interface FolderNode {
  folder: Folder;
  depth: number;
}

/** Depth-first, alphabetical: parents before children. */
export function flattenFolders(folders: Folder[]): FolderNode[] {
  const children = new Map<number | null, Folder[]>();
  for (const f of folders) {
    const key = f.parent ?? null;
    children.set(key, [...(children.get(key) ?? []), f]);
  }
  const out: FolderNode[] = [];
  const walk = (parent: number | null, depth: number) => {
    const list = (children.get(parent) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
    for (const folder of list) {
      out.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export const VIDEO_ACCEPT = [
  'video/*',
  '.mp4',
  '.mov',
  '.m4v',
  '.mkv',
  '.webm',
  '.avi',
  '.wmv',
  '.flv',
  '.mpg',
  '.mpeg',
  '.ts',
  '.mts',
  '.3gp',
];

export const MAX_UPLOAD_BYTES = 100 * 1024 ** 3;

/** The same checks as the upload dialog, for files dropped anywhere on the page. */
export function matchesVideo(file: File): boolean {
  return matchesAccept(file, VIDEO_ACCEPT) && file.size <= MAX_UPLOAD_BYTES;
}
